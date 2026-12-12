import { NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { Prisma } from "@prisma/client"
import { hasActiveSession } from "@/lib/security"
import { logActivity, extractRequestIp } from "@/lib/activityLog"

async function enrichBooksWithStock<T extends { id: string; jumlahCopy: number }>(books: T[]) {
    const borrowedMap = new Map<string, number>()
    const lostMap = new Map<string, number>()

    if (books.length > 0 && typeof prisma.peminjamanBuku?.groupBy === "function") {
        const ids = books.map((b) => b.id)
        const grouped = await prisma.peminjamanBuku.groupBy({
            by: ["bukuId", "status"],
            where: {
                status: { in: ["dipinjam", "hilang"] },
                bukuId: { in: ids },
            },
            _sum: { jumlah: true },
        })
        if (Array.isArray(grouped)) {
            for (const row of grouped) {
                const qty = row._sum?.jumlah ?? 0
                if (row.status === "hilang") {
                    lostMap.set(row.bukuId, (lostMap.get(row.bukuId) ?? 0) + qty)
                } else {
                    borrowedMap.set(row.bukuId, (borrowedMap.get(row.bukuId) ?? 0) + qty)
                }
            }
        }
    }

    return books.map((b) => {
        const sedangDipinjam = borrowedMap.get(b.id) ?? 0
        const hilang = lostMap.get(b.id) ?? 0
        return {
            ...b,
            sedangDipinjam,
            hilang,
            tersedia: Math.max(0, b.jumlahCopy - sedangDipinjam - hilang),
        }
    })
}

// GET - List buku with optional search & pagination
export async function GET(request: Request) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }

        const { searchParams } = new URL(request.url)
        const q = searchParams.get("q") || searchParams.get("search") || undefined
        const kategori = searchParams.get("kategori") || undefined
        const rawKelas = searchParams.get("kelas")
        const kelas = rawKelas ? parseInt(rawKelas, 10) : undefined
        if (kelas !== undefined && (Number.isNaN(kelas) || kelas < 1 || kelas > 6)) {
            return NextResponse.json({ error: "Kelas harus berupa angka 1-6" }, { status: 400 })
        }
        const pageParam = searchParams.get("page")
        const limitParam = searchParams.get("limit")

        const where: Prisma.BukuWhereInput = {}
        if (kategori && kategori !== "all") where.kategori = kategori
        if (kelas) where.kelas = kelas
        if (q) {
            where.OR = [
                { judul: { contains: q, mode: "insensitive" } },
                { penulis: { contains: q, mode: "insensitive" } },
                { penerbit: { contains: q, mode: "insensitive" } },
                { isbn: { contains: q, mode: "insensitive" } },
            ]
        }

        if (pageParam || limitParam) {
            const rawPage = parseInt(pageParam || "1", 10)
            const rawLimit = parseInt(limitParam || "20", 10)
            const page = Number.isNaN(rawPage) ? 1 : Math.max(1, rawPage)
            const limit = Number.isNaN(rawLimit) ? 20 : Math.min(200, Math.max(1, rawLimit))
            const skip = (page - 1) * limit

            const [total, rawData] = await Promise.all([
                prisma.buku.count({ where }),
                prisma.buku.findMany({
                    where,
                    orderBy: { judul: "asc" },
                    skip,
                    take: limit,
                }),
            ])

            const data = await enrichBooksWithStock(rawData)

            return NextResponse.json({
                data,
                total,
                page,
                limit,
                totalPages: Math.ceil(total / limit),
            })
        }

        const rawBuku = await prisma.buku.findMany({
            where,
            orderBy: { judul: "asc" }
        })

        const buku = await enrichBooksWithStock(rawBuku)

        return NextResponse.json(buku)
    } catch (error) {
        console.error("Error fetching buku:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}

// POST - Create new buku (admin only)
export async function POST(request: Request) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }

        if (session.user.role !== "admin") {
            return NextResponse.json({ error: "Forbidden" }, { status: 403 })
        }

        const body = await request.json()
        const { judul, penulis, penerbit, tahunTerbit, isbn, kategori, kelas, jumlahCopy, lokasi } = body

        if (!judul || !penulis || !kategori) {
            return NextResponse.json({ error: "Missing required fields" }, { status: 400 })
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

        const buku = await prisma.buku.create({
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
            action: "CREATE",
            details: `Menambahkan buku: ${buku.judul} (${buku.penulis})`,
            metadata: { bukuId: buku.id, isbn: buku.isbn },
            ipAddress: extractRequestIp(request.headers),
        })

        return NextResponse.json(buku, { status: 201 })
    } catch (error) {
        console.error("Error creating buku:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}
