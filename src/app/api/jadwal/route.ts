import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { Prisma } from "@prisma/client"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { checkAcademicWriteAccess, checkHomeroomWriteAccess, hasActiveSession, isPrismaErrorCode } from "@/lib/security"

export const dynamic = "force-dynamic"

export async function GET(request: NextRequest) {
    const session = await getServerSession(authOptions)
    if (!hasActiveSession(session)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

    const { searchParams } = new URL(request.url)
    const kelas = searchParams.get("kelas")
    const mapel = searchParams.get("mapel")
    const semester = searchParams.get("semester")

    if (!kelas && !mapel) return NextResponse.json({ error: "Kelas or mapel is required" }, { status: 400 })

    try {
        const whereClause: Prisma.JadwalPelajaranWhereInput = {}
        if (kelas && kelas !== "ALL") {
            const parsedKelas = parseInt(kelas, 10)
            if (Number.isNaN(parsedKelas) || parsedKelas < 1 || parsedKelas > 6) {
                return NextResponse.json({ error: "Kelas harus berupa angka 1-6" }, { status: 400 })
            }
            whereClause.kelas = parsedKelas
        }
        if (mapel) {
            whereClause.mapel = { contains: mapel, mode: "insensitive" }
        }
        if (semester) {
            const parsedSem = parseInt(semester, 10)
            if (parsedSem !== 1 && parsedSem !== 2) {
                return NextResponse.json({ error: "Semester harus 1 atau 2" }, { status: 400 })
            }
            whereClause.semester = parsedSem
        }

        const schedule = await prisma.jadwalPelajaran.findMany({
            where: whereClause,
            orderBy: [{ hari: 'asc' }, { jamKe: 'asc' }]
        })
        return NextResponse.json(schedule)
    } catch (error) {
        console.error("Error fetching schedule:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}

export async function POST(request: NextRequest) {
    const session = await getServerSession(authOptions)
    if (!hasActiveSession(session)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

    const userRole = session.user.role
    if (userRole === "kepsek" || userRole === "pengawas") {
        return NextResponse.json({ error: "Role Anda hanya memiliki izin baca (view-only)." }, { status: 403 })
    }

    try {
        const body = await request.json()

        // Batch Copy Schedule between Semesters (homeroom guru of that class or admin only)
        if (body.action === "copy_semester") {
            const { fromSemester, toSemester, kelas: copyKelas } = body
            const fromSemNum = parseInt(String(fromSemester), 10)
            const toSemNum = parseInt(String(toSemester), 10)
            if (!fromSemester || !toSemester || !copyKelas) {
                return NextResponse.json({ error: "fromSemester, toSemester, dan kelas diperlukan" }, { status: 400 })
            }
            if ((fromSemNum !== 1 && fromSemNum !== 2) || (toSemNum !== 1 && toSemNum !== 2)) {
                return NextResponse.json({ error: "Semester asal dan tujuan harus 1 atau 2" }, { status: 400 })
            }
            const copyKelasNum = Number(copyKelas)
            if (fromSemNum === toSemNum) {
                return NextResponse.json({ error: "Semester asal dan tujuan tidak boleh sama" }, { status: 400 })
            }
            const copyAccess = checkHomeroomWriteAccess(session.user, copyKelasNum)
            if (!copyAccess.allowed) {
                return NextResponse.json({ error: copyAccess.error }, { status: copyAccess.status })
            }
            const sourceSchedules = await prisma.jadwalPelajaran.findMany({
                where: { kelas: copyKelasNum, semester: fromSemNum }
            })
            if (sourceSchedules.length === 0) {
                return NextResponse.json({ error: `Tidak ada jadwal di Semester ${fromSemNum} untuk disalin.` }, { status: 400 })
            }

            await prisma.$transaction(
                sourceSchedules.map((item) => prisma.jadwalPelajaran.upsert({
                    where: {
                        kelas_hari_jamKe_semester: {
                            kelas: copyKelasNum,
                            hari: item.hari,
                            jamKe: item.jamKe,
                            semester: toSemNum
                        }
                    },
                    update: { waktu: item.waktu, mapel: item.mapel, guru: item.guru },
                    create: {
                        kelas: copyKelasNum,
                        hari: item.hari,
                        jamKe: item.jamKe,
                        waktu: item.waktu,
                        mapel: item.mapel,
                        guru: item.guru,
                        semester: toSemNum
                    }
                }))
            )
            return NextResponse.json({ success: true, message: `Berhasil menyalin ${sourceSchedules.length} slot jadwal ke Semester ${toSemNum}.` })
        }

        const { id, kelas, hari, jamKe, waktu, mapel, guru, semester } = body
        const targetKelas = Number(kelas)
        const targetJamKe = Number(jamKe)
        const targetSemester = semester !== undefined && semester !== null && semester !== "" ? Number(semester) : 1
        const VALID_DAYS = new Set(["Senin", "Selasa", "Rabu", "Kamis", "Jumat"])

        if (!hari || jamKe === undefined || jamKe === null || jamKe === "" || !waktu || !mapel) {
            return NextResponse.json({ error: "Field kelas, hari, jamKe, waktu, dan mapel wajib diisi" }, { status: 400 })
        }
        if (!VALID_DAYS.has(String(hari))) {
            return NextResponse.json({ error: "Hari harus Senin sampai Jumat" }, { status: 400 })
        }
        if (!Number.isInteger(targetJamKe) || targetJamKe < 0 || targetJamKe > 9) {
            return NextResponse.json({ error: "Jam ke harus bilangan bulat 0 sampai 9" }, { status: 400 })
        }
        if (targetSemester !== 1 && targetSemester !== 2) {
            return NextResponse.json({ error: "Semester harus 1 atau 2" }, { status: 400 })
        }

        const writeAccess = checkAcademicWriteAccess(session.user, targetKelas, mapel, { allowExclusiveForHomeroom: true })
        if (!writeAccess.allowed) {
            return NextResponse.json({ error: writeAccess.error }, { status: writeAccess.status })
        }

        if (id) {
            const existingSlot = await prisma.jadwalPelajaran.findUnique({ where: { id } })
            if (!existingSlot) {
                return NextResponse.json({ error: "Slot jadwal tidak ditemukan" }, { status: 404 })
            }
            const existingAccess = checkAcademicWriteAccess(session.user, existingSlot.kelas, existingSlot.mapel, { allowExclusiveForHomeroom: true })
            if (!existingAccess.allowed) {
                return NextResponse.json({ error: existingAccess.error }, { status: existingAccess.status })
            }

            // Update
            const updated = await prisma.jadwalPelajaran.update({
                where: { id },
                data: {
                    kelas: targetKelas,
                    hari,
                    jamKe: targetJamKe,
                    waktu,
                    mapel,
                    guru,
                    semester: targetSemester
                }
            })
            return NextResponse.json(updated)
        } else {
            // Check existing slot BEFORE upsert so guru_mapel cannot overwrite another teacher's subject slot
            const existingAtSlot = await prisma.jadwalPelajaran.findUnique({
                where: {
                    kelas_hari_jamKe_semester: {
                        kelas: targetKelas,
                        hari,
                        jamKe: targetJamKe,
                        semester: targetSemester
                    }
                }
            })
            if (existingAtSlot) {
                const existingAccess = checkAcademicWriteAccess(session.user, existingAtSlot.kelas, existingAtSlot.mapel, { allowExclusiveForHomeroom: true })
                if (!existingAccess.allowed) {
                    return NextResponse.json({ error: existingAccess.error }, { status: existingAccess.status })
                }
            }

            // Upsert on compound unique key [kelas, hari, jamKe, semester]
            const upserted = await prisma.jadwalPelajaran.upsert({
                where: {
                    kelas_hari_jamKe_semester: {
                        kelas: targetKelas,
                        hari,
                        jamKe: targetJamKe,
                        semester: targetSemester
                    }
                },
                update: { waktu, mapel, guru },
                create: {
                    kelas: targetKelas,
                    hari,
                    jamKe: targetJamKe,
                    waktu,
                    mapel,
                    guru,
                    semester: targetSemester
                }
            })
            return NextResponse.json(upserted)
        }
    } catch (error) {
        if (isPrismaErrorCode(error, "P2002")) {
            return NextResponse.json({ error: "Slot jadwal pada hari dan jam tersebut sudah terisi." }, { status: 409 })
        }
        console.error("Error saving schedule:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}

export async function DELETE(request: NextRequest) {
    const session = await getServerSession(authOptions)
    if (!hasActiveSession(session)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

    const userRole = session.user.role
    if (userRole === "kepsek" || userRole === "pengawas") {
        return NextResponse.json({ error: "Role Anda hanya memiliki izin baca (view-only)." }, { status: 403 })
    }

    const { searchParams } = new URL(request.url)
    const id = searchParams.get("id")

    if (!id) return NextResponse.json({ error: "ID is required" }, { status: 400 })

    try {
        const existingSlot = await prisma.jadwalPelajaran.findUnique({ where: { id } })
        if (!existingSlot) {
            return NextResponse.json({ error: "Slot jadwal tidak ditemukan" }, { status: 404 })
        }
        const deleteAccess = checkAcademicWriteAccess(session.user, existingSlot.kelas, existingSlot.mapel, { allowExclusiveForHomeroom: true })
        if (!deleteAccess.allowed) {
            return NextResponse.json({ error: deleteAccess.error }, { status: deleteAccess.status })
        }

        await prisma.jadwalPelajaran.delete({ where: { id } })
        return NextResponse.json({ success: true })
    } catch (error) {
        if (isPrismaErrorCode(error, "P2025")) {
            return NextResponse.json({ error: "Slot jadwal tidak ditemukan" }, { status: 404 })
        }
        console.error("Error deleting schedule:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}
