// Preset Hari Libur Nasional & Cuti Bersama Indonesia (SKB 3 Menteri) per Tahun Ajaran

export interface HolidayPresetEvent {
    judul: string
    tanggalMulai: string   // YYYY-MM-DD
    tanggalSelesai?: string // YYYY-MM-DD (optional multi-day)
    tipe: "holiday" | "semester" | "exam" | "event"
    semester: 1 | 2
    isLibur: boolean
    deskripsi?: string
}

export const HOLIDAY_PRESETS_BY_YEAR: Record<string, HolidayPresetEvent[]> = {
    "2025/2026": [
        { judul: "HUT Kemerdekaan RI ke-80", tanggalMulai: "2025-08-17", tipe: "holiday", semester: 1, isLibur: true, deskripsi: "Hari Libur Nasional (SKB 3 Menteri)" },
        { judul: "Cuti Bersama HUT RI", tanggalMulai: "2025-08-18", tipe: "holiday", semester: 1, isLibur: true, deskripsi: "Cuti Bersama Nasional" },
        { judul: "Maulid Nabi Muhammad SAW", tanggalMulai: "2025-09-05", tipe: "holiday", semester: 1, isLibur: true, deskripsi: "Hari Libur Nasional" },
        { judul: "Hari Raya Natal & Cuti Bersama", tanggalMulai: "2025-12-25", tanggalSelesai: "2025-12-26", tipe: "holiday", semester: 1, isLibur: true, deskripsi: "Hari Libur Nasional & Cuti Bersama" },
        { judul: "Libur Akhir Semester 1", tanggalMulai: "2025-12-22", tanggalSelesai: "2026-01-03", tipe: "semester", semester: 1, isLibur: true, deskripsi: "Libur Semester Ganjil" },
        { judul: "Tahun Baru Masehi 2026", tanggalMulai: "2026-01-01", tipe: "holiday", semester: 2, isLibur: true, deskripsi: "Hari Libur Nasional" },
        { judul: "Isra Mi'raj Nabi Muhammad SAW", tanggalMulai: "2026-01-16", tipe: "holiday", semester: 2, isLibur: true, deskripsi: "Hari Libur Nasional" },
        { judul: "Tahun Baru Imlek 2577", tanggalMulai: "2026-02-17", tipe: "holiday", semester: 2, isLibur: true, deskripsi: "Hari Libur Nasional" },
        { judul: "Hari Suci Nyepi (Tahun Baru Saka 1948)", tanggalMulai: "2026-03-19", tipe: "holiday", semester: 2, isLibur: true, deskripsi: "Hari Libur Nasional" },
        { judul: "Hari Raya Idul Fitri 1447 H & Cuti Bersama", tanggalMulai: "2026-03-18", tanggalSelesai: "2026-03-27", tipe: "holiday", semester: 2, isLibur: true, deskripsi: "Libur & Cuti Bersama Idul Fitri" },
        { judul: "Wafat Yesus Kristus", tanggalMulai: "2026-04-03", tipe: "holiday", semester: 2, isLibur: true, deskripsi: "Hari Libur Nasional" },
        { judul: "Hari Buruh Internasional", tanggalMulai: "2026-05-01", tipe: "holiday", semester: 2, isLibur: true, deskripsi: "Hari Libur Nasional" },
        { judul: "Kenaikan Yesus Kristus", tanggalMulai: "2026-05-14", tipe: "holiday", semester: 2, isLibur: true, deskripsi: "Hari Libur Nasional" },
        { judul: "Hari Raya Idul Adha 1447 H", tanggalMulai: "2026-05-27", tipe: "holiday", semester: 2, isLibur: true, deskripsi: "Hari Libur Nasional" },
        { judul: "Hari Raya Waisak 2570 BE", tanggalMulai: "2026-05-31", tipe: "holiday", semester: 2, isLibur: true, deskripsi: "Hari Libur Nasional" },
        { judul: "Hari Lahir Pancasila", tanggalMulai: "2026-06-01", tipe: "holiday", semester: 2, isLibur: true, deskripsi: "Hari Libur Nasional" },
        { judul: "Tahun Baru Islam 1448 H", tanggalMulai: "2026-06-16", tipe: "holiday", semester: 2, isLibur: true, deskripsi: "Hari Libur Nasional" },
    ],
    "2026/2027": [
        { judul: "HUT Kemerdekaan RI ke-81", tanggalMulai: "2026-08-17", tipe: "holiday", semester: 1, isLibur: true, deskripsi: "Hari Libur Nasional (SKB 3 Menteri)" },
        { judul: "Maulid Nabi Muhammad SAW", tanggalMulai: "2026-08-25", tipe: "holiday", semester: 1, isLibur: true, deskripsi: "Hari Libur Nasional" },
        { judul: "Hari Raya Natal", tanggalMulai: "2026-12-25", tipe: "holiday", semester: 1, isLibur: true, deskripsi: "Hari Libur Nasional" },
        { judul: "Libur Akhir Semester 1", tanggalMulai: "2026-12-21", tanggalSelesai: "2027-01-02", tipe: "semester", semester: 1, isLibur: true, deskripsi: "Libur Semester Ganjil" },
        { judul: "Tahun Baru Masehi 2027", tanggalMulai: "2027-01-01", tipe: "holiday", semester: 2, isLibur: true, deskripsi: "Hari Libur Nasional" },
        { judul: "Isra Mi'raj Nabi Muhammad SAW", tanggalMulai: "2027-01-05", tipe: "holiday", semester: 2, isLibur: true, deskripsi: "Hari Libur Nasional" },
        { judul: "Tahun Baru Imlek 2578", tanggalMulai: "2027-02-06", tipe: "holiday", semester: 2, isLibur: true, deskripsi: "Hari Libur Nasional" },
        { judul: "Hari Suci Nyepi (Tahun Baru Saka 1949)", tanggalMulai: "2027-03-09", tipe: "holiday", semester: 2, isLibur: true, deskripsi: "Hari Libur Nasional" },
        { judul: "Hari Raya Idul Fitri 1448 H & Cuti Bersama", tanggalMulai: "2027-03-08", tanggalSelesai: "2027-03-17", tipe: "holiday", semester: 2, isLibur: true, deskripsi: "Libur & Cuti Bersama Idul Fitri" },
        { judul: "Wafat Yesus Kristus", tanggalMulai: "2027-03-26", tipe: "holiday", semester: 2, isLibur: true, deskripsi: "Hari Libur Nasional" },
        { judul: "Hari Buruh Internasional", tanggalMulai: "2027-05-01", tipe: "holiday", semester: 2, isLibur: true, deskripsi: "Hari Libur Nasional" },
        { judul: "Kenaikan Yesus Kristus", tanggalMulai: "2027-05-06", tipe: "holiday", semester: 2, isLibur: true, deskripsi: "Hari Libur Nasional" },
        { judul: "Hari Raya Idul Adha 1448 H", tanggalMulai: "2027-05-16", tipe: "holiday", semester: 2, isLibur: true, deskripsi: "Hari Libur Nasional" },
        { judul: "Hari Raya Waisak 2571 BE", tanggalMulai: "2027-05-20", tipe: "holiday", semester: 2, isLibur: true, deskripsi: "Hari Libur Nasional" },
        { judul: "Hari Lahir Pancasila", tanggalMulai: "2027-06-01", tipe: "holiday", semester: 2, isLibur: true, deskripsi: "Hari Libur Nasional" },
        { judul: "Tahun Baru Islam 1449 H", tanggalMulai: "2027-06-06", tipe: "holiday", semester: 2, isLibur: true, deskripsi: "Hari Libur Nasional" },
    ],
    "2027/2028": [
        { judul: "Maulid Nabi Muhammad SAW", tanggalMulai: "2027-08-14", tipe: "holiday", semester: 1, isLibur: true, deskripsi: "Hari Libur Nasional" },
        { judul: "HUT Kemerdekaan RI ke-82", tanggalMulai: "2027-08-17", tipe: "holiday", semester: 1, isLibur: true, deskripsi: "Hari Libur Nasional (SKB 3 Menteri)" },
        { judul: "Isra Mi'raj Nabi Muhammad SAW", tanggalMulai: "2027-12-26", tipe: "holiday", semester: 1, isLibur: true, deskripsi: "Hari Libur Nasional" },
        { judul: "Hari Raya Natal", tanggalMulai: "2027-12-25", tipe: "holiday", semester: 1, isLibur: true, deskripsi: "Hari Libur Nasional" },
        { judul: "Libur Akhir Semester 1", tanggalMulai: "2027-12-20", tanggalSelesai: "2028-01-02", tipe: "semester", semester: 1, isLibur: true, deskripsi: "Libur Semester Ganjil" },
        { judul: "Tahun Baru Masehi 2028", tanggalMulai: "2028-01-01", tipe: "holiday", semester: 2, isLibur: true, deskripsi: "Hari Libur Nasional" },
        { judul: "Tahun Baru Imlek 2579", tanggalMulai: "2028-01-26", tipe: "holiday", semester: 2, isLibur: true, deskripsi: "Hari Libur Nasional" },
        { judul: "Hari Raya Idul Fitri 1449 H & Cuti Bersama", tanggalMulai: "2028-02-25", tanggalSelesai: "2028-03-03", tipe: "holiday", semester: 2, isLibur: true, deskripsi: "Libur & Cuti Bersama Idul Fitri" },
        { judul: "Hari Suci Nyepi (Tahun Baru Saka 1950)", tanggalMulai: "2028-03-27", tipe: "holiday", semester: 2, isLibur: true, deskripsi: "Hari Libur Nasional" },
        { judul: "Wafat Yesus Kristus", tanggalMulai: "2028-04-14", tipe: "holiday", semester: 2, isLibur: true, deskripsi: "Hari Libur Nasional" },
        { judul: "Hari Buruh Internasional", tanggalMulai: "2028-05-01", tipe: "holiday", semester: 2, isLibur: true, deskripsi: "Hari Libur Nasional" },
        { judul: "Hari Raya Idul Adha 1449 H", tanggalMulai: "2028-05-05", tipe: "holiday", semester: 2, isLibur: true, deskripsi: "Hari Libur Nasional" },
        { judul: "Hari Raya Waisak 2572 BE", tanggalMulai: "2028-05-09", tipe: "holiday", semester: 2, isLibur: true, deskripsi: "Hari Libur Nasional" },
        { judul: "Kenaikan Yesus Kristus", tanggalMulai: "2028-05-25", tipe: "holiday", semester: 2, isLibur: true, deskripsi: "Hari Libur Nasional" },
        { judul: "Tahun Baru Islam 1450 H", tanggalMulai: "2028-05-25", tipe: "holiday", semester: 2, isLibur: true, deskripsi: "Hari Libur Nasional" },
        { judul: "Hari Lahir Pancasila", tanggalMulai: "2028-06-01", tipe: "holiday", semester: 2, isLibur: true, deskripsi: "Hari Libur Nasional" },
    ],
}

