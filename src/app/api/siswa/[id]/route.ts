import { NextRequest, NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { siswaService } from "@/services/siswaService"
import { hasActiveSession, isPrismaErrorCode } from "@/lib/security"
import { logActivity, extractRequestIp } from "@/lib/activityLog"

export const dynamic = 'force-dynamic'

// GET single student
export async function GET(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }

        const { id } = await params
        const siswa = await siswaService.getSiswaById(id)

        if (!siswa) {
            return NextResponse.json({ error: "Siswa tidak ditemukan" }, { status: 404 })
        }

        // Blokir non-admin mengakses data siswa nonaktif
        if (siswa.status === "nonaktif" && session.user.role !== "admin") {
            return NextResponse.json(
                { error: "Akses ditolak: Data siswa nonaktif hanya dapat diakses oleh admin." },
                { status: 403 }
            )
        }

        // Isolasi PII lintas kelas untuk wali kelas biasa (kecuali alumni)
        if (session.user.role === "guru" && siswa.status !== "alumni" && (!session.user.kelas || siswa.kelas !== session.user.kelas)) {
            return NextResponse.json(
                { error: "Akses ditolak: Anda hanya dapat melihat detail siswa di kelas Anda sendiri." },
                { status: 403 }
            )
        }

        // Strip PII (alamat, namaOrtu, noHp) untuk guru_mapel
        if (session.user.role === "guru_mapel") {
            const { alamat: _alamat, namaOrtu: _namaOrtu, noHp: _noHp, ...safeSiswa } = siswa
            void _alamat
            void _namaOrtu
            void _noHp
            return NextResponse.json(safeSiswa)
        }

        return NextResponse.json(siswa)
    } catch (error) {
        console.error("Error fetching siswa:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}

// PUT update student
export async function PUT(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }

        const { id } = await params
        const body = await request.json()

        const siswa = await siswaService.updateSiswa(
            id,
            body,
            session.user.role,
            session.user.kelas
        )

        await logActivity({
            userId: session.user.id,
            action: "UPDATE",
            details: `Memperbarui data siswa: ${siswa.nama} (NIS: ${siswa.nis}, Kelas ${siswa.kelas})`,
            metadata: { siswaId: siswa.id, nis: siswa.nis, kelas: siswa.kelas, status: siswa.status },
            ipAddress: extractRequestIp(request.headers),
        })

        return NextResponse.json(siswa)
    } catch (error: unknown) {
        console.error("Error updating siswa:", error)
        const message = error instanceof Error ? error.message : ""
        if (message === "Siswa tidak ditemukan" || isPrismaErrorCode(error, "P2025")) {
            return NextResponse.json({ error: "Siswa tidak ditemukan" }, { status: 404 })
        }
        if (message.includes("Akses ditolak")) {
            return NextResponse.json({ error: message }, { status: 403 })
        }
        if (message.includes("sudah digunakan") || message.includes("Kelas harus berupa") || message.includes("Kelas tujuan")) {
            return NextResponse.json({ error: message }, { status: 400 })
        }
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}

// DELETE student (Tetap eksklusif Admin)
export async function DELETE(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }

        if (session.user.role !== "admin") {
            return NextResponse.json({ error: "Hanya admin yang dapat menghapus siswa" }, { status: 403 })
        }

        const { id } = await params
        const deletedSiswa = await siswaService.deleteSiswa(id)

        await logActivity({
            userId: session.user.id,
            action: "DELETE",
            details: `Menghapus siswa: ${deletedSiswa?.nama || id} (NIS: ${deletedSiswa?.nis || "-"})`,
            metadata: { siswaId: id, nis: deletedSiswa?.nis, kelas: deletedSiswa?.kelas },
            ipAddress: extractRequestIp(request.headers),
        })

        return NextResponse.json({ message: "Siswa berhasil dihapus" })
    } catch (error) {
        if (isPrismaErrorCode(error, "P2025")) {
            return NextResponse.json({ error: "Siswa tidak ditemukan" }, { status: 404 })
        }
        console.error("Error deleting siswa:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}
