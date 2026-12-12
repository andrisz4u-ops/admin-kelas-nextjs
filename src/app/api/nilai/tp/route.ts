import { NextRequest, NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { canTeachMapel, checkAcademicWriteAccess, hasActiveSession } from "@/lib/security"
import { logActivity, extractRequestIp } from "@/lib/activityLog"

export const dynamic = "force-dynamic"

// GET Tujuan Pembelajaran (TP) Kurikulum Merdeka by kelas, optional mapel & semester
export async function GET(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }

        const { searchParams } = new URL(request.url)
        const kelasParam = searchParams.get("kelas") ?? (session.user.kelas ? String(session.user.kelas) : "")
        const mapelParam = searchParams.get("mapel")?.trim() || ""
        const semesterParam = searchParams.get("semester")

        const kelas = parseInt(kelasParam, 10)
        if (Number.isNaN(kelas) || kelas < 1 || kelas > 6) {
            return NextResponse.json({ error: "Kelas harus berupa angka 1-6." }, { status: 400 })
        }

        if (session.user.role === "guru" && (!session.user.kelas || kelas !== session.user.kelas)) {
            return NextResponse.json(
                { error: "Akses ditolak: Anda hanya dapat melihat Tujuan Pembelajaran kelas Anda sendiri." },
                { status: 403 }
            )
        }

        if (session.user.role === "guru_mapel" && mapelParam && !canTeachMapel(session.user.mapelDiampu, mapelParam)) {
            return NextResponse.json(
                { error: `Akses ditolak: Anda tidak berhak melihat Tujuan Pembelajaran mata pelajaran '${mapelParam}'.` },
                { status: 403 }
            )
        }

        let semester: number | undefined
        if (semesterParam !== null && semesterParam !== "") {
            const parsedSemester = parseInt(semesterParam, 10)
            if (parsedSemester !== 1 && parsedSemester !== 2) {
                return NextResponse.json({ error: "Semester harus 1 atau 2." }, { status: 400 })
            }
            semester = parsedSemester
        }

        const rawList = await prisma.tujuanPembelajaran.findMany({
            where: {
                kelas,
                ...(mapelParam ? { mapel: mapelParam } : {}),
                ...(semester !== undefined ? { semester } : {}),
            },
            orderBy: { kode: "asc" },
        })

        const list =
            session.user.role === "guru_mapel" && !mapelParam
                ? rawList.filter((tp) => canTeachMapel(session.user.mapelDiampu, tp.mapel))
                : rawList

        return NextResponse.json(list)
    } catch (error) {
        console.error("Error fetching TujuanPembelajaran:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}

// POST create or update a Tujuan Pembelajaran (TP) by unique (kelas, mapel, semester, kode)
export async function POST(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }

        const body = await request.json()
        const kelas = parseInt(String(body?.kelas), 10)
        const semester =
            body?.semester !== undefined && body?.semester !== null && body?.semester !== ""
                ? parseInt(String(body.semester), 10)
                : 1
        const mapel = typeof body?.mapel === "string" ? body.mapel.trim() : ""
        const kode = typeof body?.kode === "string" ? body.kode.trim() : ""
        const deskripsi = typeof body?.deskripsi === "string" ? body.deskripsi.trim() : ""

        if (Number.isNaN(kelas) || kelas < 1 || kelas > 6) {
            return NextResponse.json({ error: "Kelas harus berupa angka 1-6." }, { status: 400 })
        }
        if (semester !== 1 && semester !== 2) {
            return NextResponse.json({ error: "Semester harus 1 atau 2." }, { status: 400 })
        }
        if (!mapel || mapel.length > 100) {
            return NextResponse.json({ error: "Mata pelajaran wajib diisi (maks 100 karakter)." }, { status: 400 })
        }
        if (!kode || kode.length > 20) {
            return NextResponse.json({ error: "Kode TP wajib diisi (maks 20 karakter, contoh: TP-1)." }, { status: 400 })
        }
        if (deskripsi.length < 5 || deskripsi.length > 500) {
            return NextResponse.json(
                { error: "Deskripsi Tujuan Pembelajaran harus antara 5 sampai 500 karakter." },
                { status: 400 }
            )
        }

        const access = checkAcademicWriteAccess(session.user, kelas, mapel)
        if (!access.allowed) {
            return NextResponse.json({ error: access.error }, { status: access.status })
        }

        const saved = await prisma.tujuanPembelajaran.upsert({
            where: {
                kelas_mapel_semester_kode: {
                    kelas,
                    mapel,
                    semester,
                    kode,
                },
            },
            update: { deskripsi },
            create: {
                kelas,
                mapel,
                semester,
                kode,
                deskripsi,
            },
        })

        await logActivity({
            userId: session.user.id,
            action: "UPDATE",
            details: `Menyimpan Tujuan Pembelajaran ${kode} (${mapel} Kelas ${kelas} Sem ${semester})`,
            metadata: { id: saved.id, kelas, mapel, semester, kode },
            ipAddress: extractRequestIp(request.headers),
        })

        return NextResponse.json(saved)
    } catch (error) {
        console.error("Error saving TujuanPembelajaran:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}

// DELETE a Tujuan Pembelajaran by ?id=
export async function DELETE(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }

        const { searchParams } = new URL(request.url)
        let id = searchParams.get("id")?.trim() || ""
        if (!id) {
            try {
                const body = await request.json()
                if (typeof body?.id === "string") {
                    id = body.id.trim()
                }
            } catch {
                // No JSON body provided
            }
        }

        if (!id) {
            return NextResponse.json({ error: "ID Tujuan Pembelajaran wajib disertakan." }, { status: 400 })
        }

        const existing = await prisma.tujuanPembelajaran.findUnique({
            where: { id },
        })
        if (!existing) {
            return NextResponse.json({ error: "Tujuan Pembelajaran tidak ditemukan." }, { status: 404 })
        }

        const access = checkAcademicWriteAccess(session.user, existing.kelas, existing.mapel)
        if (!access.allowed) {
            return NextResponse.json({ error: access.error }, { status: access.status })
        }

        await prisma.tujuanPembelajaran.delete({
            where: { id: existing.id },
        })

        await logActivity({
            userId: session.user.id,
            action: "DELETE",
            details: `Menghapus Tujuan Pembelajaran ${existing.kode} (${existing.mapel} Kelas ${existing.kelas} Sem ${existing.semester})`,
            metadata: { id: existing.id, kelas: existing.kelas, mapel: existing.mapel, semester: existing.semester, kode: existing.kode },
            ipAddress: extractRequestIp(request.headers),
        })

        return NextResponse.json({ success: true, id: existing.id })
    } catch (error) {
        console.error("Error deleting TujuanPembelajaran:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}
