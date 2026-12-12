import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { Prisma } from "@prisma/client"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import {
    canTeachMapel,
    checkAcademicWriteAccess,
    checkHomeroomWriteAccess,
    hasActiveSession,
    isExclusiveSubjectName,
    isPrismaErrorCode,
} from "@/lib/security"
import { isExclusiveMapel } from "@/lib/mapelConfig"
import { extractRequestIp, logActivity } from "@/lib/activityLog"

export const dynamic = "force-dynamic"

const ACADEMIC_YEAR_REGEX = /^\d{4}\/\d{4}$/
const DEFAULT_TAHUN_AJARAN = "2026/2027"
const VALID_DAYS = new Set(["Senin", "Selasa", "Rabu", "Kamis", "Jumat"])

async function resolveTahunAjaran(
    raw?: string | null
): Promise<{ ok: true; value: string } | { ok: false; error: string }> {
    if (raw !== undefined && raw !== null && String(raw).trim() !== "") {
        const trimmed = String(raw).trim()
        if (!ACADEMIC_YEAR_REGEX.test(trimmed)) {
            return {
                ok: false,
                error: "Format tahunAjaran tidak valid. Gunakan format YYYY/YYYY (contoh: 2026/2027).",
            }
        }
        return { ok: true, value: trimmed }
    }

    try {
        const settings = await prisma.schoolSettings?.findFirst?.()
        if (settings?.tahunAjaran && ACADEMIC_YEAR_REGEX.test(settings.tahunAjaran.trim())) {
            return { ok: true, value: settings.tahunAjaran.trim() }
        }
    } catch {
        // Fallback to safe default if settings lookup fails in partial mocks
    }
    return { ok: true, value: DEFAULT_TAHUN_AJARAN }
}

const PAI_REGEX = /\bpai\b|pendidikan agama islam/i
const AKPK_REGEX = /\bakpk\b/i

interface ScheduleConflictPayload {
    type: "guru" | "mapel"
    kelas: number
    hari: string
    jamKe: number
    mapel: string
    guru: string | null
}

class ScheduleConflictError extends Error {
    conflict: ScheduleConflictPayload
    constructor(message: string, conflict: ScheduleConflictPayload) {
        super(message)
        this.conflict = conflict
    }
}

function getExclusiveGroup(mapel: string): string | null {
    const trimmed = mapel.trim()
    if (!trimmed) return null
    if (PAI_REGEX.test(trimmed)) {
        return "PAI"
    }
    if (AKPK_REGEX.test(trimmed)) {
        return "AKPK"
    }
    if (isExclusiveMapel(trimmed) || isExclusiveSubjectName(trimmed)) {
        return trimmed.toLowerCase().toUpperCase()
    }
    return null
}

function findSlotConflict(
    candidate: { hari: string; jamKe: number; mapel: string; guru: string | null },
    otherClassSlots: Array<{ kelas: number; mapel: string; guru: string | null }>
): { message: string; conflict: ScheduleConflictPayload } | null {
    const targetGuru = candidate.guru?.trim() || null
    const targetGuruLower = targetGuru?.toLowerCase() ?? null
    const exclusiveGroup = getExclusiveGroup(candidate.mapel)

    if (!targetGuruLower && !exclusiveGroup) return null

    for (const other of otherClassSlots) {
        const otherGuruLower = other.guru?.trim().toLowerCase() || null
        if (targetGuruLower && otherGuruLower && targetGuruLower === otherGuruLower) {
            return {
                message: `Bentrok jadwal! Guru ${targetGuru} sudah terjadwal di Kelas ${other.kelas} pada ${candidate.hari} Jam ke-${candidate.jamKe} (${other.mapel}).`,
                conflict: {
                    type: "guru",
                    kelas: other.kelas,
                    hari: candidate.hari,
                    jamKe: candidate.jamKe,
                    mapel: other.mapel,
                    guru: other.guru,
                },
            }
        }
        if (exclusiveGroup) {
            const otherExclusiveGroup = getExclusiveGroup(other.mapel)
            if (otherExclusiveGroup && otherExclusiveGroup === exclusiveGroup) {
                return {
                    message: `Bentrok jadwal! Guru/Mapel ${candidate.mapel} sudah terjadwal di Kelas ${other.kelas} pada ${candidate.hari} Jam ke-${candidate.jamKe}.`,
                    conflict: {
                        type: "mapel",
                        kelas: other.kelas,
                        hari: candidate.hari,
                        jamKe: candidate.jamKe,
                        mapel: other.mapel,
                        guru: other.guru,
                    },
                }
            }
        }
    }
    return null
}