export function getPresetHolidaysForYear(tahunAjaran: string): HolidayPresetEvent[] {
    if (HOLIDAY_PRESETS_BY_YEAR[tahunAjaran]) {
        return HOLIDAY_PRESETS_BY_YEAR[tahunAjaran]
    }
    // Synthesize fixed Gregorian national holidays for any other YYYY/YYYY academic year
    const match = /^(\d{4})\/(\d{4})$/.exec(tahunAjaran.trim())
    if (!match) return []
    const y1 = Number(match[1])
    const y2 = Number(match[2])
    return [
        { judul: "HUT Kemerdekaan RI", tanggalMulai: `${y1}-08-17`, tipe: "holiday", semester: 1, isLibur: true, deskripsi: "Hari Libur Nasional Tetap" },
        { judul: "Hari Raya Natal", tanggalMulai: `${y1}-12-25`, tipe: "holiday", semester: 1, isLibur: true, deskripsi: "Hari Libur Nasional Tetap" },
        { judul: "Tahun Baru Masehi", tanggalMulai: `${y2}-01-01`, tipe: "holiday", semester: 2, isLibur: true, deskripsi: "Hari Libur Nasional Tetap" },
        { judul: "Hari Buruh Internasional", tanggalMulai: `${y2}-05-01`, tipe: "holiday", semester: 2, isLibur: true, deskripsi: "Hari Libur Nasional Tetap" },
        { judul: "Hari Lahir Pancasila", tanggalMulai: `${y2}-06-01`, tipe: "holiday", semester: 2, isLibur: true, deskripsi: "Hari Libur Nasional Tetap" },
    ]
}

