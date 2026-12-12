import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { Prisma } from "@prisma/client"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { getAllMapelByKelas, getMapelForGuruMapel } from "@/lib/mapelConfig"
import { getDefaultAcademicYear } from "@/lib/academicYear"
import { canTeachMapel, hasActiveSession } from "@/lib/security"
import {
    computeWeightedSubjectAverage,
    generateRaporDeskripsi,
    normalizeGradeWeights,
} from "@/lib/gradeCalculation"

export const dynamic = "force-dynamic"

const jenisNilaiList = ["UH1", "UH2", "UH3", "UTS", "UAS"]

// GET rekap nilai
export async function GET(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }

        const { searchParams } = new URL(request.url)
        const kelas = parseInt(searchParams.get("kelas") || String(session.user.kelas || 5), 10)
        const semester = parseInt(searchParams.get("semester") || "1", 10)
        const mapel = searchParams.get("mapel") || ""
        const tahunAjaranParam = searchParams.get("tahunAjaran")

        if (Number.isNaN(kelas) || kelas < 1 || kelas > 6) {
            return NextResponse.json({ error: "Kelas harus berupa angka 1-6" }, { status: 400 })
        }
        if (semester !== 1 && semester !== 2) {
            return NextResponse.json({ error: "Semester harus 1 atau 2" }, { status: 400 })
        }
        if (session.user.role === "guru" && (!session.user.kelas || kelas !== session.user.kelas)) {
            return NextResponse.json({ error: "Akses ditolak: Anda hanya dapat melihat rekap nilai kelas Anda sendiri." }, { status: 403 })
        }
        if (session.user.role === "guru_mapel" && mapel && !canTeachMapel(session.user.mapelDiampu, mapel)) {
            return NextResponse.json(
                { error: `Akses ditolak: Anda tidak berhak melihat rekap nilai mata pelajaran '${mapel}'.` },
                { status: 403 }
            )
        }

        const settings = await prisma.schoolSettings.findFirst()
        const activeSchoolYear = settings?.tahunAjaran || getDefaultAcademicYear()
        const tahunAjaran = tahunAjaranParam || activeSchoolYear
        const isCurrentActiveYear = tahunAjaran === activeSchoolYear
        const defaultKkm = settings?.kkm ?? 70
        const weights = normalizeGradeWeights(settings)

        const riwayat = await prisma.riwayatKelas.findMany({
            where: { kelas, tahunAjaran, status: { not: "nonaktif" } },
            include: {
                siswa: { select: { id: true, nis: true, nama: true, status: true } },
            },
            orderBy: { siswa: { nama: "asc" } },
        })

        let students: { id: string; nis: string; nama: string }[] = []
        if (riwayat.length > 0) {
            const studentMap = new Map<string, { id: string; nis: string; nama: string }>()
            for (const r of riwayat) {
                if (!isCurrentActiveYear || r.siswa.status !== "nonaktif") {
                    studentMap.set(r.siswa.id, { id: r.siswa.id, nis: r.siswa.nis, nama: r.siswa.nama })
                }
            }
            if (isCurrentActiveYear) {
                const activeCurrent = await prisma.siswa.findMany({
                    where: { kelas, status: "aktif" },
                    select: { id: true, nis: true, nama: true },
                })
                for (const s of activeCurrent) {
                    if (!studentMap.has(s.id)) studentMap.set(s.id, s)
                }
            }
            students = Array.from(studentMap.values()).sort((a, b) => a.nama.localeCompare(b.nama, "id"))
        } else {
            students = await prisma.siswa.findMany({
                where: { kelas, status: "aktif" },
                orderBy: { nama: "asc" },
                select: { id: true, nis: true, nama: true },
            })
        }

        const studentIds = students.map((s) => s.id)
        const safeSemester = Number.isNaN(semester) ? 1 : semester

        const whereClause: Prisma.NilaiWhereInput = {
            kelas,
            tahunAjaran,
            semester: safeSemester,
            siswaId: { in: studentIds },
        }
        if (mapel) {
            whereClause.mapel = mapel
        }

        const rawNilai =
            studentIds.length > 0
                ? await prisma.nilai.findMany({
                      where: whereClause,
                      select: {
                          siswaId: true,
                          mapel: true,
                          jenisNilai: true,
                          nilai: true,
                      },
                  })
                : []

        // Isolate guru_mapel strictly to their assigned subjects so overallAverage & columns match
        const nilai =
            session.user.role === "guru_mapel"
                ? rawNilai.filter((n) => canTeachMapel(session.user.mapelDiampu, n.mapel))
                : rawNilai

        const mapelList =
            session.user.role === "guru_mapel"
                ? session.user.mapelDiampu
                    ? getMapelForGuruMapel(session.user.mapelDiampu)
                    : []
                : getAllMapelByKelas(kelas)

        // Safely load per-class MapelKelas overrides (custom display name + per-subject KKTP) and TujuanPembelajaran
        const mapelOverrides =
            typeof prisma.mapelKelas?.findMany === "function"
                ? (await prisma.mapelKelas.findMany({ where: { kelas } })) || []
                : []

        const rawTpRows =
            typeof prisma.tujuanPembelajaran?.findMany === "function"
                ? (await prisma.tujuanPembelajaran.findMany({
                      where: {
                          kelas,
                          semester: safeSemester,
                          ...(mapel ? { mapel } : {}),
                      },
                      orderBy: { kode: "asc" },
                  })) || []
                : []

        const tpRows =
            session.user.role === "guru_mapel"
                ? rawTpRows.filter((tp) => canTeachMapel(session.user.mapelDiampu, tp.mapel))
                : rawTpRows

        const customNameByMapel: Record<string, string> = {}
        const overrideKkmByMapel: Record<string, number> = {}
        for (const ov of mapelOverrides) {
            if (ov?.mapelCode) {
                if (ov.namaMapel) customNameByMapel[ov.mapelCode] = ov.namaMapel
                if (typeof ov.kkm === "number" && Number.isFinite(ov.kkm)) {
                    overrideKkmByMapel[ov.mapelCode] = ov.kkm
                }
            }
        }

        const kkmByMapel: Record<string, number> = {}
        for (const m of mapelList) {
            kkmByMapel[m] = overrideKkmByMapel[m] ?? defaultKkm
        }
        for (const n of nilai) {
            if (!(n.mapel in kkmByMapel)) {
                kkmByMapel[n.mapel] = overrideKkmByMapel[n.mapel] ?? defaultKkm
            }
        }

        const tpByMapel: Record<string, Array<{ id: string; kode: string; deskripsi: string }>> = {}
        for (const tp of tpRows) {
            if (!tpByMapel[tp.mapel]) tpByMapel[tp.mapel] = []
            tpByMapel[tp.mapel].push({
                id: tp.id,
                kode: tp.kode,
                deskripsi: tp.deskripsi,
            })
        }

        // Group grades by student in O(N)
        const nilaiByStudent = new Map<string, typeof nilai>()
        for (const n of nilai) {
            const list = nilaiByStudent.get(n.siswaId)
            if (list) list.push(n)
            else nilaiByStudent.set(n.siswaId, [n])
        }

        // Build recap data per student using Kurikulum Merdeka weighted subject averages & Rapor descriptions
        const recap = students.map((student) => {
            const studentNilai = nilaiByStudent.get(student.id) || []
            const nilaiByMapel: Record<string, Record<string, number>> = {}

            for (const n of studentNilai) {
                if (!nilaiByMapel[n.mapel]) {
                    nilaiByMapel[n.mapel] = {}
                }
                nilaiByMapel[n.mapel][n.jenisNilai] = n.nilai
            }

            const mapelAverages: Record<string, number> = {}
            const exactSubjectMeans: number[] = []
            for (const m of Object.keys(nilaiByMapel)) {
                const entries = Object.entries(nilaiByMapel[m]).map(([jenisNilai, val]) => ({
                    jenisNilai,
                    nilai: val,
                }))
                const exactMean = computeWeightedSubjectAverage(entries, weights)
                if (exactMean !== null) {
                    exactSubjectMeans.push(exactMean)
                    mapelAverages[m] = Math.round(exactMean)
                }
            }

            const overallAverage =
                exactSubjectMeans.length > 0
                    ? Math.round(exactSubjectMeans.reduce((a, b) => a + b, 0) / exactSubjectMeans.length)
                    : 0

            const deskripsiByMapel: Record<string, string> = {}
            const subjectSet = new Set<string>([...mapelList, ...Object.keys(mapelAverages)])
            for (const m of subjectSet) {
                const score = mapelAverages[m] ?? null
                deskripsiByMapel[m] = generateRaporDeskripsi({
                    namaSiswa: student.nama,
                    mapelDisplay: customNameByMapel[m] || m,
                    nilaiAkhir: score,
                    kkm: kkmByMapel[m] ?? defaultKkm,
                    tpList: tpByMapel[m] || [],
                })
            }

            return {
                id: student.id,
                nis: student.nis,
                nama: student.nama,
                nilaiByMapel,
                mapelAverages,
                deskripsiByMapel,
                overallAverage,
            }
        })

        return NextResponse.json({
            recap,
            kkmByMapel,
            weights,
            tpByMapel,
            meta: {
                kelas,
                semester: safeSemester,
                tahunAjaran,
                kkm: defaultKkm,
                kkmByMapel,
                weights,
                tpByMapel,
                mapelList,
                jenisNilaiList,
                selectedMapel: mapel || "all",
            },
        })
    } catch (error) {
        console.error("Error fetching rekap nilai:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}