export async function GET(request: NextRequest) {
    const session = await getServerSession(authOptions)
    if (!hasActiveSession(session)) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const { searchParams } = new URL(request.url)
    const kelas = searchParams.get("kelas")
    const mapel = searchParams.get("mapel")
    const guru = searchParams.get("guru")
    const semester = searchParams.get("semester")
    const scope = searchParams.get("scope")
    const mode = searchParams.get("mode")
    const tahunAjaranParam = searchParams.get("tahunAjaran")

    const taResult = await resolveTahunAjaran(tahunAjaranParam)
    if (!taResult.ok) {
        return NextResponse.json({ error: taResult.error }, { status: 400 })
    }
    const tahunAjaran = taResult.value

    let parsedSemester: number | undefined
    if (semester !== null && semester !== "") {
        const num = parseInt(semester, 10)
        if (num !== 1 && num !== 2) {
            return NextResponse.json({ error: "Semester harus 1 atau 2" }, { status: 400 })
        }
        parsedSemester = num
    }

    const isAllKelasRequest = kelas !== null && kelas.trim().toUpperCase() === "ALL"
    const isCrossClassMode = scope === "all" || mode === "my-schedule" || isAllKelasRequest

    if (!isCrossClassMode && !kelas && !mapel && !guru) {
        return NextResponse.json({ error: "Kelas or mapel is required" }, { status: 400 })
    }

    try {
        const whereClause: Prisma.JadwalPelajaranWhereInput = {
            tahunAjaran,
        }
        if (parsedSemester !== undefined) {
            whereClause.semester = parsedSemester
        }

        if (isCrossClassMode) {
            const role = session.user.role
            if (role === "guru_mapel") {
                const allSlots = await prisma.jadwalPelajaran.findMany({
                    where: whereClause,
                    orderBy: [{ hari: "asc" }, { jamKe: "asc" }, { kelas: "asc" }],
                })
                const userNameLower = (session.user.name || "").trim().toLowerCase()
                const mapelFilterLower = mapel?.trim().toLowerCase() || ""
                const guruFilterLower = guru?.trim().toLowerCase() || ""
                const filtered = allSlots.filter((slot) => {
                    const matchesMapel = canTeachMapel(session.user.mapelDiampu, slot.mapel)
                    const matchesGuru =
                        Boolean(userNameLower) &&
                        Boolean(slot.guru) &&
                        slot.guru!.trim().toLowerCase() === userNameLower
                    if (!matchesMapel && !matchesGuru) return false
                    if (mapelFilterLower && !slot.mapel.toLowerCase().includes(mapelFilterLower)) return false
                    if (guruFilterLower && !(slot.guru || "").toLowerCase().includes(guruFilterLower)) return false
                    return true
                })
                return NextResponse.json(filtered)
            }

            if (role === "admin" || role === "kepsek" || role === "pengawas") {
                if (mapel && mapel.trim()) {
                    whereClause.mapel = { contains: mapel.trim(), mode: "insensitive" }
                }
                if (guru && guru.trim()) {
                    whereClause.guru = { contains: guru.trim(), mode: "insensitive" }
                }
                const allSlots = await prisma.jadwalPelajaran.findMany({
                    where: whereClause,
                    orderBy: [{ hari: "asc" }, { jamKe: "asc" }, { kelas: "asc" }],
                })
                return NextResponse.json(allSlots)
            }

            // Homeroom guru requesting my-schedule/all/kelas=ALL: scope to assigned class or teacher name
            if (session.user.kelas) {
                whereClause.kelas = session.user.kelas
            } else if (session.user.name) {
                whereClause.guru = { equals: session.user.name.trim(), mode: "insensitive" }
            }
            if (mapel && mapel.trim()) {
                whereClause.mapel = { contains: mapel.trim(), mode: "insensitive" }
            }
            if (guru && guru.trim() && !whereClause.guru) {
                whereClause.guru = { contains: guru.trim(), mode: "insensitive" }
            }
            const ownSlots = await prisma.jadwalPelajaran.findMany({
                where: whereClause,
                orderBy: [{ hari: "asc" }, { jamKe: "asc" }, { kelas: "asc" }],
            })
            return NextResponse.json(ownSlots)
        }

        if (kelas && kelas !== "ALL") {
            const parsedKelas = parseInt(kelas, 10)
            if (Number.isNaN(parsedKelas) || parsedKelas < 1 || parsedKelas > 6) {
                return NextResponse.json({ error: "Kelas harus berupa angka 1-6" }, { status: 400 })
            }
            whereClause.kelas = parsedKelas
        }
        if (mapel && mapel.trim()) {
            whereClause.mapel = { contains: mapel.trim(), mode: "insensitive" }
        }
        if (guru && guru.trim()) {
            whereClause.guru = { contains: guru.trim(), mode: "insensitive" }
        }

        const schedule = await prisma.jadwalPelajaran.findMany({
            where: whereClause,
            orderBy: [{ hari: "asc" }, { jamKe: "asc" }],
        })
        return NextResponse.json(schedule)
    } catch (error) {
        console.error("Error fetching schedule:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}

export async function POST(request: NextRequest) {
    const session = await getServerSession(authOptions)
    if (!hasActiveSession(session)) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const userRole = session.user.role
    if (userRole === "kepsek" || userRole === "pengawas") {
        return NextResponse.json(
            { error: "Role Anda hanya memiliki izin baca (view-only)." },
            { status: 403 }
        )
    }

    const ipAddress = extractRequestIp(request.headers)

    try {
        const body = await request.json()

        // Batch Copy Schedule across Semesters and/or Academic Years
        if (body.action === "copy_semester" || body.action === "copy") {
            const {
                fromSemester,
                toSemester,
                kelas: copyKelas,
                fromTahunAjaran,
                toTahunAjaran,
                tahunAjaran: copyTahunAjaran,
                force: copyForce,
            } = body
            const fromSemNum = parseInt(String(fromSemester), 10)
            const toSemNum = parseInt(String(toSemester), 10)
            if (!fromSemester || !toSemester || !copyKelas) {
                return NextResponse.json(
                    { error: "fromSemester, toSemester, dan kelas diperlukan" },
                    { status: 400 }
                )
            }
            if ((fromSemNum !== 1 && fromSemNum !== 2) || (toSemNum !== 1 && toSemNum !== 2)) {
                return NextResponse.json(
                    { error: "Semester asal dan tujuan harus 1 atau 2" },
                    { status: 400 }
                )
            }

            const fromTaResult = await resolveTahunAjaran(fromTahunAjaran ?? copyTahunAjaran)
            if (!fromTaResult.ok) {
                return NextResponse.json({ error: fromTaResult.error }, { status: 400 })
            }
            const toTaResult = await resolveTahunAjaran(toTahunAjaran ?? copyTahunAjaran)
            if (!toTaResult.ok) {
                return NextResponse.json({ error: toTaResult.error }, { status: 400 })
            }
            const srcTA = fromTaResult.value
            const dstTA = toTaResult.value

            const copyKelasNum = Number(copyKelas)
            if (fromSemNum === toSemNum && srcTA === dstTA) {
                return NextResponse.json(
                    { error: "Semester dan tahun ajaran asal dan tujuan tidak boleh sama" },
                    { status: 400 }
                )
            }
            const copyAccess = checkHomeroomWriteAccess(session.user, copyKelasNum)
            if (!copyAccess.allowed) {
                return NextResponse.json({ error: copyAccess.error }, { status: copyAccess.status })
            }
            const sourceSchedules = await prisma.jadwalPelajaran.findMany({
                where: { kelas: copyKelasNum, tahunAjaran: srcTA, semester: fromSemNum },
            })
            if (sourceSchedules.length === 0) {
                return NextResponse.json(
                    {
                        error: `Tidak ada jadwal di Kelas ${copyKelasNum} TA ${srcTA} Semester ${fromSemNum} untuk disalin.`,
                    },
                    { status: 400 }
                )
            }

            // Cross-class conflict check against destination slots unless admin explicitly passes force: true
            const allowCopyForce = userRole === "admin" && copyForce === true
            if (!allowCopyForce && typeof prisma.jadwalPelajaran?.findMany === "function") {
                const destOtherSlots = await prisma.jadwalPelajaran.findMany({
                    where: {
                        kelas: { not: copyKelasNum },
                        tahunAjaran: dstTA,
                        semester: toSemNum,
                    },
                })
                if (Array.isArray(destOtherSlots) && destOtherSlots.length > 0) {
                    const otherBySlot = new Map<string, Array<{ kelas: number; mapel: string; guru: string | null }>>()
                    for (const other of destOtherSlots) {
                        const key = `${other.hari}|${other.jamKe}`
                        const arr = otherBySlot.get(key)
                        if (arr) arr.push(other)
                        else otherBySlot.set(key, [other])
                    }

                    const foundConflicts: Array<{ message: string; conflict: ScheduleConflictPayload }> = []
                    for (const item of sourceSchedules) {
                        const candidates = otherBySlot.get(`${item.hari}|${item.jamKe}`)
                        if (!candidates) continue
                        const hit = findSlotConflict(
                            {
                                hari: item.hari,
                                jamKe: item.jamKe,
                                mapel: item.mapel,
                                guru: item.guru ?? null,
                            },
                            candidates
                        )
                        if (hit) foundConflicts.push(hit)
                    }

                    if (foundConflicts.length > 0) {
                        return NextResponse.json(
                            {
                                error: foundConflicts[0].message,
                                conflict: foundConflicts[0].conflict,
                                conflicts: foundConflicts.map((c) => c.conflict),
                            },
                            { status: 409 }
                        )
                    }
                }
            }

            await prisma.$transaction(
                sourceSchedules.map((item) =>
                    prisma.jadwalPelajaran.upsert({
                        where: {
                            kelas_hari_jamKe_tahunAjaran_semester: {
                                kelas: copyKelasNum,
                                hari: item.hari,
                                jamKe: item.jamKe,
                                tahunAjaran: dstTA,
                                semester: toSemNum,
                            },
                        },
                        update: { waktu: item.waktu, mapel: item.mapel, guru: item.guru },
                        create: {
                            kelas: copyKelasNum,
                            hari: item.hari,
                            jamKe: item.jamKe,
                            waktu: item.waktu,
                            mapel: item.mapel,
                            guru: item.guru,
                            tahunAjaran: dstTA,
                            semester: toSemNum,
                        },
                    })
                )
            )

            await logActivity({
                userId: session.user.id,
                action: "UPDATE",
                details: `Salin ${sourceSchedules.length} slot jadwal Kelas ${copyKelasNum} dari TA ${srcTA} Sem ${fromSemNum} ke TA ${dstTA} Sem ${toSemNum}`,
                metadata: {
                    kelas: copyKelasNum,
                    fromTahunAjaran: srcTA,
                    toTahunAjaran: dstTA,
                    fromSemester: fromSemNum,
                    toSemester: toSemNum,
                    count: sourceSchedules.length,
                },
                ipAddress,
            })

            const destLabel =
                srcTA === dstTA
                    ? `Semester ${toSemNum}`
                    : `TA ${dstTA} Semester ${toSemNum}`
            return NextResponse.json({
                success: true,
                count: sourceSchedules.length,
                message: `Berhasil menyalin ${sourceSchedules.length} slot jadwal ke ${destLabel}.`,
            })
        }

        const { id, kelas, hari, jamKe, waktu, mapel, guru, semester, tahunAjaran, force } = body
        const targetKelas = Number(kelas)
        const targetJamKe = Number(jamKe)
        const targetSemester =
            semester !== undefined && semester !== null && semester !== "" ? Number(semester) : 1

        if (!hari || jamKe === undefined || jamKe === null || jamKe === "" || !waktu || !mapel) {
            return NextResponse.json(
                { error: "Field kelas, hari, jamKe, waktu, dan mapel wajib diisi" },
                { status: 400 }
            )
        }
        if (!VALID_DAYS.has(String(hari))) {
            return NextResponse.json({ error: "Hari harus Senin sampai Jumat" }, { status: 400 })
        }
        if (!Number.isInteger(targetJamKe) || targetJamKe < 0 || targetJamKe > 9) {
            return NextResponse.json(
                { error: "Jam ke harus bilangan bulat 0 sampai 9" },
                { status: 400 }
            )
        }
        if (targetSemester !== 1 && targetSemester !== 2) {
            return NextResponse.json({ error: "Semester harus 1 atau 2" }, { status: 400 })
        }

        const taResult = await resolveTahunAjaran(tahunAjaran)
        if (!taResult.ok) {
            return NextResponse.json({ error: taResult.error }, { status: 400 })
        }
        let effectiveTahunAjaran = taResult.value

        const trimmedMapel = String(mapel).trim()
        const trimmedWaktu = String(waktu).trim()
        const normalizedGuru = typeof guru === "string" && guru.trim() ? guru.trim() : null

        const writeAccess = checkAcademicWriteAccess(session.user, targetKelas, trimmedMapel, {
            allowExclusiveForHomeroom: true,
        })
        if (!writeAccess.allowed) {
            return NextResponse.json({ error: writeAccess.error }, { status: writeAccess.status })
        }

        // Verify ownership of existing slot BEFORE conflict checks so RBAC 403/404 takes precedence
        if (id) {
            const existingSlot = await prisma.jadwalPelajaran.findUnique({ where: { id } })
            if (!existingSlot) {
                return NextResponse.json({ error: "Slot jadwal tidak ditemukan" }, { status: 404 })
            }
            const existingAccess = checkAcademicWriteAccess(
                session.user,
                existingSlot.kelas,
                existingSlot.mapel,
                { allowExclusiveForHomeroom: true }
            )
            if (!existingAccess.allowed) {
                return NextResponse.json(
                    { error: existingAccess.error },
                    { status: existingAccess.status }
                )
            }
            if (!tahunAjaran && existingSlot.tahunAjaran) {
                effectiveTahunAjaran = existingSlot.tahunAjaran
            }
        } else {
            const existingAtSlot = await prisma.jadwalPelajaran.findUnique({
                where: {
                    kelas_hari_jamKe_tahunAjaran_semester: {
                        kelas: targetKelas,
                        hari: String(hari),
                        jamKe: targetJamKe,
                        tahunAjaran: effectiveTahunAjaran,
                        semester: targetSemester,
                    },
                },
            })
            if (existingAtSlot) {
                const existingAccess = checkAcademicWriteAccess(
                    session.user,
                    existingAtSlot.kelas,
                    existingAtSlot.mapel,
                    { allowExclusiveForHomeroom: true }
                )
                if (!existingAccess.allowed) {
                    return NextResponse.json(
                        { error: existingAccess.error },
                        { status: existingAccess.status }
                    )
                }
            }
        }

        // Atomic Cross-Class Conflict Detection + Update/Upsert inside $transaction (with mock fallback)
        const exclusiveGroup = getExclusiveGroup(trimmedMapel)
        const allowAdminForce = userRole === "admin" && force === true

        const runSingleSlotSave = async (db: typeof prisma | Prisma.TransactionClient) => {
            if (typeof (db as { $executeRaw?: unknown }).$executeRaw === "function") {
                await (db as Prisma.TransactionClient).$executeRaw`SELECT pg_advisory_xact_lock(74202603)`
            }

            if (
                !allowAdminForce &&
                (normalizedGuru !== null || exclusiveGroup !== null) &&
                typeof db.jadwalPelajaran?.findMany === "function"
            ) {
                const otherClassSlots = await db.jadwalPelajaran.findMany({
                    where: {
                        kelas: { not: targetKelas },
                        hari: String(hari),
                        jamKe: targetJamKe,
                        tahunAjaran: effectiveTahunAjaran,
                        semester: targetSemester,
                    },
                })

                if (Array.isArray(otherClassSlots)) {
                    const hit = findSlotConflict(
                        {
                            hari: String(hari),
                            jamKe: targetJamKe,
                            mapel: trimmedMapel,
                            guru: normalizedGuru,
                        },
                        otherClassSlots
                    )
                    if (hit) {
                        throw new ScheduleConflictError(hit.message, hit.conflict)
                    }
                }
            }

            if (id) {
                const record = await db.jadwalPelajaran.update({
                    where: { id },
                    data: {
                        kelas: targetKelas,
                        hari: String(hari),
                        jamKe: targetJamKe,
                        waktu: trimmedWaktu,
                        mapel: trimmedMapel,
                        guru: normalizedGuru,
                        tahunAjaran: effectiveTahunAjaran,
                        semester: targetSemester,
                    },
                })
                return { record }
            }

            const record = await db.jadwalPelajaran.upsert({
                where: {
                    kelas_hari_jamKe_tahunAjaran_semester: {
                        kelas: targetKelas,
                        hari: String(hari),
                        jamKe: targetJamKe,
                        tahunAjaran: effectiveTahunAjaran,
                        semester: targetSemester,
                    },
                },
                update: { waktu: trimmedWaktu, mapel: trimmedMapel, guru: normalizedGuru },
                create: {
                    kelas: targetKelas,
                    hari: String(hari),
                    jamKe: targetJamKe,
                    waktu: trimmedWaktu,
                    mapel: trimmedMapel,
                    guru: normalizedGuru,
                    tahunAjaran: effectiveTahunAjaran,
                    semester: targetSemester,
                },
            })
            return { record }
        }

        let txResult: { record: Awaited<ReturnType<typeof prisma.jadwalPelajaran.upsert>> } | undefined
        if (typeof prisma.$transaction === "function") {
            txResult = await prisma.$transaction((tx) => runSingleSlotSave(tx))
        }
        if (!txResult) {
            txResult = await runSingleSlotSave(prisma)
        }
        const savedRecord = txResult.record

        if (id) {
            await logActivity({
                userId: session.user.id,
                action: "UPDATE",
                details: `Ubah jadwal Kelas ${targetKelas} (${effectiveTahunAjaran} Sem ${targetSemester}): ${hari} Jam ke-${targetJamKe} - ${trimmedMapel}`,
                metadata: {
                    id: savedRecord?.id ?? id,
                    kelas: targetKelas,
                    hari,
                    jamKe: targetJamKe,
                    mapel: trimmedMapel,
                    guru: normalizedGuru,
                    tahunAjaran: effectiveTahunAjaran,
                    semester: targetSemester,
                    forced: allowAdminForce,
                },
                ipAddress,
            })

            return NextResponse.json(savedRecord)
        } else {
            await logActivity({
                userId: session.user.id,
                action: "CREATE",
                details: `Simpan jadwal Kelas ${targetKelas} (${effectiveTahunAjaran} Sem ${targetSemester}): ${hari} Jam ke-${targetJamKe} - ${trimmedMapel}`,
                metadata: {
                    id: savedRecord?.id ?? null,
                    kelas: targetKelas,
                    hari,
                    jamKe: targetJamKe,
                    mapel: trimmedMapel,
                    guru: normalizedGuru,
                    tahunAjaran: effectiveTahunAjaran,
                    semester: targetSemester,
                    forced: allowAdminForce,
                },
                ipAddress,
            })

            return NextResponse.json(savedRecord)
        }
    } catch (error) {
        if (error instanceof ScheduleConflictError) {
            return NextResponse.json(
                { error: error.message, conflict: error.conflict },
                { status: 409 }
            )
        }
        if (isPrismaErrorCode(error, "P2002")) {
            return NextResponse.json(
                { error: "Slot jadwal pada hari dan jam tersebut sudah terisi." },
                { status: 409 }
            )
        }
        console.error("Error saving schedule:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}

export async function DELETE(request: NextRequest) {
    const session = await getServerSession(authOptions)
    if (!hasActiveSession(session)) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const userRole = session.user.role
    if (userRole === "kepsek" || userRole === "pengawas") {
        return NextResponse.json(
            { error: "Role Anda hanya memiliki izin baca (view-only)." },
            { status: 403 }
        )
    }

    const { searchParams } = new URL(request.url)
    const id = searchParams.get("id")

    if (!id) return NextResponse.json({ error: "ID is required" }, { status: 400 })

    try {
        const existingSlot = await prisma.jadwalPelajaran.findUnique({ where: { id } })
        if (!existingSlot) {
            return NextResponse.json({ error: "Slot jadwal tidak ditemukan" }, { status: 404 })
        }
        const deleteAccess = checkAcademicWriteAccess(
            session.user,
            existingSlot.kelas,
            existingSlot.mapel,
            { allowExclusiveForHomeroom: true }
        )
        if (!deleteAccess.allowed) {
            return NextResponse.json({ error: deleteAccess.error }, { status: deleteAccess.status })
        }

        await prisma.jadwalPelajaran.delete({ where: { id } })

        await logActivity({
            userId: session.user.id,
            action: "DELETE",
            details: `Hapus jadwal Kelas ${existingSlot.kelas} (${existingSlot.tahunAjaran} Sem ${existingSlot.semester}): ${existingSlot.hari} Jam ke-${existingSlot.jamKe} - ${existingSlot.mapel}`,
            metadata: {
                id,
                kelas: existingSlot.kelas,
                hari: existingSlot.hari,
                jamKe: existingSlot.jamKe,
                mapel: existingSlot.mapel,
                tahunAjaran: existingSlot.tahunAjaran,
                semester: existingSlot.semester,
            },
            ipAddress: extractRequestIp(request.headers),
        })

        return NextResponse.json({ success: true })
    } catch (error) {
        if (isPrismaErrorCode(error, "P2025")) {
            return NextResponse.json({ error: "Slot jadwal tidak ditemukan" }, { status: 404 })
        }
        console.error("Error deleting schedule:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}
