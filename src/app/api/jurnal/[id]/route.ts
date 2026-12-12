import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { parseToUTCMidnight } from "@/lib/dateUtils"
import { checkAcademicWriteAccess, hasActiveSession, isPrismaErrorCode } from "@/lib/security"
import { determineTahunAjaranSemester } from "@/services/absensiService"
import { logActivity, extractRequestIp } from "@/lib/activityLog"

export const dynamic = "force-dynamic"

function safeInt(val: unknown, fallback: number): number {
    if (val === undefined || val === null || val === "") return fallback
    const n = Number(val)
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback
}

function safeNullableInt(val: unknown, fallback: number | null): number | null {
    if (val === undefined) return fallback
    if (val === null || val === "") return null
    const n = Number(val)
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback
}

// PUT update jurnal
export async function PUT(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }

        const userRole = session.user.role
        const { id } = await params
        const body = await request.json()

        // Kepsek & Pengawas: hanya boleh memberikan/memperbarui paraf supervisi (strictly { paraf } only)
        if (userRole === "kepsek" || userRole === "pengawas") {
            const definedKeys = Object.keys(body || {}).filter((k) => body[k] !== undefined)
            const hasNonParafFields = definedKeys.some((k) => k !== "paraf")
            if (hasNonParafFields || !definedKeys.includes("paraf")) {
                return NextResponse.json(
                    { error: "Role Anda hanya diizinkan memberikan paraf supervisi pada jurnal, tidak dapat mengubah konten jurnal." },
                    { status: 403 }
                )
            }

            const existing = await prisma.jurnal.findUnique({ where: { id } })
            if (!existing) {
                return NextResponse.json({ error: "Jurnal tidak ditemukan" }, { status: 404 })
            }

            const rawParaf = body.paraf
            if (rawParaf !== null && typeof rawParaf !== "string") {
                return NextResponse.json({ error: "Format paraf tidak valid" }, { status: 400 })
            }
            const cleanParaf = typeof rawParaf === "string" ? rawParaf.trim().slice(0, 100) || null : null

            const jurnal = await prisma.jurnal.update({
                where: { id },
                data: { paraf: cleanParaf },
            })

            await logActivity({
                userId: session.user.id,
                action: "UPDATE",
                details: `Memberikan paraf supervisi pada jurnal kelas ${existing.kelas} (${existing.mapel})`,
                metadata: { jurnalId: id, kelas: existing.kelas, paraf: cleanParaf },
                ipAddress: extractRequestIp(request.headers),
            })

            return NextResponse.json(jurnal)
        }

        // Periksa apakah jurnal ada dan kepemilikan kelas guru
        const existing = await prisma.jurnal.findUnique({ where: { id } })
        if (!existing) {
            return NextResponse.json({ error: "Jurnal tidak ditemukan" }, { status: 404 })
        }

        // Periksa kepemilikan kelas guru & mapel untuk guru_mapel
        const access = checkAcademicWriteAccess(session.user, existing.kelas, existing.mapel)
        if (!access.allowed) {
            return NextResponse.json({ error: access.error }, { status: access.status })
        }

        const {
            kelas: bodyKelas,
            tanggal,
            jamKe,
            mapel,
            materi,
            metode,
            catatan,
            siswaAbsen,
            kategori,
            jmlSakit,
            jmlIzin,
            jmlAlpha,
            jmlHadir,
            jmlTdkHadir,
            paraf
        } = body

        const nextKelas =
            bodyKelas !== undefined && (userRole === "admin" || userRole === "guru_mapel")
                ? parseInt(String(bodyKelas), 10)
                : existing.kelas
        const validNextKelas = !Number.isNaN(nextKelas) && nextKelas >= 1 && nextKelas <= 6 ? nextKelas : existing.kelas

        // Jika mapel diubah oleh guru_mapel, verifikasi mapel barunya juga diizinkan
        if (mapel && mapel !== existing.mapel) {
            const newMapelAccess = checkAcademicWriteAccess(session.user, validNextKelas, mapel)
            if (!newMapelAccess.allowed) {
                return NextResponse.json({ error: newMapelAccess.error }, { status: newMapelAccess.status })
            }
        }

        const nextDate = tanggal ? parseToUTCMidnight(tanggal) : existing.tanggal
        if (Number.isNaN(nextDate.getTime())) {
            return NextResponse.json({ error: "Format tanggal jurnal tidak valid" }, { status: 400 })
        }
        const recalculatedPeriod = tanggal ? determineTahunAjaranSemester(nextDate) : null
        const canEditParaf = userRole === "admin" || userRole === "kepsek" || userRole === "pengawas"

        const updateData: Record<string, unknown> = {
            kelas: validNextKelas,
            tanggal: nextDate,
            ...(recalculatedPeriod
                ? {
                      tahunAjaran: recalculatedPeriod.tahunAjaran,
                      semester: recalculatedPeriod.semester,
                  }
                : {}),
            jamKe: jamKe ?? existing.jamKe,
            mapel: mapel ?? existing.mapel,
            materi: materi ?? existing.materi,
            metode: metode || existing.metode || "-",
            catatan: catatan !== undefined ? catatan : existing.catatan,
            siswaAbsen: siswaAbsen !== undefined ? siswaAbsen : existing.siswaAbsen,
            kategori: kategori || existing.kategori || "KBM",
            jmlSakit: safeInt(jmlSakit, existing.jmlSakit ?? 0),
            jmlIzin: safeInt(jmlIzin, existing.jmlIzin ?? 0),
            jmlAlpha: safeInt(jmlAlpha, existing.jmlAlpha ?? 0),
            jmlHadir: safeNullableInt(jmlHadir, existing.jmlHadir),
            jmlTdkHadir: safeInt(jmlTdkHadir, existing.jmlTdkHadir ?? 0),
        }

        // Only admin, kepsek, or pengawas may modify supervisor paraf
        if (canEditParaf && paraf !== undefined) {
            updateData.paraf = paraf || null
        }

        const jurnal = await prisma.jurnal.update({
            where: { id },
            data: updateData,
        })

        await logActivity({
            userId: session.user.id,
            action: "UPDATE",
            details: `Memperbarui jurnal kelas ${validNextKelas} (${String(mapel ?? existing.mapel)})`,
            metadata: { jurnalId: id, kelas: validNextKelas, mapel: String(mapel ?? existing.mapel) },
            ipAddress: extractRequestIp(request.headers),
        })

        return NextResponse.json(jurnal)
    } catch (error) {
        if (isPrismaErrorCode(error, "P2025")) {
            return NextResponse.json({ error: "Jurnal tidak ditemukan" }, { status: 404 })
        }
        console.error("Error updating jurnal:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}

// DELETE jurnal
export async function DELETE(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }

        const userRole = session.user.role

        // Kepsek & Pengawas bersifat Read-Only untuk agenda jurnal
        if (userRole === "kepsek" || userRole === "pengawas") {
            return NextResponse.json({ error: "Role Anda hanya memiliki izin baca (view-only)." }, { status: 403 })
        }

        const { id } = await params

        // Periksa apakah jurnal ada dan kepemilikan kelas guru
        const existing = await prisma.jurnal.findUnique({ where: { id } })
        if (!existing) {
            return NextResponse.json({ error: "Jurnal tidak ditemukan" }, { status: 404 })
        }

        const deleteAccess = checkAcademicWriteAccess(session.user, existing.kelas, existing.mapel)
        if (!deleteAccess.allowed) {
            return NextResponse.json({ error: deleteAccess.error }, { status: deleteAccess.status })
        }

        await prisma.jurnal.delete({ where: { id } })

        await logActivity({
            userId: session.user.id,
            action: "DELETE",
            details: `Menghapus jurnal kelas ${existing.kelas} (${existing.mapel})`,
            metadata: { jurnalId: id, kelas: existing.kelas, mapel: existing.mapel },
            ipAddress: extractRequestIp(request.headers),
        })

        return NextResponse.json({ message: "Jurnal deleted" })
    } catch (error) {
        if (isPrismaErrorCode(error, "P2025")) {
            return NextResponse.json({ error: "Jurnal tidak ditemukan" }, { status: 404 })
        }
        console.error("Error deleting jurnal:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}
