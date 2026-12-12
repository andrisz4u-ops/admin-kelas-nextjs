import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { Prisma } from "@prisma/client"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { parseToUTCMidnight } from "@/lib/dateUtils"
import { getDefaultAcademicYear } from "@/lib/academicYear"
import { checkAcademicWriteAccess, hasActiveSession } from "@/lib/security"
import { logActivity, extractRequestIp } from "@/lib/activityLog"

export const dynamic = 'force-dynamic'

function toNonNegInt(val: unknown, fallback: number): number {
    if (val === undefined || val === null || val === "") return fallback
    const n = Number(val)
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback
}

function toNullableNonNegInt(val: unknown): number | null {
    if (val === undefined || val === null || val === "") return null
    const n = Number(val)
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null
}

// Helper: determine tahunAjaran & semester from a date
function determineTahunAjaranSemester(date: Date): { tahunAjaran: string; semester: number } {
    const month = date.getUTCMonth() // 0-indexed
    const year = date.getUTCFullYear()
    if (month >= 6) { // Juli-Desember = Semester 1
        return { tahunAjaran: `${year}/${year + 1}`, semester: 1 }
    } else { // Januari-Juni = Semester 2
        return { tahunAjaran: `${year - 1}/${year}`, semester: 2 }
    }
}

