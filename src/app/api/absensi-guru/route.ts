import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { parseToUTCMidnight } from "@/lib/dateUtils"
import { hasActiveSession } from "@/lib/security"
import { logActivity, extractRequestIp } from "@/lib/activityLog"

export const dynamic = 'force-dynamic'

const MAX_SIGNATURE_BYTES = 300_000
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/
const VALID_TEACHER_STATUSES = new Set(["H", "S", "I", "DL", "C", "A"])

function isValidSignature(sig: unknown): boolean {
    if (sig === null || sig === undefined || sig === "") return true
    if (typeof sig !== "string") return false
    if (sig.length > MAX_SIGNATURE_BYTES) return false
    return /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(sig)
}

// GET teacher attendance by date
export async function GET(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }
        if (!["admin", "kepsek", "pengawas"].includes(session.user.role)) {
            return NextResponse.json({ error: "Forbidden" }, { status: 403 })
        }

        const { searchParams } = new URL(request.url)
        const tanggal = searchParams.get("tanggal")
        const bulan = searchParams.get("bulan") // Format: YYYY-MM

        if (tanggal) {
            if (!DATE_RE.test(tanggal)) {
                return NextResponse.json({ error: "Format tanggal harus YYYY-MM-DD" }, { status: 400 })
            }
            const dateObj = parseToUTCMidnight(tanggal)

            const attendance = await prisma.absensiGuru.findMany({
                where: {
                    tanggal: dateObj
                },
                include: {
                    user: {
                        select: { name: true }
                    }
                }
            })

            const result = attendance.map(a => ({
                userId: a.userId,
                userName: a.user?.name || "",
                status: a.status || "H",
                keterangan: a.keterangan || "",
                waktuDatang: a.waktuDatang || "",
                ttdDatang: a.ttdDatang || "",
                waktuPulang: a.waktuPulang || "",
                ttdPulang: a.ttdPulang || "",
            }))

            return NextResponse.json(result)
        }

        if (bulan) {
            if (!MONTH_RE.test(bulan)) {
                return NextResponse.json({ error: "Format bulan harus YYYY-MM" }, { status: 400 })
            }
            // Monthly recap — omit raw base64 signature blobs (ttdDatang/ttdPulang) to prevent payload explosion
            const [year, month] = bulan.split("-").map(Number)
            const startDate = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0, 0))
            const endDate = new Date(Date.UTC(year, month, 0, 23, 59, 59, 999))

            const attendance = await prisma.absensiGuru.findMany({
                where: {
                    tanggal: {
                        gte: startDate,
                        lte: endDate
                    }
                },
                select: {
                    id: true,
                    userId: true,
                    tanggal: true,
                    status: true,
                    keterangan: true,
                    waktuDatang: true,
                    waktuPulang: true,
                    user: {
                        select: {
                            name: true,
                            nip: true,
                            role: true,
                        }
                    }
                }
            })

            return NextResponse.json(attendance)
        }

        return NextResponse.json({ error: "Parameter tanggal atau bulan required" }, { status: 400 })
    } catch (error) {
        console.error("Error fetching teacher attendance:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}

// POST save teacher attendance
export async function POST(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }
        if (session.user.role !== "admin") {
            return NextResponse.json({ error: "Forbidden: Hanya admin yang dapat menyimpan absensi guru" }, { status: 403 })
        }

        const body = await request.json()
        const { tanggal, attendance } = body

        if (!tanggal || !DATE_RE.test(String(tanggal)) || !Array.isArray(attendance) || attendance.length === 0) {
            return NextResponse.json({ error: "Data tanggal (YYYY-MM-DD) dan daftar absensi wajib valid" }, { status: 400 })
        }
        if (attendance.length > 100) {
            return NextResponse.json({ error: "Maksimal 100 entri absensi guru per permintaan" }, { status: 400 })
        }

        for (const att of attendance) {
            if (!att?.userId || typeof att.userId !== "string") {
                return NextResponse.json({ error: "Setiap entri wajib memiliki userId yang valid" }, { status: 400 })
            }
            if (att.status && !VALID_TEACHER_STATUSES.has(String(att.status))) {
                return NextResponse.json({ error: `Status kehadiran guru tidak valid: ${att.status} (harus H/S/I/DL/C/A)` }, { status: 400 })
            }
            if (att.keterangan && String(att.keterangan).length > 200) {
                return NextResponse.json({ error: "Keterangan maksimal 200 karakter" }, { status: 400 })
            }
            if (att.waktuDatang && !TIME_RE.test(String(att.waktuDatang))) {
                return NextResponse.json({ error: `Format waktu datang tidak valid: ${att.waktuDatang}` }, { status: 400 })
            }
            if (att.waktuPulang && !TIME_RE.test(String(att.waktuPulang))) {
                return NextResponse.json({ error: `Format waktu pulang tidak valid: ${att.waktuPulang}` }, { status: 400 })
            }
            if (!isValidSignature(att.ttdDatang) || !isValidSignature(att.ttdPulang)) {
                return NextResponse.json({ error: "Format tanda tangan harus gambar PNG/JPEG/WEBP (maks 300KB)" }, { status: 400 })
            }
        }

        // Verify submitted userIds exist and are active before writing
        const uniqueUserIds = Array.from(
            new Set(attendance.map((att: { userId: string }) => att.userId))
        )
        const activeUsers = await prisma.user.findMany({
            where: { id: { in: uniqueUserIds }, isActive: true },
            select: { id: true },
        })
        const validUserIdSet = new Set(activeUsers.map((u) => u.id))
        const unknownUserIds = uniqueUserIds.filter((id) => !validUserIdSet.has(id))
        if (unknownUserIds.length > 0) {
            return NextResponse.json(
                { error: `Terdapat ${unknownUserIds.length} userId guru tidak ditemukan atau tidak aktif.` },
                { status: 400 }
            )
        }

        const dateObj = parseToUTCMidnight(tanggal)

        // Batch execution with prisma.$transaction
        await prisma.$transaction(
            attendance.map((att: { userId: string; status?: string; keterangan?: string | null; waktuDatang?: string | null; ttdDatang?: string | null; waktuPulang?: string | null; ttdPulang?: string | null }) => {
                const { userId, status, keterangan, waktuDatang, ttdDatang, waktuPulang, ttdPulang } = att
                const normalizedStatus = status && VALID_TEACHER_STATUSES.has(status) ? status : "H"
                const normalizedKet = keterangan ? String(keterangan).trim().slice(0, 200) : null
                return prisma.absensiGuru.upsert({
                    where: {
                        userId_tanggal: { userId, tanggal: dateObj }
                    },
                    update: {
                        status: normalizedStatus,
                        keterangan: normalizedKet,
                        waktuDatang: waktuDatang || null,
                        ttdDatang: ttdDatang || null,
                        waktuPulang: waktuPulang || null,
                        ttdPulang: ttdPulang || null,
                    },
                    create: {
                        userId,
                        tanggal: dateObj,
                        status: normalizedStatus,
                        keterangan: normalizedKet,
                        waktuDatang: waktuDatang || null,
                        ttdDatang: ttdDatang || null,
                        waktuPulang: waktuPulang || null,
                        ttdPulang: ttdPulang || null,
                    }
                })
            })
        )

        await logActivity({
            userId: session.user.id,
            action: "UPDATE",
            details: `Menyimpan absensi guru tanggal ${tanggal} (${attendance.length} entri)`,
            metadata: { tanggal, count: attendance.length },
            ipAddress: extractRequestIp(request.headers),
        })

        return NextResponse.json({ success: true, count: attendance.length })
    } catch (error) {
        console.error("Error saving teacher attendance:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}
