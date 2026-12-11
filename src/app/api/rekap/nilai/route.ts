import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { Prisma } from "@prisma/client"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { getAllMapelByKelas, getMapelForGuruMapel } from "@/lib/mapelConfig"
import { getDefaultAcademicYear } from "@/lib/academicYear"

export const dynamic = "force-dynamic"

const jenisNilaiList = ["UH1", "UH2", "UH3", "UTS", "UAS"]

// GET rekap nilai
export async function GET(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        if (!session) {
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
        if (session.user.role === "guru" && session.user.kelas && kelas !== session.user.kelas) {
            return NextResponse.json({ error: "Akses ditolak: Anda hanya dapat melihat rekap nilai kelas Anda sendiri." }, { status: 403 })
        }

        let tahunAjaran = tahunAjaranParam
        if (!tahunAjaran) {
            const settings = await prisma.schoolSettings.findFirst()
            tahunAjaran = settings?.tahunAjaran || getDefaultAcademicYear()
        }

        const riwayat = await prisma.riwayatKelas.findMany({
            where: { kelas, tahunAjaran },
            include: {
                siswa: { select: { id: true, nis: true, nama: true } },
            },
            orderBy: { siswa: { nama: "asc" } },
        })

        let students: { id: string; nis: string; nama: string }[] = []
        if (riwayat.length > 0) {
            students = riwayat.map((r) => r.siswa)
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

        const nilai =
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

        // Group grades by student in O(N)
        const nilaiByStudent = new Map<string, typeof nilai>()
        for (const n of nilai) {
            const list = nilaiByStudent.get(n.siswaId)
            if (list) list.push(n)
            else nilaiByStudent.set(n.siswaId, [n])
        }

        // Build recap data per student using consistent equal-weighted subject mean (without double rounding)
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
                const vals = Object.values(nilaiByMapel[m])
                if (vals.length > 0) {
                    const exactMean = vals.reduce((a, b) => a + b, 0) / vals.length
                    exactSubjectMeans.push(exactMean)
                    mapelAverages[m] = Math.round(exactMean)
                }
            }

            const overallAverage =
                exactSubjectMeans.length > 0
                    ? Math.round(exactSubjectMeans.reduce((a, b) => a + b, 0) / exactSubjectMeans.length)
                    : 0

            return {
                id: student.id,
                nis: student.nis,
                nama: student.nama,
                nilaiByMapel,
                mapelAverages,
                overallAverage,
            }
        })

        const mapelList =
            session.user.role === "guru_mapel" && session.user.mapelDiampu
                ? getMapelForGuruMapel(session.user.mapelDiampu)
                : getAllMapelByKelas(kelas)

        return NextResponse.json({
            recap,
            meta: {
                kelas,
                semester: safeSemester,
                tahunAjaran,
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
