import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { getWIBDateParts, getWIBDateString } from "@/lib/dateUtils"
import { getDefaultAcademicYear } from "@/lib/academicYear"
import { hasActiveSession } from "@/lib/security"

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

        // Run all 4 independent DB aggregations in parallel
        const [studentsByClass, todayAttendance, journalsByClass, gradeAggByClass] = await Promise.all([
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
                    siswa: {
                        status: "aktif",
                        kelas: { in: [1, 2, 3, 4, 5, 6] },
                    },
                },
                select: {
                    siswaId: true,
                    status: true,
                    siswa: {
                        select: { kelas: true },
                    },
                },
            }),
            prisma.jurnal.groupBy({
                by: ["kelas"],
                _count: { id: true },
                where: {
                    tanggal: {
                        gte: startOfMonth,
                        lte: endOfMonth,
                    },
                    kelas: { in: [1, 2, 3, 4, 5, 6] },
                },
            }),
            // Filter strictly by active academic year & semester using SQL AVG (no full table scan in Node memory)
            prisma.nilai.groupBy({
                by: ["kelas"],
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
        ])

        // Process attendance by class
        const attendanceByClass: Record<number, { H: number; S: number; I: number; A: number; total: number }> = {}
        for (let kelas = 1; kelas <= 6; kelas++) {
            attendanceByClass[kelas] = { H: 0, S: 0, I: 0, A: 0, total: 0 }
        }

        const seenStudents = new Set<string>()
        for (const a of todayAttendance) {
            const kelas = a.siswa.kelas
            if (seenStudents.has(a.siswaId)) continue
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
        const gradeAvgMap = new Map(
            gradeAggByClass.map((g) => [g.kelas, g._avg.nilai !== null ? Math.round(g._avg.nilai) : 0])
        )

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

        return NextResponse.json({
            overview: {
                totalStudents,
                totalHadir,
                totalTidakHadir,
                totalJurnal,
                date: todayWIBString,
                tahunAjaran: activeTahunAjaran,
                semester: activeSemester,
            },
            classSummary,
        })
    } catch (error) {
        console.error("Error fetching principal overview:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}
