import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { getWIBDateParts, getWIBDateString, parseToUTCMidnight } from "@/lib/dateUtils"
import { getDefaultAcademicYear } from "@/lib/academicYear"
import { hasActiveSession } from "@/lib/security"
import { isHoliday as isStaticHoliday } from "@/lib/schoolCalendar"

export const dynamic = "force-dynamic"

// GET overview data for principal / admin / pengawas / guru_mapel dashboard
export async function GET() {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }

        const allowedRoles = ["admin", "kepsek", "pengawas", "guru_mapel"]
        if (!allowedRoles.includes(session.user.role)) {
            return NextResponse.json(
                { error: "Forbidden: Anda tidak memiliki akses ke ringkasan sekolah." },
                { status: 403 }
            )
        }

        // Pure UTC date bounds anchored to WIB (Asia/Jakarta) calendar date
        const { year: y, month: m, day: d } = getWIBDateParts()
        const todayWIBString = getWIBDateString()

        const startOfDay = new Date(Date.UTC(y, m, d, 0, 0, 0, 0))
        const endOfDay = new Date(Date.UTC(y, m, d, 23, 59, 59, 999))
        const startOfMonth = new Date(Date.UTC(y, m, 1, 0, 0, 0, 0))
        const endOfMonth = new Date(Date.UTC(y, m + 1, 0, 23, 59, 59, 999))

        const settings = await prisma.schoolSettings.findFirst()
        const activeTahunAjaran = settings?.tahunAjaran || getDefaultAcademicYear()
        const activeSemester = settings?.semesterAktif || 1
        const activeKkm = settings?.kkm ?? 70

        // Run all independent DB aggregations in parallel
        const [studentsByClass, todayAttendance, journalsByClass, gradeAggByClassSubject, holidayEvents] = await Promise.all([
            prisma.siswa.groupBy({
                by: ["kelas"],
                where: {
                    status: "aktif",
                    kelas: { in: [1, 2, 3, 4, 5, 6] },
                },
                _count: { id: true },
                orderBy: { kelas: "asc" },
            }),
            prisma.absensi.findMany({
                where: {
                    tanggal: {
                        gte: startOfDay,
                        lte: endOfDay,
                    },
                    kelas: { in: [1, 2, 3, 4, 5, 6] },
                    siswa: {
                        status: "aktif",
                    },
                },
                select: {
                    siswaId: true,
                    kelas: true,
                    status: true,
                },
            }),
            prisma.jurnal.groupBy({
                by: ["kelas"],
                _count: { id: true },
                where: {
                    tahunAjaran: activeTahunAjaran,
                    tanggal: {
                        gte: startOfMonth,
                        lte: endOfMonth,
                    },
                    kelas: { in: [1, 2, 3, 4, 5, 6] },
                    OR: [{ kategori: "KBM" }, { kategori: null }],
                },
            }),
            // Equal-weighted per-subject average inside each class (matches /api/rekap/nilai & /api/analytics/nilai)
            prisma.nilai.groupBy({
                by: ["kelas", "mapel"],
                where: {
                    tahunAjaran: activeTahunAjaran,
                    semester: activeSemester,
                    kelas: { in: [1, 2, 3, 4, 5, 6] },
                    siswa: {
                        status: "aktif",
                    },
                },
                _avg: { nilai: true },
            }),
            typeof prisma.kalenderEvent?.findMany === "function"
                ? prisma.kalenderEvent.findMany({
                      where: {
                          tahunAjaran: activeTahunAjaran,
                          OR: [{ isLibur: true }, { tipe: "holiday" }],
                      },
                      select: {
                          judul: true,
                          tanggalMulai: true,
                          tanggalSelesai: true,
                          isLibur: true,
                          tipe: true,
                      },
                  })
                : Promise.resolve([]),
        ])

        // Detect whether today (WIB) is a weekend or an active school/national holiday
        const dayOfWeek = startOfDay.getUTCDay()
        let isHoliday = false
        let holidayReason: string | null = null

        const matchedHolidayEvent = holidayEvents.find((ev) => {
            if (!ev.isLibur && ev.tipe !== "holiday") return false
            const start = parseToUTCMidnight(ev.tanggalMulai)
            const end = ev.tanggalSelesai ? parseToUTCMidnight(ev.tanggalSelesai) : start
            return startOfDay.getTime() >= start.getTime() && startOfDay.getTime() <= end.getTime()
        })

        if (matchedHolidayEvent) {
            isHoliday = true
            holidayReason = matchedHolidayEvent.judul || "Hari Libur Kalender Akademik"
        } else if (dayOfWeek === 0 || dayOfWeek === 6) {
            isHoliday = true
            holidayReason = dayOfWeek === 0 ? "Hari Minggu (Akhir Pekan)" : "Hari Sabtu (Akhir Pekan)"
        } else if (holidayEvents.length === 0 && isStaticHoliday(startOfDay, activeTahunAjaran)) {
            isHoliday = true
            holidayReason = "Hari Libur Nasional / Sekolah"
        }

        // Process attendance grouped by absensi.kelas (fallback to siswa.kelas for legacy payloads)
        const attendanceByClass: Record<number, { H: number; S: number; I: number; A: number; total: number }> = {}
        for (let kelas = 1; kelas <= 6; kelas++) {
            attendanceByClass[kelas] = { H: 0, S: 0, I: 0, A: 0, total: 0 }
        }

        const seenStudents = new Set<string>()
        for (const a of todayAttendance) {
            const kelas = a.kelas ?? (a as { siswa?: { kelas?: number } }).siswa?.kelas
            if (!kelas || seenStudents.has(a.siswaId)) continue
            seenStudents.add(a.siswaId)

            if (attendanceByClass[kelas]) {
                const status = a.status as "H" | "S" | "I" | "A"
                if (status === "H" || status === "S" || status === "I" || status === "A") {
                    attendanceByClass[kelas][status]++
                    attendanceByClass[kelas].total++
                }
            }
        }

        const studentCountMap = new Map(studentsByClass.map((s) => [s.kelas, s._count.id]))
        const journalCountMap = new Map(journalsByClass.map((j) => [j.kelas, j._count.id]))

        // Equal-weighted mean across subjects per class
        const subjectAvgsByKelas = new Map<number, number[]>()
        for (const g of gradeAggByClassSubject) {
            if (g._avg.nilai !== null && g._avg.nilai !== undefined) {
                const list = subjectAvgsByKelas.get(g.kelas)
                if (list) list.push(g._avg.nilai)
                else subjectAvgsByKelas.set(g.kelas, [g._avg.nilai])
            }
        }
        const gradeAvgMap = new Map<number, number>()
        for (const [kls, avgs] of subjectAvgsByKelas.entries()) {
            if (avgs.length > 0) {
                gradeAvgMap.set(kls, Math.round(avgs.reduce((sum, v) => sum + v, 0) / avgs.length))
            }
        }

        const classSummary = []
        for (let kelas = 1; kelas <= 6; kelas++) {
            classSummary.push({
                kelas,
                totalSiswa: studentCountMap.get(kelas) || 0,
                hadir: attendanceByClass[kelas]?.H || 0,
                sakit: attendanceByClass[kelas]?.S || 0,
                izin: attendanceByClass[kelas]?.I || 0,
                alpha: attendanceByClass[kelas]?.A || 0,
                jurnalBulanIni: journalCountMap.get(kelas) || 0,
                rataRataNilai: gradeAvgMap.get(kelas) || 0,
            })
        }

        const totalStudents = studentsByClass.reduce((sum, s) => sum + s._count.id, 0)
        const totalHadir = Object.values(attendanceByClass).reduce((sum, a) => sum + a.H, 0)
        const totalTidakHadir = Object.values(attendanceByClass).reduce((sum, a) => sum + a.S + a.I + a.A, 0)
        const totalJurnal = journalsByClass.reduce((sum, j) => sum + j._count.id, 0)

        // Suppress false-positive "Belum Isi Presensi Hari Ini" warnings on weekends & holidays
        const unmarkedClasses = isHoliday
            ? []
            : classSummary
                  .filter((c) => c.totalSiswa > 0 && c.hadir + c.sakit + c.izin + c.alpha === 0)
                  .map((c) => c.kelas)
        const belowKkmClasses = classSummary
            .filter((c) => c.rataRataNilai > 0 && c.rataRataNilai < activeKkm)
            .map((c) => c.kelas)

        return NextResponse.json({
            overview: {
                totalStudents,
                totalHadir,
                totalTidakHadir,
                totalJurnal,
                date: todayWIBString,
                tahunAjaran: activeTahunAjaran,
                semester: activeSemester,
                isHoliday,
                holidayReason,
            },
            isHoliday,
            holidayReason,
            warnings: {
                unmarkedClasses,
                belowKkmClasses,
            },
            classSummary,
        })
    } catch (error) {
        console.error("Error fetching principal overview:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}
