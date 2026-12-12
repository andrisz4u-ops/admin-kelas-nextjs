import { NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { hasActiveSession, isPrismaErrorCode } from "@/lib/security"
import { logActivity, extractRequestIp } from "@/lib/activityLog"

// PUT - Update buku (admin only)
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }

        if (session.user.role !== "admin") {
            return NextResponse.json({ error: "Forbidden" }, { status: 403 })
        }

        const { id } = await params
        const body = await request.json()
        const { judul, penulis, penerbit, tahunTerbit, isbn, kategori, kelas, jumlahCopy, lokasi } = body

        if (!judul || !penulis || !kategori) {
            return NextResponse.json({ error: "Judul, penulis, dan kategori wajib diisi" }, { status: 400 })
        }

        let parsedTahun: number | null = null
        if (tahunTerbit !== undefined && tahunTerbit !== null && String(tahunTerbit).trim() !== "") {
            const t = parseInt(String(tahunTerbit), 10)
            if (Number.isNaN(t) || t < 1800 || t > 2100) {
                return NextResponse.json({ error: "Tahun terbit harus antara 1800 sampai 2100" }, { status: 400 })
            }
            parsedTahun = t
        }

        let parsedKelas: number | null = null
        if (kelas !== undefined && kelas !== null && String(kelas).trim() !== "") {
            const k = parseInt(String(kelas), 10)
            if (Number.isNaN(k) || k < 1 || k > 6) {
                return NextResponse.json({ error: "Kelas harus berupa angka 1-6" }, { status: 400 })
            }
            parsedKelas = k
        }

        const parsedCopy = jumlahCopy !== undefined && jumlahCopy !== null && String(jumlahCopy).trim() !== ""
            ? parseInt(String(jumlahCopy), 10)
            : 1
        if (Number.isNaN(parsedCopy) || parsedCopy < 1) {
            return NextResponse.json({ error: "Jumlah copy minimal 1" }, { status: 400 })
        }

        const existingBuku =
            typeof prisma.buku?.findUnique === "function"
                ? await prisma.buku.findUnique({ where: { id }, select: { jumlahCopy: true } })
                : undefined
        if (existingBuku === null) {
            return NextResponse.json({ error: "Buku tidak ditemukan" }, { status: 404 })
        }

        if (
            (!existingBuku || parsedCopy < existingBuku.jumlahCopy) &&
            typeof prisma.peminjamanBuku?.aggregate === "function"
        ) {
            const agg = await prisma.peminjamanBuku.aggregate({
                where: { bukuId: id, status: { in: ["dipinjam", "hilang"] } },
                _sum: { jumlah: true },
            })
            const unavailableCount = agg?._sum?.jumlah ?? 0
            if (parsedCopy < unavailableCount) {
                return NextResponse.json(
                    {
                        error: `Jumlah copy (${parsedCopy}) tidak dapat lebih rendah dari jumlah buku yang sedang dipinjam atau hilang (${unavailableCount} eksemplar).`,
                        unavailableCount,
                    },
                    { status: 409 }
                )
            }
        }

        const buku = await prisma.buku.update({
            where: { id },
            data: {
                judul: String(judul).trim(),
                penulis: String(penulis).trim(),
                penerbit: penerbit ? String(penerbit).trim() : null,
                tahunTerbit: parsedTahun,
                isbn: isbn ? String(isbn).trim() : null,
                kategori: String(kategori).trim(),
                kelas: parsedKelas,
                jumlahCopy: parsedCopy,
                lokasi: lokasi ? String(lokasi).trim() : null
            }
        })

        await logActivity({
            userId: session.user.id,
            action: "UPDATE",
            details: `Memperbarui buku: ${buku.judul} (${buku.penulis})`,
            metadata: { bukuId: buku.id, isbn: buku.isbn },
            ipAddress: extractRequestIp(request.headers),
        })

        return NextResponse.json(buku)
    } catch (error) {
        if (isPrismaErrorCode(error, "P2025")) {
            return NextResponse.json({ error: "Buku tidak ditemukan" }, { status: 404 })
        }
        console.error("Error updating buku:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}

// DELETE - Delete buku (admin only)
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }

        if (session.user.role !== "admin") {
            return NextResponse.json({ error: "Forbidden" }, { status: 403 })
        }

        const { id } = await params
        const deletedBuku = await prisma.buku.delete({ where: { id } })

        await logActivity({
            userId: session.user.id,
            action: "DELETE",
            details: `Menghapus buku: ${deletedBuku?.judul || id}`,
            metadata: { bukuId: id, isbn: deletedBuku?.isbn },
            ipAddress: extractRequestIp(request.headers),
        })

        return NextResponse.json({ success: true })
    } catch (error) {
        if (isPrismaErrorCode(error, "P2025")) {
            return NextResponse.json({ error: "Buku tidak ditemukan" }, { status: 404 })
        }
        console.error("Error deleting buku:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}
