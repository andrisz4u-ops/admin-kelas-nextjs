import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { hasActiveSession } from "@/lib/security"
import { getDefaultAcademicYear } from "@/lib/academicYear"

export const dynamic = "force-dynamic"

const MAX_IMPORT_ROWS = 1000

interface RawImportStudent {
    nis?: unknown
    nama?: unknown
    jenisKelamin?: unknown
    kelas?: unknown
    alamat?: unknown
    namaOrtu?: unknown
    noHp?: unknown
}

// POST import multiple students (safe upsert by NIS; replace mode soft-archives missing students without cascade deleting history)
export async function POST(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }

        if (session.user.role !== "admin") {
            return NextResponse.json({ error: "Hanya admin yang dapat mengimpor data siswa" }, { status: 403 })
        }

        const { students, kelas, replace, allClasses } = await request.json()

        if (!Array.isArray(students) || students.length === 0) {
            return NextResponse.json({ error: "No data to import" }, { status: 400 })
        }
        if (students.length > MAX_IMPORT_ROWS) {
            return NextResponse.json(
                { error: `Maksimal ${MAX_IMPORT_ROWS} baris siswa per impor.` },
                { status: 400 }
            )
        }

        const defaultKelas = kelas !== undefined && kelas !== null ? parseInt(String(kelas), 10) : NaN
        if (!allClasses && (Number.isNaN(defaultKelas) || defaultKelas < 1 || defaultKelas > 6)) {
            return NextResponse.json({ error: "Kelas tujuan harus berupa angka 1 sampai 6" }, { status: 400 })
        }

        // Validate and sanitize rows (prevent literal "undefined" or invalid class numbers)
        const dedupedByNis = new Map<
            string,
            {
                nis: string
                nama: string
                jenisKelamin: string
                kelas: number
                alamat: string | null
                namaOrtu: string | null
                noHp: string | null
                status: string
            }
        >()

        let skippedInvalid = 0
        for (const raw of students as RawImportStudent[]) {
            const nis = raw?.nis !== undefined && raw?.nis !== null ? String(raw.nis).trim() : ""
            const nama = raw?.nama !== undefined && raw?.nama !== null ? String(raw.nama).trim() : ""
            const rowKelas =
                allClasses && raw?.kelas !== undefined && raw?.kelas !== null
                    ? parseInt(String(raw.kelas), 10)
                    : defaultKelas

            if (!nis || !nama || Number.isNaN(rowKelas) || rowKelas < 1 || rowKelas > 6) {
                skippedInvalid++
                continue
            }

            const rawJk = raw?.jenisKelamin !== undefined && raw?.jenisKelamin !== null
                ? String(raw.jenisKelamin).trim().toUpperCase()
                : "L"
            const jenisKelamin = rawJk.startsWith("P") ? "P" : "L"

            dedupedByNis.set(nis, {
                nis,
                nama,
                jenisKelamin,
                kelas: rowKelas,
                alamat: raw?.alamat ? String(raw.alamat).trim() : null,
                namaOrtu: raw?.namaOrtu ? String(raw.namaOrtu).trim() : null,
                noHp: raw?.noHp ? String(raw.noHp).trim() : null,
                status: "aktif",
            })
        }

        const validData = Array.from(dedupedByNis.values())
        if (validData.length === 0) {
            return NextResponse.json(
                { error: "Tidak ada baris siswa yang valid (pastikan NIS, Nama, dan Kelas 1-6 terisi)." },
                { status: 400 }
            )
        }

        const importedNisList = validData.map((d) => d.nis)

        // Execute atomic transaction WITHOUT deleteMany (protects Absensi, Nilai, RiwayatKelas & NilaiAuditLog from cascade wipe)
        const result = await prisma.$transaction(
            async (tx) => {
                let archivedCount = 0

                if (replace) {
                    const archiveWhere = allClasses
                        ? {
                              kelas: { in: [1, 2, 3, 4, 5, 6] },
                              status: "aktif",
                              nis: { notIn: importedNisList },
                          }
                        : {
                              kelas: defaultKelas,
                              status: "aktif",
                              nis: { notIn: importedNisList },
                          }

                    const archived = await tx.siswa.updateMany({
                        where: archiveWhere,
                        data: { status: "nonaktif" },
                    })
                    archivedCount = archived.count
                }

                // Fetch existing students by NIS to split into creates vs updates safely
                const existing = await tx.siswa.findMany({
                    where: { nis: { in: importedNisList } },
                    select: { id: true, nis: true },
                })
                const existingNisSet = new Set(existing.map((e) => e.nis))

                const toCreate = validData.filter((d) => !existingNisSet.has(d.nis))
                const toUpdate = validData.filter((d) => existingNisSet.has(d.nis))

                let createdCount = 0
                if (toCreate.length > 0) {
                    const created = await tx.siswa.createMany({
                        data: toCreate,
                        skipDuplicates: true,
                    })
                    createdCount = created.count
                }

                // Update existing records in chunks so IDs & historical relations stay intact
                let updatedCount = 0
                if (replace && toUpdate.length > 0) {
                    const CHUNK_SIZE = 25
                    for (let i = 0; i < toUpdate.length; i += CHUNK_SIZE) {
                        const chunk = toUpdate.slice(i, i + CHUNK_SIZE)
                        await Promise.all(
                            chunk.map((item) =>
                                tx.siswa.update({
                                    where: { nis: item.nis },
                                    data: {
                                        nama: item.nama,
                                        jenisKelamin: item.jenisKelamin,
                                        kelas: item.kelas,
                                        alamat: item.alamat,
                                        namaOrtu: item.namaOrtu,
                                        noHp: item.noHp,
                                        status: "aktif",
                                    },
                                })
                            )
                        )
                        updatedCount += chunk.length
                    }
                }

                // Keep active-year RiwayatKelas in sync if snapshots exist for the current academic year
                if (tx.riwayatKelas && tx.schoolSettings) {
                    const settings = await tx.schoolSettings.findFirst({ select: { tahunAjaran: true } })
                    const activeYear = settings?.tahunAjaran || getDefaultAcademicYear()
                    const hasYearSnapshot = await tx.riwayatKelas.count({ where: { tahunAjaran: activeYear } })
                    if (hasYearSnapshot > 0) {
                        const syncedStudents = await tx.siswa.findMany({
                            where: { nis: { in: importedNisList } },
                            select: { id: true, kelas: true, status: true },
                        })
                        for (const st of syncedStudents) {
                            await tx.riwayatKelas.upsert({
                                where: { siswaId_tahunAjaran: { siswaId: st.id, tahunAjaran: activeYear } },
                                update: { kelas: st.kelas, status: st.status },
                                create: { siswaId: st.id, tahunAjaran: activeYear, kelas: st.kelas, status: st.status },
                            })
                        }
                        if (replace && archivedCount > 0) {
                            const archivedStudents = await tx.siswa.findMany({
                                where: { status: "nonaktif", ...(allClasses ? {} : { kelas: defaultKelas }) },
                                select: { id: true },
                            })
                            if (archivedStudents.length > 0) {
                                await tx.riwayatKelas.updateMany({
                                    where: {
                                        tahunAjaran: activeYear,
                                        siswaId: { in: archivedStudents.map((a) => a.id) },
                                    },
                                    data: { status: "nonaktif" },
                                })
                            }
                        }
                    }
                }

                if (session.user?.id) {
                    await tx.activityLog.create({
                        data: {
                            userId: session.user.id,
                            action: "IMPORT_SISWA",
                            details: `Impor siswa ${allClasses ? "semua kelas" : `kelas ${defaultKelas}`}: ${createdCount} baru, ${updatedCount} diperbarui, ${archivedCount} dinonaktifkan${replace ? " (mode sinkronisasi)" : ""}.`,
                        },
                    })
                }

                return { createdCount, updatedCount, archivedCount }
            },
            { timeout: 20000 }
        )

        const totalProcessed = result.createdCount + result.updatedCount
        const scopeLabel = allClasses ? "semua kelas" : `kelas ${defaultKelas}`
        const extraInfo = [
            result.updatedCount > 0 ? `${result.updatedCount} diperbarui` : null,
            result.archivedCount > 0 ? `${result.archivedCount} dinonaktifkan (riwayat tetap aman)` : null,
            skippedInvalid > 0 ? `${skippedInvalid} baris dilewati` : null,
        ]
            .filter(Boolean)
            .join(", ")

        const message = `${result.createdCount} siswa baru diimpor ke ${scopeLabel}${extraInfo ? ` (${extraInfo})` : ""}`

        return NextResponse.json({
            message,
            count: totalProcessed,
            created: result.createdCount,
            updated: result.updatedCount,
            archived: result.archivedCount,
            skipped: skippedInvalid,
        })
    } catch (error) {
        console.error("Error importing siswa:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}
