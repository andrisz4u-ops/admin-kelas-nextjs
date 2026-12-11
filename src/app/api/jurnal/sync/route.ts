import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { canTeachMapel, hasActiveSession, isReadOnlyRole } from "@/lib/security"

export const dynamic = "force-dynamic"

// POST /api/jurnal/sync
// Sinkronkan data kehadiran siswa (S/I/A dan nama siswa) dari tabel Absensi ke Agenda Mengajar (Jurnal)
export async function POST(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }

        const userRole = session.user.role
        const userKelas = session.user.kelas
        if (isReadOnlyRole(userRole)) {
            return NextResponse.json(
                { error: "Role Anda hanya memiliki izin baca (view-only)." },
                { status: 403 }
            )
        }

        const body = await request.json()
        const { kelas, tanggal } = body

        if (!kelas || !tanggal) {
            return NextResponse.json({ error: "kelas dan tanggal wajib disertakan" }, { status: 400 })
        }

        const kelasNum = parseInt(String(kelas), 10)
        if (Number.isNaN(kelasNum) || kelasNum < 1 || kelasNum > 6) {
            return NextResponse.json({ error: "Kelas harus berupa angka 1-6" }, { status: 400 })
        }

        if (typeof tanggal !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(tanggal)) {
            return NextResponse.json({ error: "Format tanggal harus YYYY-MM-DD" }, { status: 400 })
        }

        // Enforce class isolation for homeroom guru
        if (userRole === "guru") {
            if (!userKelas || userKelas !== kelasNum) {
                return NextResponse.json(
                    { error: `Akses ditolak. Anda tidak berhak menyinkronkan jurnal kelas ${kelasNum}.` },
                    { status: 403 }
                )
            }
        } else if (userRole !== "admin" && userRole !== "guru_mapel") {
            return NextResponse.json({ error: "Forbidden" }, { status: 403 })
        }

        if (userRole === "guru_mapel" && (!session.user.mapelDiampu || !session.user.mapelDiampu.trim())) {
            return NextResponse.json({ error: "Akses ditolak. Mata pelajaran yang diampu belum diatur." }, { status: 403 })
        }

        const [y, m, d] = tanggal.split("-").map(Number)
        const queryDateStart = new Date(Date.UTC(y, m - 1, d, 0, 0, 0, 0))
        const queryDateEnd = new Date(Date.UTC(y, m - 1, d, 23, 59, 59, 999))

        // Ambil data absensi siswa pada tanggal dan kelas tersebut (hindari bleed lintas kelas/nonaktif)
        const absensiList = await prisma.absensi.findMany({
            where: {
                kelas: kelasNum,
                siswa: { status: { not: "nonaktif" } },
                tanggal: {
                    gte: queryDateStart,
                    lte: queryDateEnd,
                },
            },
            include: {
                siswa: { select: { id: true, nama: true } },
            },
        })

        const sNames = absensiList.filter(a => a.status === "S").map(a => a.siswa.nama)
        const iNames = absensiList.filter(a => a.status === "I").map(a => a.siswa.nama)
        const aNames = absensiList.filter(a => a.status === "A").map(a => a.siswa.nama)

        const s = sNames.length
        const i = iNames.length
        const a = aNames.length
        const tdkHadir = s + i + a
        let totalSiswa = await prisma.siswa.count({ where: { kelas: kelasNum, status: "aktif" } })
        if (totalSiswa === 0 && absensiList.length > 0) {
            totalSiswa = absensiList.length
        }
        const hadir = Math.max(0, totalSiswa - tdkHadir)

        const parts: string[] = []
        if (sNames.length > 0) parts.push(`Sakit: ${sNames.join(", ")}`)
        if (iNames.length > 0) parts.push(`Izin: ${iNames.join(", ")}`)
        if (aNames.length > 0) parts.push(`Alpa: ${aNames.join(", ")}`)
        const siswaAbsenText = parts.length > 0 ? parts.join(" | ") : null

        // Update record Jurnal pada kelas dan tanggal ini (untuk guru_mapel, batasi hanya pada mapel yang diampu)
        const syncPayload = {
            jmlSakit: s,
            jmlIzin: i,
            jmlAlpha: a,
            jmlHadir: hadir,
            jmlTdkHadir: tdkHadir,
            siswaAbsen: siswaAbsenText,
        }

        let updatedCount = 0
        if (userRole === "guru_mapel") {
            const candidateJournals = await prisma.jurnal.findMany({
                where: {
                    kelas: kelasNum,
                    tanggal: { gte: queryDateStart, lte: queryDateEnd },
                },
                select: { id: true, mapel: true },
            })
            const allowedIds = candidateJournals
                .filter((j) => canTeachMapel(session.user.mapelDiampu, j.mapel))
                .map((j) => j.id)
            if (allowedIds.length > 0) {
                const res = await prisma.jurnal.updateMany({
                    where: { id: { in: allowedIds } },
                    data: syncPayload,
                })
                updatedCount = res.count
            }
        } else {
            const updateResult = await prisma.jurnal.updateMany({
                where: {
                    kelas: kelasNum,
                    tanggal: {
                        gte: queryDateStart,
                        lte: queryDateEnd,
                    },
                },
                data: syncPayload,
            })
            updatedCount = updateResult.count
        }

        return NextResponse.json({
            success: true,
            updatedCount,
            attendance: {
                s,
                i,
                a,
                hadir,
                tdkHadir,
                totalSiswa,
                sNames,
                iNames,
                aNames,
                siswaAbsenText,
            },
        })
    } catch (error) {
        console.error("Error syncing absensi to jurnal:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}
