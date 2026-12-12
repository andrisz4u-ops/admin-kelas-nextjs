import { NextRequest, NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { absensiService } from "@/services/absensiService"
import { checkHomeroomWriteAccess, hasActiveSession } from "@/lib/security"
import { parseToUTCMidnight } from "@/lib/dateUtils"
import { logActivity, extractRequestIp } from "@/lib/activityLog"

export const dynamic = "force-dynamic"

const VALID_ATTENDANCE_STATUSES = new Set(["H", "S", "I", "A"])
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

// GET absensi for a class and date
export async function GET(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }

        const { searchParams } = new URL(request.url)
        const kelas = parseInt(searchParams.get("kelas") || String(session.user.kelas || 5), 10)
        const tanggal = searchParams.get("tanggal")

        if (Number.isNaN(kelas) || kelas < 1 || kelas > 6) {
            return NextResponse.json({ error: "Kelas harus berupa angka 1-6" }, { status: 400 })
        }

        if (session.user.role === "guru" && (!session.user.kelas || kelas !== session.user.kelas)) {
            return NextResponse.json({ error: "Akses ditolak: Anda hanya dapat melihat absensi kelas Anda sendiri." }, { status: 403 })
        }

        if (!tanggal) {
            return NextResponse.json({ error: "Tanggal required" }, { status: 400 })
        }

        const absensi = await absensiService.getAbsensiByKelasDanTanggal(kelas, tanggal)
        return NextResponse.json(absensi)
    } catch (error) {
        console.error("Error fetching absensi:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}

// POST save absensi
export async function POST(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }

        const userKelas = session.user.kelas

        const body = await request.json()
        const entries = body.entries
        const kelasParam = body.kelas ? parseInt(String(body.kelas), 10) : null
        const bodyTahunAjaran = body.tahunAjaran
        const bodySemester = body.semester !== undefined && body.semester !== null && body.semester !== ""
            ? parseInt(String(body.semester), 10)
            : undefined

        if (bodySemester !== undefined && bodySemester !== 1 && bodySemester !== 2) {
            return NextResponse.json({ error: "Semester harus 1 atau 2" }, { status: 400 })
        }

        if (!Array.isArray(entries) || entries.length === 0) {
            return NextResponse.json({ error: "Entries harus berupa array yang tidak kosong" }, { status: 400 })
        }
        if (entries.length > 200) {
            return NextResponse.json({ error: "Maksimal 200 entri absensi per permintaan" }, { status: 400 })
        }

        const targetKelas = kelasParam ?? userKelas ?? 0
        const access = checkHomeroomWriteAccess(session.user, targetKelas)
        if (!access.allowed) {
            return NextResponse.json({ error: access.error }, { status: access.status })
        }

        // Validate status enum & collect siswaIds
        const siswaIds = new Set<string>()
        for (const entry of entries) {
            if (!entry?.siswaId || typeof entry.siswaId !== "string") {
                return NextResponse.json({ error: "Setiap entri wajib memiliki siswaId yang valid" }, { status: 400 })
            }
            if (!VALID_ATTENDANCE_STATUSES.has(String(entry.status))) {
                return NextResponse.json(
                    { error: `Status kehadiran tidak valid: '${entry.status}'. Harus H, S, I, atau A.` },
                    { status: 400 }
                )
            }
            siswaIds.add(entry.siswaId)
        }

        // Verify every siswaId actually belongs to targetKelas (either current active class or historical RiwayatKelas)
        const idArray = Array.from(siswaIds)
        const [matchingSiswa, matchingRiwayat] = await Promise.all([
            prisma.siswa.findMany({
                where: { id: { in: idArray }, kelas: targetKelas },
                select: { id: true },
            }),
            prisma.riwayatKelas.findMany({
                where: { siswaId: { in: idArray }, kelas: targetKelas },
                select: { siswaId: true },
            }),
        ])
        const allowedSiswaIds = new Set<string>([
            ...matchingSiswa.map((s) => s.id),
            ...matchingRiwayat.map((r) => r.siswaId),
        ])
        const invalidIds = idArray.filter((id) => !allowedSiswaIds.has(id))
        if (invalidIds.length > 0) {
            return NextResponse.json(
                { error: `Akses ditolak: ditemukan ${invalidIds.length} siswa yang bukan anggota kelas ${targetKelas}.` },
                { status: 403 }
            )
        }

        const result = await absensiService.saveBatchAbsensi({
            entries,
            targetKelas,
            bodyTahunAjaran,
            bodySemester,
        })

        await logActivity({
            userId: session.user.id,
            action: "UPDATE",
            details: `Menyimpan presensi kelas ${targetKelas} (${result.count} entri)`,
            metadata: { kelas: targetKelas, count: result.count },
            ipAddress: extractRequestIp(request.headers),
        })

        return NextResponse.json({ success: true, count: result.count })
    } catch (error) {
        console.error("Error saving absensi:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}

// DELETE absensi for a class and specific date (admin or homeroom guru for their own class)
export async function DELETE(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }

        const { searchParams } = new URL(request.url)
        let kelasRaw: string | number | null = searchParams.get("kelas")
        let tanggalRaw: string | null = searchParams.get("tanggal")

        if (!kelasRaw || !tanggalRaw) {
            try {
                const body = await request.json()
                if (!kelasRaw && body?.kelas !== undefined && body?.kelas !== null) {
                    kelasRaw = body.kelas
                }
                if (!tanggalRaw && typeof body?.tanggal === "string") {
                    tanggalRaw = body.tanggal
                }
            } catch {
                // No JSON body provided; rely on query params
            }
        }

        const targetKelas =
            kelasRaw !== null && kelasRaw !== ""
                ? parseInt(String(kelasRaw), 10)
                : session.user.kelas ?? 0
        const tanggal = typeof tanggalRaw === "string" ? tanggalRaw.trim() : ""

        if (!tanggal || !DATE_RE.test(tanggal)) {
            return NextResponse.json({ error: "Format tanggal wajib YYYY-MM-DD" }, { status: 400 })
        }

        const access = checkHomeroomWriteAccess(session.user, targetKelas)
        if (!access.allowed) {
            return NextResponse.json({ error: access.error }, { status: access.status })
        }

        const startDate = parseToUTCMidnight(tanggal)
        const endDate = new Date(startDate.getTime() + 24 * 60 * 60 * 1000 - 1)

        const deleted = await prisma.absensi.deleteMany({
            where: {
                kelas: targetKelas,
                tanggal: {
                    gte: startDate,
                    lte: endDate,
                },
            },
        })

        await logActivity({
            userId: session.user.id,
            action: "DELETE",
            details: `Menghapus presensi kelas ${targetKelas} tanggal ${tanggal} (${deleted.count} catatan)`,
            metadata: { kelas: targetKelas, tanggal, deleted: deleted.count },
            ipAddress: extractRequestIp(request.headers),
        })

        return NextResponse.json({
            success: true,
            deleted: deleted.count,
            kelas: targetKelas,
            tanggal,
        })
    } catch (error) {
        console.error("Error deleting absensi:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}
