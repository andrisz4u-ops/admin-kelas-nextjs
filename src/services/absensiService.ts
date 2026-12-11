import { prisma } from "@/lib/prisma"
import { formatUTCDateString, parseToUTCMidnight } from "@/lib/dateUtils"
import { getSchoolDays, getSemesterRange, getMonthRange } from "@/lib/schoolCalendar"
import { getDefaultAcademicYear } from "@/lib/academicYear"

// Helper: tentukan tahunAjaran & semester dari tanggal
export function determineTahunAjaranSemester(date: Date): { tahunAjaran: string; semester: number } {
    const month = date.getUTCMonth() // 0-indexed
    const year = date.getUTCFullYear()
    if (month >= 6) { // Juli-Desember = Semester 1
        return { tahunAjaran: `${year}/${year + 1}`, semester: 1 }
    } else { // Januari-Juni = Semester 2
        return { tahunAjaran: `${year - 1}/${year}`, semester: 2 }
    }
}

export const absensiService = {
    // Ambil data absensi harian per kelas dan tanggal
    async getAbsensiByKelasDanTanggal(kelas: number, tanggalStr: string) {
        const queryDate = parseToUTCMidnight(tanggalStr)
        const queryDateEnd = new Date(queryDate.getTime() + 24 * 60 * 60 * 1000 - 1)

        return prisma.absensi.findMany({
            where: {
                kelas,
                tanggal: {
                    gte: queryDate,
                    lte: queryDateEnd,
                },
            },
            select: {
                siswaId: true,
                status: true,
                siswa: {
                    select: {
                        nama: true,
                        nis: true,
                    },
                },
            },
        })
    },

    // Simpan absensi dalam batch transaction beserta auto-sync ke jurnal agenda
    async saveBatchAbsensi(params: {
        entries: Array<{ siswaId: string; status: string; tanggal?: string }>
        targetKelas: number
        bodyTahunAjaran?: string
        bodySemester?: number
    }) {
        const { entries, targetKelas, bodyTahunAjaran, bodySemester } = params

        const distinctDates = new Map<string, Date>()

        const upsertOps = entries.map((entry) => {
            const dateNormalized = parseToUTCMidnight(entry.tanggal)
            const dateKey = formatUTCDateString(dateNormalized)
            if (!distinctDates.has(dateKey)) {
                distinctDates.set(dateKey, dateNormalized)
            }

            // Use explicit bodyTahunAjaran/bodySemester if provided; otherwise auto-detect from entry date so backdating works accurately
            const autoDetected = determineTahunAjaranSemester(dateNormalized)
            const entryTahunAjaran = bodyTahunAjaran || autoDetected.tahunAjaran
            const entrySemester = bodySemester || autoDetected.semester

            return prisma.absensi.upsert({
                where: {
                    siswaId_tanggal: {
                        siswaId: entry.siswaId,
                        tanggal: dateNormalized,
                    },
                },
                update: {
                    status: entry.status,
                    tahunAjaran: entryTahunAjaran,
                    semester: entrySemester,
                    kelas: targetKelas || 1,
                },
                create: {
                    siswaId: entry.siswaId,
                    tanggal: dateNormalized,
                    status: entry.status,
                    tahunAjaran: entryTahunAjaran,
                    semester: entrySemester,
                    kelas: targetKelas || 1,
                },
            })
        })

        // Batch execution
        await prisma.$transaction(upsertOps)

        // Sinkronisasi otomatis ke Jurnal untuk setiap tanggal yang disimpan
        if (distinctDates.size > 0 && targetKelas) {
            try {
                const allActiveStudents = await prisma.siswa.count({
                    where: { kelas: targetKelas, status: "aktif" },
                })

                for (const targetDateNormalized of distinctDates.values()) {
                    const absentList = await prisma.absensi.findMany({
                        where: {
                            kelas: targetKelas,
                            tanggal: targetDateNormalized,
                            siswa: { status: { not: "nonaktif" } },
                        },
                        include: {
                            siswa: { select: { nama: true } },
                        },
                    })

                    const sNames = absentList.filter((a) => a.status === "S").map((a) => a.siswa.nama)
                    const iNames = absentList.filter((a) => a.status === "I").map((a) => a.siswa.nama)
                    const aNames = absentList.filter((a) => a.status === "A").map((a) => a.siswa.nama)

                    const s = sNames.length
                    const i = iNames.length
                    const a = aNames.length
                    const tdkHadir = s + i + a
                    const baseTotal = allActiveStudents > 0 ? allActiveStudents : absentList.length
                    const jmlHadir = Math.max(0, baseTotal - tdkHadir)

                    const notes = []
                    if (s > 0) notes.push(`Sakit: ${sNames.join(", ")}`)
                    if (i > 0) notes.push(`Izin: ${iNames.join(", ")}`)
                    if (a > 0) notes.push(`Alpa: ${aNames.join(", ")}`)
                    const siswaAbsenStr = notes.join(" | ") || null

                    await prisma.jurnal.updateMany({
                        where: {
                            kelas: targetKelas,
                            tanggal: targetDateNormalized,
                        },
                        data: {
                            siswaAbsen: siswaAbsenStr,
                            jmlSakit: s,
                            jmlIzin: i,
                            jmlAlpha: a,
                            jmlHadir,
                            jmlTdkHadir: tdkHadir,
                        },
                    })
                }
            } catch (err) {
                console.error("Auto-sync jurnal error:", err)
            }
        }

        return { count: entries.length }
    },

    // Hitung rekap absensi per kelas (bulanan atau semesteran)
    async getRekapAbsensi(params: {
        kelas: number
        type: string // "month" | "semester"
        month: number
        year: number
        semester: number
        tahunAjaranParam?: string | null
    }) {
        const { kelas, type, month, year, semester, tahunAjaranParam } = params

        const defaultYear = getDefaultAcademicYear()
        // Resolve currentAcademicYear FIRST before querying kalenderConfig
        const schoolSettings = await prisma.schoolSettings.findFirst()
        const currentAcademicYear = tahunAjaranParam || schoolSettings?.tahunAjaran || defaultYear

        const kalenderConfig = await prisma.kalenderConfig.findUnique({
            where: { tahunAjaran: currentAcademicYear },
        })

        let startDate: Date, endDate: Date

        if (type === "month") {
            const range = getMonthRange(month, year)
            startDate = range.start
            endDate = range.end
        } else {
            if (kalenderConfig) {
                if (semester === 1) {
                    startDate = parseToUTCMidnight(kalenderConfig.semester1Mulai)
                    const s1End = parseToUTCMidnight(kalenderConfig.semester1Selesai)
                    endDate = new Date(s1End.getTime() + 24 * 60 * 60 * 1000 - 1)
                } else {
                    startDate = parseToUTCMidnight(kalenderConfig.semester2Mulai)
                    const s2End = parseToUTCMidnight(kalenderConfig.semester2Selesai)
                    endDate = new Date(s2End.getTime() + 24 * 60 * 60 * 1000 - 1)
                }
            } else {
                const range = getSemesterRange(semester, semester === 1 ? year : year - 1, currentAcademicYear)
                startDate = range.start
                endDate = range.end
            }
        }

        // Ambil data siswa: prioritaskan RiwayatKelas historis (exclude nonaktif), gabungkan siswa aktif untuk tahun berjalan
        const activeSchoolYear = schoolSettings?.tahunAjaran || defaultYear
        const isCurrentActiveYear = currentAcademicYear === activeSchoolYear

        const riwayat = await prisma.riwayatKelas.findMany({
            where: { kelas, tahunAjaran: currentAcademicYear, status: { not: "nonaktif" } },
            include: {
                siswa: { select: { id: true, nis: true, nama: true, namaOrtu: true, noHp: true, status: true } },
            },
            orderBy: { siswa: { nama: "asc" } },
        })

        let students: { id: string; nis: string; nama: string; namaOrtu: string | null; noHp: string | null }[] = []
        if (riwayat.length > 0) {
            const studentMap = new Map<string, { id: string; nis: string; nama: string; namaOrtu: string | null; noHp: string | null }>()
            for (const r of riwayat) {
                if (!isCurrentActiveYear || r.siswa.status !== "nonaktif") {
                    studentMap.set(r.siswa.id, {
                        id: r.siswa.id,
                        nis: r.siswa.nis,
                        nama: r.siswa.nama,
                        namaOrtu: r.siswa.namaOrtu,
                        noHp: r.siswa.noHp,
                    })
                }
            }
            if (isCurrentActiveYear) {
                const activeCurrent = await prisma.siswa.findMany({
                    where: { kelas, status: "aktif" },
                    select: { id: true, nis: true, nama: true, namaOrtu: true, noHp: true },
                })
                for (const s of activeCurrent) {
                    if (!studentMap.has(s.id)) {
                        studentMap.set(s.id, s)
                    }
                }
            }
            students = Array.from(studentMap.values()).sort((a, b) => a.nama.localeCompare(b.nama, "id"))
        } else {
            students = await prisma.siswa.findMany({
                where: { kelas, status: "aktif" },
                orderBy: { nama: "asc" },
                select: { id: true, nis: true, nama: true, namaOrtu: true, noHp: true },
            })
        }

        const studentIds = students.map((s) => s.id)

        // Scope strictly to the class's studentIds so transferred/nonaktif students never inflate recordedDates
        const absensi =
            studentIds.length > 0
                ? await prisma.absensi.findMany({
                      where: {
                          siswaId: { in: studentIds },
                          tanggal: {
                              gte: startDate,
                              lte: endDate,
                          },
                      },
                      select: {
                          siswaId: true,
                          tanggal: true,
                          status: true,
                      },
                  })
                : []

        // Hitung total hari efektif KBM dari DB kalender
        const dbHolidayEvents = await prisma.kalenderEvent.findMany({
            where: {
                tahunAjaran: currentAcademicYear,
                OR: [{ isLibur: true }, { tipe: "holiday" }],
            },
        })

        let totalSchoolDays = 0
        const holidaysInPeriod: string[] = []
        if (dbHolidayEvents.length > 0) {
            const holidaySet = new Set<string>()
            for (const ev of dbHolidayEvents) {
                const cur = parseToUTCMidnight(ev.tanggalMulai)
                const stop = ev.tanggalSelesai ? parseToUTCMidnight(ev.tanggalSelesai) : new Date(cur.getTime())
                let guard = 0
                while (cur <= stop && guard < 400) {
                    holidaySet.add(formatUTCDateString(cur))
                    cur.setUTCDate(cur.getUTCDate() + 1)
                    guard++
                }
            }
            const curDate = parseToUTCMidnight(startDate)
            const stopDate = parseToUTCMidnight(endDate)
            let guard = 0
            while (curDate <= stopDate && guard < 400) {
                const day = curDate.getUTCDay()
                const dateStr = formatUTCDateString(curDate)
                if (day !== 0 && day !== 6) {
                    if (holidaySet.has(dateStr)) {
                        holidaysInPeriod.push(dateStr)
                    } else {
                        totalSchoolDays++
                    }
                }
                curDate.setUTCDate(curDate.getUTCDate() + 1)
                guard++
            }
        } else {
            const schoolDays = getSchoolDays(startDate, endDate, currentAcademicYear)
            totalSchoolDays = schoolDays.length
            const schoolDaySet = new Set(schoolDays.map((d) => formatUTCDateString(d)))
            const curDate = parseToUTCMidnight(startDate)
            const stopDate = parseToUTCMidnight(endDate)
            let guard = 0
            while (curDate <= stopDate && guard < 400) {
                const day = curDate.getUTCDay()
                const dateStr = formatUTCDateString(curDate)
                if (day !== 0 && day !== 6 && !schoolDaySet.has(dateStr)) {
                    holidaysInPeriod.push(dateStr)
                }
                curDate.setUTCDate(curDate.getUTCDate() + 1)
                guard++
            }
        }

        const recordedDates = new Set(absensi.map((a) => formatUTCDateString(a.tanggal)))

        // Group absensi by siswaId in O(N) instead of O(Students * Records)
        const absensiByStudent = new Map<string, typeof absensi>()
        for (const a of absensi) {
            const list = absensiByStudent.get(a.siswaId)
            if (list) {
                list.push(a)
            } else {
                absensiByStudent.set(a.siswaId, [a])
            }
        }

        // Agregasi per siswa
        const recap = students.map((student) => {
            const studentAbsensi = absensiByStudent.get(student.id) || []
            const dailyLogs: Record<string, string> = {}
            const counts = { H: 0, S: 0, I: 0, A: 0 }

            for (const a of studentAbsensi) {
                dailyLogs[formatUTCDateString(a.tanggal)] = a.status
                if (a.status in counts) {
                    counts[a.status as keyof typeof counts]++
                }
            }

            const totalRecorded = counts.H + counts.S + counts.I + counts.A
            const baseDays = Math.max(Math.min(recordedDates.size, totalSchoolDays), totalRecorded)
            const percentage = baseDays > 0 ? Math.min(100, Math.round((counts.H / baseDays) * 100)) : 0

            return {
                id: student.id,
                nis: student.nis,
                nama: student.nama,
                namaOrtu: student.namaOrtu,
                noHp: student.noHp,
                hadir: counts.H,
                sakit: counts.S,
                izin: counts.I,
                alpha: counts.A,
                totalRecorded,
                totalSchoolDays,
                percentage,
                dailyLogs,
            }
        })

        return {
            recap,
            meta: {
                type,
                month,
                year,
                semester,
                kelas,
                tahunAjaran: currentAcademicYear,
                startDate: startDate.toISOString(),
                endDate: endDate.toISOString(),
                totalSchoolDays,
                holidaysInPeriod,
                recordedDaysCount: recordedDates.size,
                recordedDates: Array.from(recordedDates).sort(),
            },
        }
    },
}
