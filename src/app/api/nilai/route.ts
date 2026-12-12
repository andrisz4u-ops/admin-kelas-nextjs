import { NextRequest, NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { nilaiService } from "@/services/nilaiService"
import { getDefaultAcademicYear } from "@/lib/academicYear"
import { canTeachMapel, checkAcademicWriteAccess, hasActiveSession } from "@/lib/security"

export const dynamic = "force-dynamic"

const VALID_JENIS_NILAI = new Set(["UH1", "UH2", "UH3", "UTS", "UAS"])

// GET nilai for a class, mapel, and jenisNilai
export async function GET(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }

        const { searchParams } = new URL(request.url)
        const kelas = parseInt(searchParams.get("kelas") || String(session.user.kelas || 5), 10)
        const mapel = searchParams.get("mapel")
        const jenisNilai = searchParams.get("jenisNilai")
        const semester = parseInt(searchParams.get("semester") || "1", 10)
        const tahunAjaranParam = searchParams.get("tahunAjaran")

        if (Number.isNaN(kelas) || kelas < 1 || kelas > 6) {
            return NextResponse.json({ error: "Kelas harus berupa angka 1-6" }, { status: 400 })
        }

        if (session.user.role === "guru" && (!session.user.kelas || kelas !== session.user.kelas)) {
            return NextResponse.json({ error: "Akses ditolak: Anda hanya dapat melihat nilai kelas Anda sendiri." }, { status: 403 })
        }

        if (semester !== 1 && semester !== 2) {
            return NextResponse.json({ error: "Semester harus 1 atau 2" }, { status: 400 })
        }

        if (!mapel || !jenisNilai) {
            return NextResponse.json({ error: "Mapel and jenisNilai required" }, { status: 400 })
        }

        if (session.user.role === "guru_mapel" && !canTeachMapel(session.user.mapelDiampu, mapel)) {
            return NextResponse.json(
                { error: `Akses ditolak: Anda tidak berhak melihat nilai mata pelajaran '${mapel}'.` },
                { status: 403 }
            )
        }

        const nilai = await nilaiService.getNilai({
            kelas,
            mapel,
            jenisNilai,
            semester: Number.isNaN(semester) ? 1 : semester,
            tahunAjaranParam,
        })

        return NextResponse.json(nilai)
    } catch (error) {
        console.error("Error fetching nilai:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}

// POST save nilai
export async function POST(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }

        const userKelas = session.user.kelas

        const body = await request.json()
        const { entries, semester, kelas: bodyKelas, tahunAjaran: bodyTahunAjaran } = body
        const fallbackSemester = semester !== undefined && semester !== null && semester !== "" ? parseInt(String(semester), 10) : 1
        if (fallbackSemester !== 1 && fallbackSemester !== 2) {
            return NextResponse.json({ error: "Semester harus 1 atau 2" }, { status: 400 })
        }

        if (!Array.isArray(entries) || entries.length === 0) {
            return NextResponse.json({ error: "Entries harus berupa array yang tidak kosong" }, { status: 400 })
        }
        if (entries.length > 300) {
            return NextResponse.json({ error: "Maksimal 300 entri nilai per permintaan" }, { status: 400 })
        }

        let defaultTahunAjaran = bodyTahunAjaran
        if (!defaultTahunAjaran) {
            const settings = await prisma.schoolSettings.findFirst()
            defaultTahunAjaran = settings?.tahunAjaran || getDefaultAcademicYear()
        }

        const targetKelas = bodyKelas
            ? parseInt(String(bodyKelas), 10)
            : entries[0]?.kelas
                ? parseInt(String(entries[0].kelas), 10)
                : userKelas ?? 0

        // Validate & authorize EVERY entry (prevents per-entry kelas override & null mapelDiampu bypass)
        const kelasToSiswaIds = new Map<number, Set<string>>()
        for (const entry of entries) {
            if (!entry?.siswaId || typeof entry.siswaId !== "string") {
                return NextResponse.json({ error: "Setiap entri wajib memiliki siswaId yang valid" }, { status: 400 })
            }
            if (!entry.mapel || typeof entry.mapel !== "string" || !entry.mapel.trim()) {
                return NextResponse.json({ error: "Setiap entri wajib memiliki mata pelajaran" }, { status: 400 })
            }
            if (!VALID_JENIS_NILAI.has(String(entry.jenisNilai))) {
                return NextResponse.json(
                    { error: `Jenis nilai tidak valid: '${entry.jenisNilai}'.` },
                    { status: 400 }
                )
            }
            const parsedNilai = Number(entry.nilai)
            if (entry.nilai === "" || entry.nilai === null || entry.nilai === undefined || !Number.isFinite(parsedNilai) || parsedNilai < 0 || parsedNilai > 100) {
                return NextResponse.json(
                    { error: `Nilai tidak valid (${entry.nilai}). Nilai harus berupa angka 0 sampai 100.` },
                    { status: 400 }
                )
            }
            if (entry.semester !== undefined && entry.semester !== null && entry.semester !== "") {
                const entrySem = parseInt(String(entry.semester), 10)
                if (entrySem !== 1 && entrySem !== 2) {
                    return NextResponse.json({ error: "Semester pada setiap entri harus 1 atau 2" }, { status: 400 })
                }
            }

            const entryKelas = entry.kelas ? parseInt(String(entry.kelas), 10) : targetKelas
            const access = checkAcademicWriteAccess(session.user, entryKelas, entry.mapel)
            if (!access.allowed) {
                return NextResponse.json({ error: access.error }, { status: access.status })
            }

            if (!kelasToSiswaIds.has(entryKelas)) {
                kelasToSiswaIds.set(entryKelas, new Set())
            }
            kelasToSiswaIds.get(entryKelas)!.add(entry.siswaId)
        }

        // Verify student membership per target class (supports both active class & historical RiwayatKelas)
        for (const [kls, idSet] of kelasToSiswaIds.entries()) {
            const ids = Array.from(idSet)
            const [activeStudents, historicalStudents] = await Promise.all([
                prisma.siswa.findMany({
                    where: { id: { in: ids }, kelas: kls },
                    select: { id: true },
                }),
                prisma.riwayatKelas.findMany({
                    where: { siswaId: { in: ids }, kelas: kls },
                    select: { siswaId: true },
                }),
            ])
            const validIds = new Set<string>([
                ...activeStudents.map((s) => s.id),
                ...historicalStudents.map((r) => r.siswaId),
            ])
            const unauthorized = ids.filter((id) => !validIds.has(id))
            if (unauthorized.length > 0) {
                return NextResponse.json(
                    { error: `Akses ditolak: ditemukan ${unauthorized.length} siswa yang bukan anggota kelas ${kls}.` },
                    { status: 403 }
                )
            }
        }

        const result = await nilaiService.saveBatchNilai({
            entries,
            targetKelas,
            semesterFallback: Number.isNaN(fallbackSemester) ? 1 : fallbackSemester,
            defaultTahunAjaran,
            userId: session.user?.id,
        })

        return NextResponse.json({
            success: true,
            message: `${result.count} nilai berhasil disimpan.`,
            auditsCreated: result.auditsCreated,
        })
    } catch (error) {
        console.error("Error saving nilai:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}

// DELETE one or more grade entries (with NilaiAuditLog action: "DELETE")
export async function DELETE(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }

        const body = await request.json()
        const { siswaIds, kelas, tahunAjaran, semester, mapel, jenisNilai } = body

        const targetKelas = parseInt(String(kelas), 10)
        const targetSemester = semester !== undefined && semester !== null && semester !== "" ? parseInt(String(semester), 10) : 1
        if (
            !Array.isArray(siswaIds) ||
            siswaIds.length === 0 ||
            Number.isNaN(targetKelas) ||
            targetKelas < 1 ||
            targetKelas > 6 ||
            (targetSemester !== 1 && targetSemester !== 2) ||
            !mapel ||
            !VALID_JENIS_NILAI.has(String(jenisNilai))
        ) {
            return NextResponse.json({ error: "Parameter hapus nilai tidak valid" }, { status: 400 })
        }

        const access = checkAcademicWriteAccess(session.user, targetKelas, String(mapel))
        if (!access.allowed) {
            return NextResponse.json({ error: access.error }, { status: access.status })
        }

        const settings = !tahunAjaran ? await prisma.schoolSettings.findFirst() : null
        const resolvedYear = tahunAjaran || settings?.tahunAjaran || getDefaultAcademicYear()

        const deleted = await prisma.$transaction(async (tx) => {
            const existing = await tx.nilai.findMany({
                where: {
                    siswaId: { in: siswaIds },
                    kelas: targetKelas,
                    tahunAjaran: resolvedYear,
                    semester: targetSemester,
                    mapel: String(mapel),
                    jenisNilai: String(jenisNilai),
                },
            })

            if (existing.length === 0) return 0

            await tx.nilai.deleteMany({
                where: { id: { in: existing.map((e) => e.id) } },
            })

            if (session.user?.id) {
                await tx.nilaiAuditLog.createMany({
                    data: existing.map((e) => ({
                        userId: session.user.id,
                        siswaId: e.siswaId,
                        kelas: e.kelas,
                        tahunAjaran: e.tahunAjaran,
                        semester: e.semester,
                        mapel: e.mapel,
                        jenisNilai: e.jenisNilai,
                        nilaiLama: e.nilai,
                        nilaiBaru: 0,
                        action: "DELETE",
                    })),
                })
            }

            return existing.length
        })

        return NextResponse.json({ success: true, deleted })
    } catch (error) {
        console.error("Error deleting nilai:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}
