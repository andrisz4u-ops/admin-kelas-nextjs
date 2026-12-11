import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { getDefaultAcademicYear } from "@/lib/academicYear"
import { hasActiveSession } from "@/lib/security"

export const dynamic = "force-dynamic"

// GET analytics data for grades
export async function GET(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }

        const { searchParams } = new URL(request.url)
        const kelas = parseInt(searchParams.get("kelas") || String(session.user.kelas || 5), 10)
        const siswaId = searchParams.get("siswaId") || null
        const semester = parseInt(searchParams.get("semester") || "1", 10)
        const tahunAjaranParam = searchParams.get("tahunAjaran")

        if (Number.isNaN(kelas) || kelas < 1 || kelas > 6) {
            return NextResponse.json({ error: "Kelas harus berupa angka 1-6" }, { status: 400 })
        }
        if (semester !== 1 && semester !== 2) {
            return NextResponse.json({ error: "Semester harus 1 atau 2" }, { status: 400 })
        }
        if (session.user.role === "guru" && (!session.user.kelas || kelas !== session.user.kelas)) {
            return NextResponse.json({ error: "Akses ditolak: Anda hanya dapat melihat analitik nilai kelas Anda sendiri." }, { status: 403 })
        }

        const settings = await prisma.schoolSettings.findFirst()
        const activeSchoolYear = settings?.tahunAjaran || getDefaultAcademicYear()
        const tahunAjaran = tahunAjaranParam || activeSchoolYear
        const isCurrentActiveYear = tahunAjaran === activeSchoolYear
        const kkm = settings?.kkm ?? 70

        const riwayat = await prisma.riwayatKelas.findMany({
            where: { kelas, tahunAjaran, status: { not: "nonaktif" } },
            include: {
                siswa: { select: { id: true, nis: true, nama: true, status: true } },
            },
            orderBy: { siswa: { nama: "asc" } },
        })

        let students: { id: string; nis: string; nama: string }[] = []
        if (riwayat.length > 0) {
            const studentMap = new Map<string, { id: string; nis: string; nama: string }>()
            for (const r of riwayat) {
                if (!isCurrentActiveYear || r.siswa.status !== "nonaktif") {
                    studentMap.set(r.siswa.id, { id: r.siswa.id, nis: r.siswa.nis, nama: r.siswa.nama })
                }
            }
            if (isCurrentActiveYear) {
                const activeCurrent = await prisma.siswa.findMany({
                    where: { kelas, status: "aktif" },
                    select: { id: true, nis: true, nama: true },
                })
                for (const s of activeCurrent) {
                    if (!studentMap.has(s.id)) studentMap.set(s.id, s)
                }
            }
            students = Array.from(studentMap.values()).sort((a, b) => a.nama.localeCompare(b.nama, "id"))
        } else {
            students = await prisma.siswa.findMany({
                where: { kelas, status: "aktif" },
                orderBy: { nama: "asc" },
                select: { id: true, nis: true, nama: true },
            })
        }

        const studentIds = students.map((s) => s.id)
        const safeSemester = Number.isNaN(semester) ? 1 : semester

        // Avoid unnecessary siswa join & skip DB call when class has no students
        const grades =
            studentIds.length > 0
                ? await prisma.nilai.findMany({
                      where: {
                          kelas,
                          tahunAjaran,
                          semester: safeSemester,
                          siswaId: { in: studentIds },
                      },
                      select: {
                          siswaId: true,
                          mapel: true,
                          jenisNilai: true,
                          nilai: true,
                      },
                  })
                : []

        // Group grades in O(N) by subject and by student
        const gradesBySubject = new Map<string, number[]>()
        const gradesByStudent = new Map<string, typeof grades>()
        const distribution = {
            excellent: 0,
            good: 0,
            average: 0,
            belowAverage: 0,
            poor: 0,
        }

        for (const g of grades) {
            const sList = gradesBySubject.get(g.mapel)
            if (sList) sList.push(g.nilai)
            else gradesBySubject.set(g.mapel, [g.nilai])

            const stList = gradesByStudent.get(g.siswaId)
            if (stList) stList.push(g)
            else gradesByStudent.set(g.siswaId, [g])

            if (g.nilai < kkm) {
                if (g.nilai >= Math.max(0, kkm - 10)) distribution.belowAverage++
                else distribution.poor++
            } else if (g.nilai >= 90) {
                distribution.excellent++
            } else if (g.nilai >= 80) {
                distribution.good++
            } else {
                distribution.average++
            }
        }

        const subjects = Array.from(gradesBySubject.keys()).sort()
        const gradeTypes = ["UH1", "UH2", "UH3", "UTS", "UAS"]

        const subjectStats: Record<string, { avg: number; min: number; max: number; count: number }> = {}
        for (const mapel of subjects) {
            const subjectGrades = gradesBySubject.get(mapel) || []
            if (subjectGrades.length > 0) {
                subjectStats[mapel] = {
                    avg: Math.round(subjectGrades.reduce((a, b) => a + b, 0) / subjectGrades.length),
                    min: Math.min(...subjectGrades),
                    max: Math.max(...subjectGrades),
                    count: subjectGrades.length,
                }
            }
        }

        // Student rankings using the SAME equal-weighted subject average formula as /api/rekap/nilai
        // Uses standard competition ranking (1, 1, 3) for ties and unrounded means for class average
        const studentAverages: { id: string; nama: string; avg: number; exactAvg: number; gradeCount: number }[] = []
        for (const student of students) {
            const studentGrades = gradesByStudent.get(student.id) || []
            if (studentGrades.length > 0) {
                const byMapel = new Map<string, number[]>()
                for (const g of studentGrades) {
                    const arr = byMapel.get(g.mapel)
                    if (arr) arr.push(g.nilai)
                    else byMapel.set(g.mapel, [g.nilai])
                }
                const subjectMeans: number[] = []
                for (const vals of byMapel.values()) {
                    subjectMeans.push(vals.reduce((a, b) => a + b, 0) / vals.length)
                }
                const equalWeightedAvg = subjectMeans.reduce((a, b) => a + b, 0) / subjectMeans.length
                studentAverages.push({
                    id: student.id,
                    nama: student.nama,
                    avg: Math.round(equalWeightedAvg * 10) / 10,
                    exactAvg: equalWeightedAvg,
                    gradeCount: studentGrades.length,
                })
            }
        }
        studentAverages.sort((a, b) => b.avg - a.avg || a.nama.localeCompare(b.nama, "id"))

        const rankedStudents: Array<{ id: string; nama: string; avg: number; gradeCount: number; rank: number }> = []
        for (let idx = 0; idx < studentAverages.length; idx++) {
            const s = studentAverages[idx]
            const rank = idx > 0 && s.avg === studentAverages[idx - 1].avg ? rankedStudents[idx - 1].rank : idx + 1
            rankedStudents.push({
                id: s.id,
                nama: s.nama,
                avg: s.avg,
                gradeCount: s.gradeCount,
                rank,
            })
        }

        // Top 5 and non-overlapping Bottom 5 (students needing attention)
        const topStudents = rankedStudents.slice(0, 5)
        const topIds = new Set(topStudents.map((s) => s.id))
        const bottomStudents = rankedStudents
            .filter((s) => !topIds.has(s.id) || s.avg < kkm)
            .slice(-5)
            .reverse()

        // Specific student detail (return null if siswaId not found in class)
        let studentDetail = null
        if (siswaId) {
            const student = students.find((s) => s.id === siswaId)
            if (student) {
                const studentGrades = gradesByStudent.get(siswaId) || []
                const bySubject: Record<string, Record<string, number>> = {}
                for (const g of studentGrades) {
                    if (!bySubject[g.mapel]) bySubject[g.mapel] = {}
                    bySubject[g.mapel][g.jenisNilai] = g.nilai
                }

                const subjectAverages: { mapel: string; avg: number; grades: Record<string, number> }[] = []
                for (const [mapel, gradesByType] of Object.entries(bySubject)) {
                    const values = Object.values(gradesByType)
                    subjectAverages.push({
                        mapel,
                        avg: Math.round(values.reduce((a, b) => a + b, 0) / values.length),
                        grades: gradesByType,
                    })
                }
                subjectAverages.sort((a, b) => a.mapel.localeCompare(b.mapel))

                const rankedEntry = rankedStudents.find((s) => s.id === siswaId)
                studentDetail = {
                    ...student,
                    rank: rankedEntry ? rankedEntry.rank : 0,
                    totalStudents: rankedStudents.length,
                    overallAvg: rankedEntry ? rankedEntry.avg : 0,
                    subjectAverages,
                }
            }
        }

        const overallClassAvg =
            studentAverages.length > 0
                ? Math.round(studentAverages.reduce((sum, s) => sum + s.exactAvg, 0) / studentAverages.length)
                : 0

        return NextResponse.json({
            kelas,
            semester: safeSemester,
            tahunAjaran,
            kkm,
            totalStudents: students.length,
            totalGrades: grades.length,
            overallClassAvg,
            subjects,
            gradeTypes,
            subjectStats,
            topStudents,
            bottomStudents,
            distribution,
            studentDetail,
            students: students.map((s) => ({ id: s.id, nama: s.nama })),
        })
    } catch (error) {
        console.error("Error fetching grade analytics:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}
