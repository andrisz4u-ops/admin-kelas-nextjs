import { NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { Prisma } from "@prisma/client"
import { hasActiveSession, hasRole, isPrismaErrorCode } from "@/lib/security"
import { logActivity, extractRequestIp } from "@/lib/activityLog"
import { getWIBDateString, parseToUTCMidnight, formatUTCDateString } from "@/lib/dateUtils"

const VIEW_ROLES = ["admin", "guru", "guru_mapel", "kepsek", "pengawas"] as const
const WRITE_ROLES = ["admin", "guru"] as const
const VALID_STATUSES = ["dipinjam", "kembali", "hilang"] as const
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/

class CirculationHttpError extends Error {
    status: number
    extra?: Record<string, unknown>
    constructor(status: number, message: string, extra?: Record<string, unknown>) {
        super(message)
        this.status = status
        this.extra = extra
    }
}

function parseStrictISODate(raw: unknown): Date | null {
    if (typeof raw !== "string") return null
    const trimmed = raw.trim()
    if (!ISO_DATE_RE.test(trimmed)) return null
    const [y, m, d] = trimmed.split("-").map(Number)
    const dt = parseToUTCMidnight(trimmed)
    if (
        Number.isNaN(dt.getTime()) ||
        dt.getUTCFullYear() !== y ||
        dt.getUTCMonth() !== m - 1 ||
        dt.getUTCDate() !== d
    ) {
        return null
    }
    return dt
}

const PEMINJAMAN_INCLUDE = {
    buku: {
        select: {
            id: true,
            judul: true,
            penulis: true,
            lokasi: true,
            jumlahCopy: true,
        },
    },
    siswa: {
        select: {
            id: true,
            nis: true,
            nama: true,
            kelas: true,
        },
    },
} as const

// GET - List circulation records with optional status, search, bukuId & WIB summary
export async function GET(request: Request) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }

        if (!hasRole(session.user.role, VIEW_ROLES)) {
            return NextResponse.json({ error: "Forbidden" }, { status: 403 })
        }

        const { searchParams } = new URL(request.url)
        const statusParam = searchParams.get("status")?.trim() || ""
        const searchParam = searchParams.get("search")?.trim() || ""
        const bukuIdParam = searchParams.get("bukuId")?.trim() || ""
        const pageParam = searchParams.get("page")
        const limitParam = searchParams.get("limit")
        const hasPagination = Boolean(pageParam || limitParam)

        const todayStr = getWIBDateString()
        const todayUtc = parseToUTCMidnight(todayStr)

        const where: Prisma.PeminjamanBukuWhereInput = {}
        if (bukuIdParam) {
            where.bukuId = bukuIdParam
        }

        if (statusParam && statusParam !== "all") {
            if (statusParam === "terlambat") {
                where.status = "dipinjam"
                where.jatuhTempo = { lt: todayUtc }
            } else if ((VALID_STATUSES as readonly string[]).includes(statusParam)) {
                where.status = statusParam
            } else {
                return NextResponse.json(
                    { error: "Filter status tidak valid (dipinjam, terlambat, kembali, hilang)" },
                    { status: 400 }
                )
            }
        }

        if (searchParam) {
            where.OR = [
                { namaPeminjam: { contains: searchParam, mode: "insensitive" } },
                { catatan: { contains: searchParam, mode: "insensitive" } },
                { buku: { judul: { contains: searchParam, mode: "insensitive" } } },
                { buku: { penulis: { contains: searchParam, mode: "insensitive" } } },
                { siswa: { nama: { contains: searchParam, mode: "insensitive" } } },
                { siswa: { nis: { contains: searchParam, mode: "insensitive" } } },
            ]
        }

        type PeminjamanWithRelations = Prisma.PeminjamanBukuGetPayload<{ include: typeof PEMINJAMAN_INCLUDE }>
        let pagination: { total: number; page: number; limit: number; totalPages: number } | undefined
        let records: PeminjamanWithRelations[]

        if (hasPagination) {
            const rawPage = parseInt(pageParam || "1", 10)
            const rawLimit = parseInt(limitParam || "20", 10)
            const page = Number.isNaN(rawPage) ? 1 : Math.max(1, rawPage)
            const limit = Number.isNaN(rawLimit) ? 20 : Math.min(200, Math.max(1, rawLimit))
            const skip = (page - 1) * limit

            const [rawTotal, pagedRecords] = await Promise.all([
                typeof prisma.peminjamanBuku.count === "function"
                    ? prisma.peminjamanBuku.count({ where })
                    : Promise.resolve(undefined),
                prisma.peminjamanBuku.findMany({
                    where,
                    orderBy: { createdAt: "desc" },
                    include: PEMINJAMAN_INCLUDE,
                    skip,
                    take: limit,
                }),
            ])
            records = pagedRecords
            const total = typeof rawTotal === "number" ? rawTotal : records.length
            pagination = {
                total,
                page,
                limit,
                totalPages: Math.ceil(total / limit),
            }
        } else {
            records = await prisma.peminjamanBuku.findMany({
                where,
                orderBy: { createdAt: "desc" },
                include: PEMINJAMAN_INCLUDE,
            })
        }

        const summaryBaseWhere: Prisma.PeminjamanBukuWhereInput = bukuIdParam
            ? { bukuId: bukuIdParam }
            : {}

        let summary = {
            totalDipinjam: 0,
            totalTerlambat: 0,
            totalKembali: 0,
            totalHilang: 0,
        }

        if (typeof prisma.peminjamanBuku.count === "function") {
            const [totalDipinjam, totalTerlambat, totalKembali, totalHilang] = await Promise.all([
                prisma.peminjamanBuku.count({
                    where: { ...summaryBaseWhere, status: "dipinjam" },
                }),
                prisma.peminjamanBuku.count({
                    where: {
                        ...summaryBaseWhere,
                        status: "dipinjam",
                        jatuhTempo: { lt: todayUtc },
                    },
                }),
                prisma.peminjamanBuku.count({
                    where: { ...summaryBaseWhere, status: "kembali" },
                }),
                prisma.peminjamanBuku.count({
                    where: { ...summaryBaseWhere, status: "hilang" },
                }),
            ])

            if (typeof totalDipinjam === "number") {
                summary = {
                    totalDipinjam,
                    totalTerlambat: typeof totalTerlambat === "number" ? totalTerlambat : 0,
                    totalKembali: typeof totalKembali === "number" ? totalKembali : 0,
                    totalHilang: typeof totalHilang === "number" ? totalHilang : 0,
                }
            } else {
                for (const item of records) {
                    if (item.status === "dipinjam") {
                        summary.totalDipinjam += 1
                        if (formatUTCDateString(new Date(item.jatuhTempo)) < todayStr) {
                            summary.totalTerlambat += 1
                        }
                    } else if (item.status === "kembali") {
                        summary.totalKembali += 1
                    } else if (item.status === "hilang") {
                        summary.totalHilang += 1
                    }
                }
            }
        } else {
            for (const item of records) {
                if (item.status === "dipinjam") {
                    summary.totalDipinjam += 1
                    if (formatUTCDateString(new Date(item.jatuhTempo)) < todayStr) {
                        summary.totalTerlambat += 1
                    }
                } else if (item.status === "kembali") {
                    summary.totalKembali += 1
                } else if (item.status === "hilang") {
                    summary.totalHilang += 1
                }
            }
        }

        const data = records.map((item) => {
            const jatuhTempoStr = formatUTCDateString(new Date(item.jatuhTempo))
            const isTerlambat = item.status === "dipinjam" && jatuhTempoStr < todayStr
            return {
                ...item,
                isTerlambat,
            }
        })

        return NextResponse.json({
            data,
            summary,
            today: todayStr,
            ...(pagination ? { pagination } : {}),
        })
    } catch (error) {
        console.error("Error fetching peminjaman buku:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}

// POST - Borrow book (admin & guru)
export async function POST(request: Request) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }

        if (!hasRole(session.user.role, WRITE_ROLES)) {
            return NextResponse.json(
                { error: "Forbidden: hanya admin atau guru yang dapat mencatat peminjaman buku" },
                { status: 403 }
            )
        }

        const body = await request.json()
        const { bukuId, siswaId, namaPeminjam, kelas, tanggalPinjam, jatuhTempo, jumlah, catatan } = body

        const cleanBukuId = typeof bukuId === "string" ? bukuId.trim() : ""
        if (!cleanBukuId) {
            return NextResponse.json({ error: "Buku wajib dipilih" }, { status: 400 })
        }

        const cleanNamaPeminjam = typeof namaPeminjam === "string" ? namaPeminjam.trim() : ""
        if (!cleanNamaPeminjam) {
            return NextResponse.json({ error: "Nama peminjam wajib diisi" }, { status: 400 })
        }

        let parsedJumlah = 1
        if (jumlah !== undefined && jumlah !== null && String(jumlah).trim() !== "") {
            const num = Number(jumlah)
            if (!Number.isInteger(num) || num < 1) {
                return NextResponse.json(
                    { error: "Jumlah peminjaman harus berupa angka bulat minimal 1" },
                    { status: 400 }
                )
            }
            parsedJumlah = num
        }

        let parsedKelas: number | null = null
        if (kelas !== undefined && kelas !== null && String(kelas).trim() !== "") {
            const k = Number(kelas)
            if (!Number.isInteger(k) || k < 1 || k > 6) {
                return NextResponse.json({ error: "Kelas harus berupa angka 1-6" }, { status: 400 })
            }
            parsedKelas = k
        }

        const cleanSiswaId =
            typeof siswaId === "string" && siswaId.trim() !== "" ? siswaId.trim() : null

        const todayStr = getWIBDateString()
        const tanggalPinjamStr =
            tanggalPinjam !== undefined && tanggalPinjam !== null && String(tanggalPinjam).trim() !== ""
                ? String(tanggalPinjam).trim()
                : todayStr

        const parsedTanggalPinjam = parseStrictISODate(tanggalPinjamStr)
        if (!parsedTanggalPinjam) {
            return NextResponse.json(
                { error: "Format tanggal pinjam tidak valid (gunakan YYYY-MM-DD)" },
                { status: 400 }
            )
        }

        const parsedJatuhTempo = parseStrictISODate(jatuhTempo)
        if (!parsedJatuhTempo) {
            return NextResponse.json(
                { error: "Tanggal jatuh tempo wajib diisi dengan format YYYY-MM-DD" },
                { status: 400 }
            )
        }

        if (parsedJatuhTempo.getTime() < parsedTanggalPinjam.getTime()) {
            return NextResponse.json(
                { error: "Tanggal jatuh tempo tidak boleh lebih awal dari tanggal pinjam" },
                { status: 400 }
            )
        }

        const cleanCatatan =
            typeof catatan === "string" && catatan.trim() !== "" ? catatan.trim().slice(0, 500) : null

        const created = await prisma.$transaction(async (tx) => {
            if (typeof tx.$queryRaw === "function") {
                await tx.$queryRaw`SELECT id FROM "Buku" WHERE id = ${cleanBukuId} FOR UPDATE`
            }

            const buku = await tx.buku.findUnique({ where: { id: cleanBukuId } })
            if (!buku) {
                throw new CirculationHttpError(404, "Buku tidak ditemukan")
            }

            const agg = await tx.peminjamanBuku.aggregate({
                where: { bukuId: cleanBukuId, status: { in: ["dipinjam", "hilang"] } },
                _sum: { jumlah: true },
            })
            const unavailableCount = agg?._sum?.jumlah ?? 0
            const tersedia = Math.max(0, buku.jumlahCopy - unavailableCount)

            if (buku.jumlahCopy - unavailableCount < parsedJumlah) {
                throw new CirculationHttpError(
                    409,
                    `Stok buku tidak mencukupi (tersedia ${tersedia} eksemplar).`,
                    { tersedia }
                )
            }

            return tx.peminjamanBuku.create({
                data: {
                    bukuId: cleanBukuId,
                    siswaId: cleanSiswaId,
                    namaPeminjam: cleanNamaPeminjam,
                    kelas: parsedKelas,
                    tanggalPinjam: parsedTanggalPinjam,
                    jatuhTempo: parsedJatuhTempo,
                    jumlah: parsedJumlah,
                    status: "dipinjam",
                    denda: 0,
                    catatan: cleanCatatan,
                },
                include: PEMINJAMAN_INCLUDE,
            })
        })

        await logActivity({
            userId: session.user.id,
            action: "CREATE",
            details: `Mencatat peminjaman buku "${created.buku?.judul || cleanBukuId}" (${parsedJumlah} eks) oleh ${cleanNamaPeminjam}`,
            metadata: {
                peminjamanId: created.id,
                bukuId: cleanBukuId,
                siswaId: cleanSiswaId,
                jumlah: parsedJumlah,
                tanggalPinjam: tanggalPinjamStr,
                jatuhTempo: String(jatuhTempo).trim(),
            },
            ipAddress: extractRequestIp(request.headers),
        })

        return NextResponse.json(created, { status: 201 })
    } catch (error) {
        if (error instanceof CirculationHttpError) {
            return NextResponse.json(
                { error: error.message, ...(error.extra || {}) },
                { status: error.status }
            )
        }
        if (isPrismaErrorCode(error, "P2003")) {
            return NextResponse.json(
                { error: "Referensi buku atau siswa tidak ditemukan" },
                { status: 400 }
            )
        }
        console.error("Error creating peminjaman buku:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}

// PUT - Update circulation record (return / mark lost / update fine — admin & guru)
export async function PUT(request: Request) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }

        if (!hasRole(session.user.role, WRITE_ROLES)) {
            return NextResponse.json(
                { error: "Forbidden: hanya admin atau guru yang dapat memperbarui sirkulasi buku" },
                { status: 403 }
            )
        }

        const body = await request.json()
        const { id, status, tanggalKembali, denda, catatan } = body

        const cleanId = typeof id === "string" ? id.trim() : ""
        if (!cleanId) {
            return NextResponse.json({ error: "ID peminjaman wajib diisi" }, { status: 400 })
        }

        if (typeof status !== "string" || !(VALID_STATUSES as readonly string[]).includes(status)) {
            return NextResponse.json(
                { error: "Status tidak valid (harus dipinjam, kembali, atau hilang)" },
                { status: 400 }
            )
        }

        const existing = await prisma.peminjamanBuku.findUnique({
            where: { id: cleanId },
            include: {
                buku: { select: { id: true, judul: true, jumlahCopy: true } },
            },
        })
        if (!existing) {
            return NextResponse.json({ error: "Data peminjaman tidak ditemukan" }, { status: 404 })
        }

        let parsedDenda = existing.denda
        if (denda !== undefined && denda !== null && String(denda).trim() !== "") {
            const num = Number(denda)
            if (!Number.isInteger(num) || num < 0) {
                return NextResponse.json(
                    { error: "Denda harus berupa angka bulat minimal 0" },
                    { status: 400 }
                )
            }
            parsedDenda = num
        }

        let parsedTanggalKembali: Date | null = existing.tanggalKembali
        if (status === "kembali") {
            if (
                tanggalKembali !== undefined &&
                tanggalKembali !== null &&
                String(tanggalKembali).trim() !== ""
            ) {
                const parsed = parseStrictISODate(tanggalKembali)
                if (!parsed) {
                    return NextResponse.json(
                        { error: "Format tanggal kembali tidak valid (gunakan YYYY-MM-DD)" },
                        { status: 400 }
                    )
                }
                parsedTanggalKembali = parsed
            } else {
                parsedTanggalKembali = parseToUTCMidnight(getWIBDateString())
            }
        } else if (status === "dipinjam") {
            parsedTanggalKembali = null
        } else if (
            tanggalKembali !== undefined &&
            tanggalKembali !== null &&
            String(tanggalKembali).trim() !== ""
        ) {
            const parsed = parseStrictISODate(tanggalKembali)
            if (!parsed) {
                return NextResponse.json(
                    { error: "Format tanggal kembali tidak valid (gunakan YYYY-MM-DD)" },
                    { status: 400 }
                )
            }
            parsedTanggalKembali = parsed
        }

        const updateData: Prisma.PeminjamanBukuUpdateInput = {
            status,
            tanggalKembali: parsedTanggalKembali,
            denda: parsedDenda,
        }
        if (catatan !== undefined) {
            updateData.catatan =
                typeof catatan === "string" && catatan.trim() !== ""
                    ? catatan.trim().slice(0, 500)
                    : null
        }

        // Guard stock atomically under row lock whenever reopening a returned/non-active loan back to "dipinjam" or "hilang"
        const isReopeningToUnavailable =
            existing.status !== "dipinjam" &&
            existing.status !== "hilang" &&
            (status === "dipinjam" || status === "hilang")

        type UpdatedPeminjaman = Prisma.PeminjamanBukuGetPayload<{ include: typeof PEMINJAMAN_INCLUDE }>
        let updated: UpdatedPeminjaman

        if (isReopeningToUnavailable) {
            const runReopen = async (db: typeof prisma | Prisma.TransactionClient) => {
                if (typeof (db as { $queryRaw?: unknown }).$queryRaw === "function") {
                    await (db as Prisma.TransactionClient).$queryRaw`SELECT id FROM "Buku" WHERE id = ${existing.bukuId} FOR UPDATE`
                }

                const freshBuku =
                    typeof db.buku?.findUnique === "function"
                        ? (await db.buku.findUnique({ where: { id: existing.bukuId } })) ?? existing.buku
                        : existing.buku

                if (freshBuku && typeof db.peminjamanBuku?.aggregate === "function") {
                    const agg = await db.peminjamanBuku.aggregate({
                        where: { bukuId: existing.bukuId, status: { in: ["dipinjam", "hilang"] } },
                        _sum: { jumlah: true },
                    })
                    const unavailableCount = agg?._sum?.jumlah ?? 0
                    const tersedia = Math.max(0, freshBuku.jumlahCopy - unavailableCount)
                    const needed = existing.jumlah ?? 1
                    if (freshBuku.jumlahCopy - unavailableCount < needed) {
                        throw new CirculationHttpError(
                            409,
                            `Stok buku tidak mencukupi (tersedia ${tersedia} eksemplar).`,
                            { tersedia }
                        )
                    }
                }

                const record = await db.peminjamanBuku.update({
                    where: { id: cleanId },
                    data: updateData,
                    include: PEMINJAMAN_INCLUDE,
                })
                return { record }
            }

            let txResult: { record: typeof updated } | undefined
            if (typeof prisma.$transaction === "function") {
                txResult = await prisma.$transaction((tx) => runReopen(tx))
            }
            if (!txResult) {
                txResult = await runReopen(prisma)
            }
            updated = txResult.record
        } else {
            updated = await prisma.peminjamanBuku.update({
                where: { id: cleanId },
                data: updateData,
                include: PEMINJAMAN_INCLUDE,
            })
        }

        await logActivity({
            userId: session.user.id,
            action: "UPDATE",
            details: `Memperbarui status peminjaman "${updated.buku?.judul || existing.bukuId}" (${updated.namaPeminjam}) menjadi ${status}`,
            metadata: {
                peminjamanId: updated.id,
                bukuId: updated.bukuId,
                previousStatus: existing.status,
                status,
                denda: parsedDenda,
            },
            ipAddress: extractRequestIp(request.headers),
        })

        return NextResponse.json(updated)
    } catch (error) {
        if (error instanceof CirculationHttpError) {
            return NextResponse.json(
                { error: error.message, ...(error.extra || {}) },
                { status: error.status }
            )
        }
        if (isPrismaErrorCode(error, "P2025")) {
            return NextResponse.json({ error: "Data peminjaman tidak ditemukan" }, { status: 404 })
        }
        console.error("Error updating peminjaman buku:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}

// DELETE - Remove circulation record (admin only)
export async function DELETE(request: Request) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }

        if (session.user.role !== "admin") {
            return NextResponse.json({ error: "Forbidden" }, { status: 403 })
        }

        const { searchParams } = new URL(request.url)
        const id = searchParams.get("id")?.trim() || ""
        if (!id) {
            return NextResponse.json({ error: "ID peminjaman wajib diisi" }, { status: 400 })
        }

        const deleted = await prisma.peminjamanBuku.delete({
            where: { id },
            include: { buku: { select: { judul: true } } },
        })

        await logActivity({
            userId: session.user.id,
            action: "DELETE",
            details: `Menghapus catatan peminjaman "${deleted?.buku?.judul || deleted?.bukuId || id}" (${deleted?.namaPeminjam || "-"})`,
            metadata: {
                peminjamanId: id,
                bukuId: deleted?.bukuId,
            },
            ipAddress: extractRequestIp(request.headers),
        })

        return NextResponse.json({ success: true })
    } catch (error) {
        if (isPrismaErrorCode(error, "P2025")) {
            return NextResponse.json({ error: "Data peminjaman tidak ditemukan" }, { status: 404 })
        }
        console.error("Error deleting peminjaman buku:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}
