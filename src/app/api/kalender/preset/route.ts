import { NextRequest, NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { Prisma } from "@prisma/client"
import { hasActiveSession } from "@/lib/security"
import { getPresetHolidaysForYear } from "@/lib/holidayPresets"
import { formatUTCDateString, parseToUTCMidnight } from "@/lib/dateUtils"
import { extractRequestIp, logActivity } from "@/lib/activityLog"

export const dynamic = "force-dynamic"

const ACADEMIC_YEAR_REGEX = /^\d{4}\/\d{4}$/

function makeEventKey(judul: string, ymd: string): string {
    return `${judul.trim().toLowerCase()}|${ymd}`
}

export async function POST(request: NextRequest) {
    const session = await getServerSession(authOptions)
    if (!hasActiveSession(session)) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }
    if (session.user.role !== "admin") {
        return NextResponse.json(
            { error: "Akses ditolak. Hanya admin yang diizinkan mengimpor preset libur." },
            { status: 403 }
        )
    }

    try {
        const body = await request.json()
        const rawTahunAjaran = typeof body?.tahunAjaran === "string" ? body.tahunAjaran.trim() : ""

        if (!ACADEMIC_YEAR_REGEX.test(rawTahunAjaran)) {
            return NextResponse.json(
                { error: "Format tahunAjaran tidak valid. Gunakan format YYYY/YYYY (contoh: 2026/2027)." },
                { status: 400 }
            )
        }

        const presets = getPresetHolidaysForYear(rawTahunAjaran)
        if (presets.length === 0) {
            return NextResponse.json(
                { error: `Tidak ada preset hari libur untuk tahun ajaran ${rawTahunAjaran}.` },
                { status: 400 }
            )
        }

        const runPresetImport = async (db: typeof prisma | Prisma.TransactionClient) => {
            if (typeof (db as { $executeRaw?: unknown }).$executeRaw === "function") {
                await (db as Prisma.TransactionClient).$executeRaw`SELECT pg_advisory_xact_lock(74202602)`
            }

            const existingEvents = await db.kalenderEvent.findMany({
                where: { tahunAjaran: rawTahunAjaran },
                select: { judul: true, tanggalMulai: true },
            })

            const existingKeys = new Set<string>(
                existingEvents.map((ev) =>
                    makeEventKey(ev.judul, formatUTCDateString(parseToUTCMidnight(ev.tanggalMulai)))
                )
            )

            const toInsert: Array<{
                tahunAjaran: string
                semester: number
                tanggalMulai: Date
                tanggalSelesai: Date | null
                judul: string
                deskripsi: string | null
                tipe: string
                isLibur: boolean
            }> = []

            let skippedCount = 0
            for (const item of presets) {
                const key = makeEventKey(item.judul, item.tanggalMulai)
                if (existingKeys.has(key)) {
                    skippedCount++
                    continue
                }
                existingKeys.add(key)
                toInsert.push({
                    tahunAjaran: rawTahunAjaran,
                    semester: item.semester,
                    tanggalMulai: parseToUTCMidnight(item.tanggalMulai),
                    tanggalSelesai: item.tanggalSelesai ? parseToUTCMidnight(item.tanggalSelesai) : null,
                    judul: item.judul.trim(),
                    deskripsi: item.deskripsi || null,
                    tipe: item.tipe,
                    isLibur: item.isLibur,
                })
            }

            let createdCount = 0
            if (toInsert.length > 0) {
                const res = await db.kalenderEvent.createMany({
                    data: toInsert,
                })
                createdCount = res?.count ?? toInsert.length
            }

            return { created: createdCount, skipped: skippedCount }
        }

        let importResult: { created: number; skipped: number } | undefined
        if (typeof prisma.$transaction === "function") {
            importResult = await prisma.$transaction((tx) => runPresetImport(tx))
        }
        if (!importResult) {
            importResult = await runPresetImport(prisma)
        }
        const { created, skipped } = importResult

        await logActivity({
            userId: session.user.id,
            action: "IMPORT_PRESET",
            details: `Import preset SKB 3 Menteri TA ${rawTahunAjaran}: ${created} ditambahkan, ${skipped} dilewati`,
            metadata: {
                tahunAjaran: rawTahunAjaran,
                created,
                skipped,
                total: presets.length,
            },
            ipAddress: extractRequestIp(request.headers),
        })

        return NextResponse.json({
            created,
            skipped,
            total: presets.length,
            message:
                created > 0
                    ? `Berhasil mengimpor ${created} hari libur nasional TA ${rawTahunAjaran}${skipped > 0 ? ` (${skipped} sudah ada dan dilewati)` : ""}.`
                    : `Seluruh ${skipped} hari libur preset TA ${rawTahunAjaran} sudah tersedia di kalender.`,
        })
    } catch (error) {
        console.error("Error importing holiday presets:", error)
        return NextResponse.json(
            { error: "Gagal mengimpor preset hari libur nasional" },
            { status: 500 }
        )
    }
}