export interface MonthlyRpeRow {
    month: number        // 0..11
    year: number
    label: string        // e.g. "Juli 2026"
    totalWeeks: number
    nonEffectiveWeeks: number
    effectiveWeeks: number
    effectiveDays: number
    holidayDays: number
}

const BULAN_ID = [
    "Januari", "Februari", "Maret", "April", "Mei", "Juni",
    "Juli", "Agustus", "September", "Oktober", "November", "Desember",
]

/**
 * Computes Rincian Pekan Efektif (RPE) per month across a semester date range.
 * Standard Indonesian SD Prota/Promes formula:
 * - totalWeeks: weekday-containing Monday-Friday calendar weeks in the month within the range
 * - holidayDays: Mon-Fri dates inside the range marked as holiday
 * - nonEffectiveWeeks: actual calendar weeks in the month having >= 3 holiday school-days
 *   (or where all school-days in that week within the month/range are holidays)
 * - effectiveWeeks: Math.max(0, totalWeeks - nonEffectiveWeeks)
 */
export function computeRincianPekanEfektif(
    startYmd: string,
    endYmd: string,
    holidayDates: Set<string>
): MonthlyRpeRow[] {
    const start = new Date(`${startYmd}T00:00:00.000Z`)
    const end = new Date(`${endYmd}T00:00:00.000Z`)
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) return []

    const monthMap = new Map<string, {
        year: number
        month: number
        weeks: Map<string, { schoolDays: number; holidayDays: number }>
        effectiveDays: number
        holidayDays: number
    }>()

    const cur = new Date(start.getTime())
    let guard = 0
    while (cur <= end && guard < 400) {
        guard++
        const dow = cur.getUTCDay() // 0=Sun, 6=Sat
        if (dow !== 0 && dow !== 6) {
            const y = cur.getUTCFullYear()
            const m = cur.getUTCMonth()
            const key = `${y}-${String(m + 1).padStart(2, "0")}`
            if (!monthMap.has(key)) {
                monthMap.set(key, { year: y, month: m, weeks: new Map(), effectiveDays: 0, holidayDays: 0 })
            }
            const bucket = monthMap.get(key)!
            // ISO-like Monday week start key
            const monday = new Date(cur.getTime())
            monday.setUTCDate(monday.getUTCDate() - ((dow + 6) % 7))
            const weekKey = monday.toISOString().slice(0, 10)
            let weekStats = bucket.weeks.get(weekKey)
            if (!weekStats) {
                weekStats = { schoolDays: 0, holidayDays: 0 }
                bucket.weeks.set(weekKey, weekStats)
            }
            weekStats.schoolDays += 1

            const ymd = cur.toISOString().slice(0, 10)
            if (holidayDates.has(ymd)) {
                bucket.holidayDays += 1
                weekStats.holidayDays += 1
            } else {
                bucket.effectiveDays += 1
            }
        }
        cur.setUTCDate(cur.getUTCDate() + 1)
    }

    return Array.from(monthMap.values()).map((b) => {
        const totalWeeks = b.weeks.size
        let nonEffectiveWeeks = 0
        for (const week of b.weeks.values()) {
            if (week.holidayDays >= 3 || (week.schoolDays > 0 && week.holidayDays >= week.schoolDays)) {
                nonEffectiveWeeks += 1
            }
        }
        const effectiveWeeks = Math.max(0, totalWeeks - nonEffectiveWeeks)
        return {
            month: b.month,
            year: b.year,
            label: `${BULAN_ID[b.month]} ${b.year}`,
            totalWeeks,
            nonEffectiveWeeks,
            effectiveWeeks,
            effectiveDays: b.effectiveDays,
            holidayDays: b.holidayDays,
        }
    })
}
