import { prisma } from "@/lib/prisma"
import { getAcademicYearOptions, getDefaultAcademicYear } from "@/lib/academicYear"
import { formatUTCDateString, parseToUTCMidnight } from "@/lib/dateUtils"

const MAX_RANGE_DAYS = 400

// Helper: expand date range into array of "YYYY-MM-DD" (Pure UTC with bounded guard)
function expandDateRange(start: Date, end: Date | null): string[] {
    const dates: string[] = []
    const cur = parseToUTCMidnight(start)
    const stop = end ? parseToUTCMidnight(end) : new Date(cur.getTime())

    let guard = 0
    while (cur <= stop && guard < MAX_RANGE_DAYS) {
        dates.push(formatUTCDateString(cur))
        cur.setUTCDate(cur.getUTCDate() + 1)
        guard++
    }
    return dates
}

export const kalenderService = {
    // Ambil data kalender lengkap untuk tahun ajaran tertentu
    async getKalenderData(tahunAjaranParam?: string) {
        let tahunAjaran = tahunAjaranParam
        if (!tahunAjaran) {
            const schoolSettings = await prisma.schoolSettings.findFirst()
            tahunAjaran = schoolSettings?.tahunAjaran || getDefaultAcademicYear()
        }

        const [config, events, configsAll, eventsAll] = await Promise.all([
            prisma.kalenderConfig.findUnique({
                where: { tahunAjaran },
            }),
            prisma.kalenderEvent.findMany({
                where: { tahunAjaran },
                orderBy: { tanggalMulai: "asc" },
            }),
            prisma.kalenderConfig.findMany({
                select: { tahunAjaran: true },
            }),
            prisma.kalenderEvent.findMany({
                select: { tahunAjaran: true },
                distinct: ["tahunAjaran"],
            }),
        ])

        const yearSet = new Set<string>(getAcademicYearOptions(tahunAjaran))
        configsAll.forEach((c) => yearSet.add(c.tahunAjaran))
        eventsAll.forEach((e) => yearSet.add(e.tahunAjaran))
        const availableYears = Array.from(yearSet).sort()

        const holidaySet = new Set<string>()
        for (const ev of events) {
            if (ev.isLibur || ev.tipe === "holiday") {
                const dates = expandDateRange(ev.tanggalMulai, ev.tanggalSelesai)
                dates.forEach((d) => holidaySet.add(d))
            }
        }

        return {
            tahunAjaran,
            config,
            events,
            holidays: Array.from(holidaySet),
            availableYears,
        }
    },

    // Buat agenda kalender baru
    async createEvent(data: {
        tahunAjaran: string
        judul: string
        tanggalMulai: string | Date
        tanggalSelesai?: string | Date | null
        tipe?: string
        isLibur?: boolean
        semester?: number | null
        deskripsi?: string | null
    }) {
        const startDate = parseToUTCMidnight(data.tanggalMulai)
        const endDate = data.tanggalSelesai ? parseToUTCMidnight(data.tanggalSelesai) : null
        if (endDate && endDate < startDate) {
            throw new Error("Tanggal selesai tidak boleh lebih awal dari tanggal mulai.")
        }

        return prisma.kalenderEvent.create({
            data: {
                tahunAjaran: data.tahunAjaran,
                judul: data.judul.trim(),
                tanggalMulai: startDate,
                tanggalSelesai: endDate,
                tipe: data.tipe || "event",
                isLibur: data.isLibur !== undefined ? Boolean(data.isLibur) : data.tipe === "holiday",
                semester: data.semester ? Number(data.semester) : null,
                deskripsi: data.deskripsi || null,
            },
        })
    },

    // Update agenda kalender
    async updateEvent(id: string, data: {
        judul: string
        tanggalMulai: string | Date
        tanggalSelesai?: string | Date | null
        tipe?: string
        isLibur?: boolean
        semester?: number | null
        deskripsi?: string | null
    }) {
        const startDate = parseToUTCMidnight(data.tanggalMulai)
        const endDate = data.tanggalSelesai ? parseToUTCMidnight(data.tanggalSelesai) : null
        if (endDate && endDate < startDate) {
            throw new Error("Tanggal selesai tidak boleh lebih awal dari tanggal mulai.")
        }

        return prisma.kalenderEvent.update({
            where: { id },
            data: {
                judul: data.judul.trim(),
                tanggalMulai: startDate,
                tanggalSelesai: endDate,
                tipe: data.tipe || "event",
                isLibur: data.isLibur !== undefined ? Boolean(data.isLibur) : data.tipe === "holiday",
                semester: data.semester ? Number(data.semester) : null,
                deskripsi: data.deskripsi || null,
            },
        })
    },

    // Hapus agenda kalender
    async deleteEvent(id: string) {
        return prisma.kalenderEvent.delete({ where: { id } })
    },

    // Upsert rentang semester per tahun ajaran
    async upsertConfig(data: {
        tahunAjaran: string
        semester1Mulai: string | Date
        semester1Selesai: string | Date
        semester2Mulai: string | Date
        semester2Selesai: string | Date
    }) {
        const s1Mulai = parseToUTCMidnight(data.semester1Mulai)
        const s1Selesai = parseToUTCMidnight(data.semester1Selesai)
        const s2Mulai = parseToUTCMidnight(data.semester2Mulai)
        const s2Selesai = parseToUTCMidnight(data.semester2Selesai)

        if (s1Selesai < s1Mulai || s2Selesai < s2Mulai) {
            throw new Error("Tanggal selesai semester tidak boleh lebih awal dari tanggal mulai.")
        }

        return prisma.kalenderConfig.upsert({
            where: { tahunAjaran: data.tahunAjaran },
            update: {
                semester1Mulai: s1Mulai,
                semester1Selesai: s1Selesai,
                semester2Mulai: s2Mulai,
                semester2Selesai: s2Selesai,
            },
            create: {
                tahunAjaran: data.tahunAjaran,
                semester1Mulai: s1Mulai,
                semester1Selesai: s1Selesai,
                semester2Mulai: s2Mulai,
                semester2Selesai: s2Selesai,
            },
        })
    },

    // Salin seluruh kalender ke tahun ajaran baru dalam 1 transaksi atomik (+anti-duplikasi)
    async copyKalenderToNewYear(sourceTahunAjaran: string, targetTahunAjaran: string, shiftYears?: number) {
        if (sourceTahunAjaran === targetTahunAjaran) {
            throw new Error("Tahun ajaran asal dan tujuan tidak boleh sama.")
        }

        let derivedShift = shiftYears
        if (derivedShift === undefined || derivedShift === null || !Number.isInteger(derivedShift)) {
            const srcStart = parseInt(String(sourceTahunAjaran).split("/")[0], 10)
            const dstStart = parseInt(String(targetTahunAjaran).split("/")[0], 10)
            derivedShift = !Number.isNaN(srcStart) && !Number.isNaN(dstStart) ? dstStart - srcStart : 1
        }
        const safeShift = Number.isInteger(derivedShift) && Math.abs(derivedShift) <= 10 ? derivedShift : 1

        const [sourceConfig, sourceEvents, existingTargetEvents] = await Promise.all([
            prisma.kalenderConfig.findUnique({ where: { tahunAjaran: sourceTahunAjaran } }),
            prisma.kalenderEvent.findMany({ where: { tahunAjaran: sourceTahunAjaran } }),
            prisma.kalenderEvent.count({ where: { tahunAjaran: targetTahunAjaran } }),
        ])

        if (!sourceConfig && sourceEvents.length === 0) {
            throw new Error(`Tidak ada data kalender ditemukan untuk tahun ajaran ${sourceTahunAjaran}`)
        }
        if (existingTargetEvents > 0) {
            throw new Error(
                `Tahun ajaran ${targetTahunAjaran} sudah memiliki ${existingTargetEvents} agenda. Hapus terlebih dahulu jika ingin menyalin ulang.`
            )
        }

        const shiftDateUTC = (d: Date): Date => {
            const base = parseToUTCMidnight(d)
            return new Date(Date.UTC(base.getUTCFullYear() + safeShift, base.getUTCMonth(), base.getUTCDate(), 0, 0, 0, 0))
        }

        const copiedCount = await prisma.$transaction(async (tx) => {
            if (sourceConfig) {
                await tx.kalenderConfig.upsert({
                    where: { tahunAjaran: targetTahunAjaran },
                    update: {
                        semester1Mulai: shiftDateUTC(sourceConfig.semester1Mulai),
                        semester1Selesai: shiftDateUTC(sourceConfig.semester1Selesai),
                        semester2Mulai: shiftDateUTC(sourceConfig.semester2Mulai),
                        semester2Selesai: shiftDateUTC(sourceConfig.semester2Selesai),
                    },
                    create: {
                        tahunAjaran: targetTahunAjaran,
                        semester1Mulai: shiftDateUTC(sourceConfig.semester1Mulai),
                        semester1Selesai: shiftDateUTC(sourceConfig.semester1Selesai),
                        semester2Mulai: shiftDateUTC(sourceConfig.semester2Mulai),
                        semester2Selesai: shiftDateUTC(sourceConfig.semester2Selesai),
                    },
                })
            }

            if (sourceEvents.length > 0) {
                const created = await tx.kalenderEvent.createMany({
                    data: sourceEvents.map((ev) => ({
                        tahunAjaran: targetTahunAjaran,
                        judul: ev.judul,
                        tanggalMulai: shiftDateUTC(ev.tanggalMulai),
                        tanggalSelesai: ev.tanggalSelesai ? shiftDateUTC(ev.tanggalSelesai) : null,
                        tipe: ev.tipe,
                        isLibur: ev.isLibur,
                        semester: ev.semester,
                        deskripsi: ev.deskripsi,
                    })),
                })
                return created.count
            }
            return 0
        })

        return {
            copiedCount,
            message: `Berhasil menyalin kalender dari ${sourceTahunAjaran} ke ${targetTahunAjaran} (${copiedCount} agenda)`,
        }
    },
}