// GET jurnal for a class
export async function GET(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }

        const { searchParams } = new URL(request.url)
        const kelasParam = searchParams.get("kelas")
        const mapelParam = searchParams.get("mapel")
        const tahunAjaranParam = searchParams.get("tahunAjaran")
        const semesterParam = searchParams.get("semester")

        const whereClause: Prisma.JurnalWhereInput = {}
        if (session.user.role === "guru") {
            if (!session.user.kelas) {
                return NextResponse.json({ error: "Akses ditolak: Akun guru Anda belum memiliki penugasan kelas." }, { status: 403 })
            }
            // Homeroom guru is scoped to their own class
            if (kelasParam && kelasParam !== "ALL") {
                const parsedK = parseInt(kelasParam, 10)
                if (Number.isNaN(parsedK) || parsedK !== session.user.kelas) {
                    return NextResponse.json({ error: "Akses ditolak: Anda hanya dapat melihat jurnal kelas Anda sendiri." }, { status: 403 })
                }
            }
            whereClause.kelas = session.user.kelas
        } else if (kelasParam && kelasParam !== "ALL") {
            const parsedK = parseInt(kelasParam, 10)
            if (Number.isNaN(parsedK) || parsedK < 1 || parsedK > 6) {
                return NextResponse.json({ error: "Kelas harus berupa angka 1-6" }, { status: 400 })
            }
            whereClause.kelas = parsedK
        } else if (!kelasParam && session?.user?.kelas) {
            whereClause.kelas = session.user.kelas
        }

        if (mapelParam) {
            whereClause.mapel = { contains: mapelParam, mode: "insensitive" }
        }

        // Filter by tahunAjaran if provided, otherwise default to active school settings (unless tahunAjaran=ALL)
        if (tahunAjaranParam && tahunAjaranParam !== "ALL") {
            whereClause.tahunAjaran = tahunAjaranParam
        } else if (!tahunAjaranParam) {
            const activeSettings = await prisma.schoolSettings.findFirst({ select: { tahunAjaran: true } })
            if (activeSettings?.tahunAjaran) {
                whereClause.tahunAjaran = activeSettings.tahunAjaran
            }
        }
        if (semesterParam && semesterParam !== "ALL") {
            const parsedSem = parseInt(semesterParam, 10)
            if (parsedSem === 1 || parsedSem === 2) {
                whereClause.semester = parsedSem
            }
        }

        const jurnal = await prisma.jurnal.findMany({
            where: whereClause,
            orderBy: { tanggal: "desc" },
        })

        return NextResponse.json(jurnal)
    } catch (error) {
        console.error("Error fetching jurnal:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}

// POST create jurnal
export async function POST(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }

        const userRole = session.user.role

        // Kepsek & Pengawas bersifat Read-Only untuk jurnal
        if (userRole === "kepsek" || userRole === "pengawas") {
            return NextResponse.json({ error: "Role Anda hanya memiliki izin baca (view-only)." }, { status: 403 })
        }

        // Resolve default tahunAjaran from school settings
        const settings = await prisma.schoolSettings.findFirst()
        const defaultTahunAjaran = settings?.tahunAjaran || getDefaultAcademicYear()
        const defaultSemester = settings?.semesterAktif || 1

        const body = await request.json()

        const canEditParaf = userRole === "admin" || userRole === "kepsek" || userRole === "pengawas"

        // Batch creation support
        if (Array.isArray(body)) {
            if (body.length === 0) {
                return NextResponse.json({ error: "Data jurnal tidak boleh kosong" }, { status: 400 })
            }
            if (body.length > 100) {
                return NextResponse.json({ error: "Maksimal 100 entri jurnal per batch" }, { status: 400 })
            }

            // Authorize and validate every entry before executing transaction
            for (const item of body) {
                const itemKelas = parseInt(String(item.kelas), 10)
                if (!item.tanggal || !item.jamKe || !item.mapel) {
                    return NextResponse.json({ error: "Field tanggal, jamKe, dan mapel wajib diisi" }, { status: 400 })
                }
                const parsedItemTanggal = parseToUTCMidnight(item.tanggal)
                if (Number.isNaN(parsedItemTanggal.getTime())) {
                    return NextResponse.json({ error: "Format tanggal jurnal tidak valid" }, { status: 400 })
                }
                const access = checkAcademicWriteAccess(session.user, itemKelas, item.mapel)
                if (!access.allowed) {
                    return NextResponse.json({ error: access.error }, { status: access.status })
                }
            }

            const createdList = await prisma.$transaction(
                body.map(item => {
                    const tanggal = parseToUTCMidnight(item.tanggal)
                    const autoDetected = determineTahunAjaranSemester(tanggal)
                    const tahunAjaran = item.tahunAjaran || autoDetected.tahunAjaran || defaultTahunAjaran
                    const rawSem = item.semester !== undefined && item.semester !== null && item.semester !== ""
                        ? parseInt(String(item.semester), 10)
                        : NaN
                    const semester = rawSem === 1 || rawSem === 2 ? rawSem : (autoDetected.semester || defaultSemester)

                    return prisma.jurnal.create({
                        data: {
                            tanggal,
                            jamKe: String(item.jamKe),
                            mapel: String(item.mapel),
                            materi: item.materi || "Pembelajaran sesuai modul / silabus",
                            metode: item.metode || "-",
                            catatan: item.catatan || null,
                            siswaAbsen: item.siswaAbsen || null,
                            kategori: item.kategori || "KBM",
                            jmlSakit: toNonNegInt(item.jmlSakit, 0),
                            jmlIzin: toNonNegInt(item.jmlIzin, 0),
                            jmlAlpha: toNonNegInt(item.jmlAlpha, 0),
                            jmlHadir: toNullableNonNegInt(item.jmlHadir),
                            jmlTdkHadir: toNonNegInt(item.jmlTdkHadir, 0),
                            paraf: canEditParaf ? (item.paraf || null) : "",
                            kelas: parseInt(String(item.kelas), 10),
                            tahunAjaran,
                            semester,
                        }
                    })
                })
            )

            await logActivity({
                userId: session.user.id,
                action: "CREATE",
                details: `Membuat ${createdList.length} entri jurnal mengajar (batch)`,
                metadata: { count: createdList.length },
                ipAddress: extractRequestIp(request.headers),
            })

            return NextResponse.json(createdList, { status: 201 })
        }

        const {
            tanggal,
            jamKe,
            mapel,
            materi,
            metode,
            catatan,
            siswaAbsen,
            kelas,
            kategori,
            jmlSakit,
            jmlIzin,
            jmlAlpha,
            jmlHadir,
            jmlTdkHadir,
            paraf,
            tahunAjaran: bodyTahunAjaran,
            semester: bodySemester,
        } = body

        const targetKelas = parseInt(String(kelas), 10)
        if (!tanggal || !jamKe || !mapel || !materi) {
            return NextResponse.json({ error: "Field tanggal, jamKe, mapel, dan materi wajib diisi" }, { status: 400 })
        }

        const access = checkAcademicWriteAccess(session.user, targetKelas, mapel)
        if (!access.allowed) {
            return NextResponse.json({ error: access.error }, { status: access.status })
        }

        const parsedTanggal = parseToUTCMidnight(tanggal)
        if (Number.isNaN(parsedTanggal.getTime())) {
            return NextResponse.json({ error: "Format tanggal jurnal tidak valid" }, { status: 400 })
        }
        const autoDetected = determineTahunAjaranSemester(parsedTanggal)
        const finalTahunAjaran = bodyTahunAjaran || autoDetected.tahunAjaran || defaultTahunAjaran
        const rawBodySem = bodySemester !== undefined && bodySemester !== null && bodySemester !== ""
            ? parseInt(String(bodySemester), 10)
            : NaN
        const finalSemester = rawBodySem === 1 || rawBodySem === 2 ? rawBodySem : (autoDetected.semester || defaultSemester)

        const jurnal = await prisma.jurnal.create({
            data: {
                tanggal: parsedTanggal,
                jamKe: String(jamKe),
                mapel: String(mapel),
                materi: String(materi),
                metode: metode || "-",
                catatan,
                siswaAbsen,
                kategori: kategori || "KBM",
                jmlSakit: toNonNegInt(jmlSakit, 0),
                jmlIzin: toNonNegInt(jmlIzin, 0),
                jmlAlpha: toNonNegInt(jmlAlpha, 0),
                jmlHadir: toNullableNonNegInt(jmlHadir),
                jmlTdkHadir: toNonNegInt(jmlTdkHadir, 0),
                paraf: canEditParaf ? (paraf || null) : "",
                kelas: targetKelas,
                tahunAjaran: finalTahunAjaran,
                semester: finalSemester,
            },
        })

        await logActivity({
            userId: session.user.id,
            action: "CREATE",
            details: `Membuat jurnal mengajar kelas ${targetKelas} (${String(mapel)})`,
            metadata: { jurnalId: jurnal.id, kelas: targetKelas, mapel: String(mapel) },
            ipAddress: extractRequestIp(request.headers),
        })

        return NextResponse.json(jurnal, { status: 201 })
    } catch (error) {
        console.error("Error creating jurnal:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}
