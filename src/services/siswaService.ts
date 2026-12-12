import { prisma } from "@/lib/prisma"
import { Prisma } from "@prisma/client"
import { getDefaultAcademicYear, hitungTahunAjaranBaru } from "@/lib/academicYear"

export { hitungTahunAjaranBaru }

const ROLLBACK_WINDOW_MS = 24 * 60 * 60 * 1000

export interface KenaikanSnapshotEntry {
    id: string
    kelas: number
    status: string
    tahunLulus: string | null
}

interface FromYearPriorRow {
    siswaId: string
    kelas: number
    status: string
}

interface KenaikanLogMetadata {
    fromYear: string
    toYear: string
    previousSemesterAktif: number
    snapshot: KenaikanSnapshotEntry[]
    fromYearCreatedIds?: string[]
    fromYearPriorRows?: FromYearPriorRow[]
    rolledBack?: boolean
    rolledBackAt?: string
    perKelasBefore?: Record<number, number>
    tahunAjaranSekarang?: string
    tahunAjaranBaru?: string
    summary?: {
        naik: number
        lulus: number
        tinggal: number
        pindah: number
    }
}

export interface KenaikanKelasOptions {
    retainedStudentIds?: string[]
    leftStudentIds?: string[]
}

function parseKenaikanMetadata(raw: string | null | undefined): KenaikanLogMetadata | null {
    if (!raw) return null
    try {
        const parsed = JSON.parse(raw) as Partial<KenaikanLogMetadata>
        if (
            typeof parsed.fromYear === "string" &&
            typeof parsed.toYear === "string" &&
            Array.isArray(parsed.snapshot) &&
            parsed.snapshot.length > 0
        ) {
            return {
                fromYear: parsed.fromYear,
                toYear: parsed.toYear,
                previousSemesterAktif:
                    typeof parsed.previousSemesterAktif === "number" ? parsed.previousSemesterAktif : 1,
                snapshot: parsed.snapshot,
                fromYearCreatedIds: Array.isArray(parsed.fromYearCreatedIds)
                    ? parsed.fromYearCreatedIds.filter((id): id is string => typeof id === "string")
                    : undefined,
                fromYearPriorRows: Array.isArray(parsed.fromYearPriorRows)
                    ? parsed.fromYearPriorRows
                    : undefined,
                rolledBack: Boolean(parsed.rolledBack),
                rolledBackAt: parsed.rolledBackAt,
                perKelasBefore: parsed.perKelasBefore,
                tahunAjaranSekarang: parsed.tahunAjaranSekarang,
                tahunAjaranBaru: parsed.tahunAjaranBaru,
                summary: parsed.summary,
            }
        }
        return null
    } catch {
        return null
    }
}

export const siswaService = {
    // Ambil daftar siswa dengan filter kelas, status, tahunAjaran (historis), search, dan pagination
    async getSiswaList(params: {
        kelas?: number
        status?: string
        tahunLulus?: string
        tahunAjaran?: string
        search?: string
        page?: number
        limit?: number
        userRole?: string
    }) {
        const { kelas, status = "aktif", tahunLulus, tahunAjaran, search, page, limit, userRole } = params

        const cleanTahunAjaran = tahunAjaran?.trim()
        const isNonAdmin = Boolean(userRole && userRole !== "admin")

        if (cleanTahunAjaran) {
            const settings = await prisma.schoolSettings?.findFirst?.({ select: { tahunAjaran: true } })
            const activeTahunAjaran = settings?.tahunAjaran || getDefaultAcademicYear()

            if (cleanTahunAjaran !== activeTahunAjaran) {
                const riwayatWhere: Prisma.RiwayatKelasWhereInput = {
                    tahunAjaran: cleanTahunAjaran,
                }
                if (kelas !== undefined && Number.isInteger(kelas) && kelas >= 1 && kelas <= 6) {
                    riwayatWhere.kelas = kelas
                }

                // Filter out "nonaktif" historical rows for non-admin roles and default active views
                const excludeNonaktif = isNonAdmin || (status !== "all" && status !== "nonaktif")
                if (status === "alumni") {
                    riwayatWhere.status = "alumni"
                } else if (status === "nonaktif" && !isNonAdmin) {
                    riwayatWhere.status = "nonaktif"
                } else if (excludeNonaktif) {
                    riwayatWhere.status = { not: "nonaktif" }
                }

                if (search) {
                    riwayatWhere.siswa = {
                        OR: [
                            { nama: { contains: search, mode: "insensitive" } },
                            { nis: { contains: search, mode: "insensitive" } },
                        ],
                    }
                }

                const historyRows = await prisma.riwayatKelas.findMany({
                    where: riwayatWhere,
                    include: { siswa: true },
                    orderBy:
                        kelas !== undefined
                            ? { siswa: { nama: "asc" } }
                            : [{ kelas: "asc" }, { siswa: { nama: "asc" } }],
                })

                const filteredHistory = excludeNonaktif
                    ? historyRows.filter((row) => row.status !== "nonaktif")
                    : historyRows

                const historicalStudents = filteredHistory.map((row) => ({
                    ...row.siswa,
                    kelas: row.kelas,
                    status: row.status,
                }))

                if (page && limit) {
                    const skip = (page - 1) * limit
                    const total = historicalStudents.length
                    return {
                        data: historicalStudents.slice(skip, skip + limit),
                        total,
                        page,
                        limit,
                        totalPages: Math.ceil(total / limit),
                    }
                }

                return historicalStudents
            }
        }

        const where: Prisma.SiswaWhereInput = {}
        if (kelas) where.kelas = kelas
        if (status && status !== "all") where.status = status
        if (tahunLulus && tahunLulus !== "all") where.tahunLulus = tahunLulus
        if (search) {
            where.OR = [
                { nama: { contains: search, mode: "insensitive" } },
                { nis: { contains: search, mode: "insensitive" } },
            ]
        }

        // Jika pagination diminta
        if (page && limit) {
            const skip = (page - 1) * limit
            const [total, data] = await Promise.all([
                prisma.siswa.count({ where }),
                prisma.siswa.findMany({
                    where,
                    orderBy: { nama: "asc" },
                    skip,
                    take: limit,
                }),
            ])

            return {
                data,
                total,
                page,
                limit,
                totalPages: Math.ceil(total / limit),
            }
        }

        // Default query tanpa pagination
        return prisma.siswa.findMany({
            where,
            orderBy: { nama: "asc" },
        })
    },

    // Buat siswa baru (sekaligus sinkronisasi RiwayatKelas tahun ajaran aktif)
    async createSiswa(data: {
        nis: string
        nama: string
        jenisKelamin?: string
        kelas?: number
        alamat?: string | null
        namaOrtu?: string | null
        noHp?: string | null
    }) {
        const cleanNis = String(data.nis).trim()
        const cleanNama = String(data.nama).trim()
        if (!cleanNis || !cleanNama) {
            throw new Error("NIS dan Nama wajib diisi")
        }

        const parsedKelas = data.kelas !== undefined ? parseInt(String(data.kelas), 10) : 1
        if (!Number.isInteger(parsedKelas) || parsedKelas < 1 || parsedKelas > 6) {
            throw new Error("Kelas harus berupa angka antara 1 sampai 6")
        }

        const rawJk = String(data.jenisKelamin || "L").trim().toUpperCase()
        const jenisKelamin = rawJk.startsWith("P") ? "P" : "L"

        const existing = await prisma.siswa.findUnique({ where: { nis: cleanNis } })
        if (existing) {
            throw new Error("NIS sudah terdaftar")
        }

        const settings = await prisma.schoolSettings.findFirst({ select: { tahunAjaran: true } })
        const activeTahunAjaran = settings?.tahunAjaran || getDefaultAcademicYear()

        const created = await prisma.siswa.create({
            data: {
                nis: cleanNis,
                nama: cleanNama,
                jenisKelamin,
                kelas: parsedKelas,
                alamat: data.alamat || null,
                namaOrtu: data.namaOrtu || null,
                noHp: data.noHp || null,
                status: "aktif",
            },
        })

        // Keep active-year RiwayatKelas in sync if snapshot rows already exist for this year
        try {
            const hasYearSnapshot = await prisma.riwayatKelas.count({
                where: { tahunAjaran: activeTahunAjaran },
            })
            if (hasYearSnapshot > 0) {
                await prisma.riwayatKelas.upsert({
                    where: {
                        siswaId_tahunAjaran: {
                            siswaId: created.id,
                            tahunAjaran: activeTahunAjaran,
                        },
                    },
                    update: { kelas: created.kelas, status: "aktif" },
                    create: {
                        siswaId: created.id,
                        tahunAjaran: activeTahunAjaran,
                        kelas: created.kelas,
                        status: "aktif",
                    },
                })
            }
        } catch (err) {
            console.error("RiwayatKelas sync on createSiswa warning:", err)
        }

        return created
    },

    // Hapus siswa by ID
    async deleteSiswa(id: string) {
        return prisma.siswa.delete({ where: { id } })
    },

    // Ambil siswa by ID
    async getSiswaById(id: string) {
        return prisma.siswa.findUnique({
            where: { id },
            include: {
                riwayatKelas: {
                    orderBy: { tahunAjaran: "desc" },
                },
            },
        })
    },

    // Update data siswa
    async updateSiswa(
        id: string,
        data: {
            nama?: string
            jenisKelamin?: string
            kelas?: number
            status?: string
            alamat?: string | null
            namaOrtu?: string | null
            noHp?: string | null
            nis?: string
        },
        userRole: string,
        userKelas?: number | null
    ) {
        const existingStudent = await prisma.siswa.findUnique({ where: { id } })
        if (!existingStudent) {
            throw new Error("Siswa tidak ditemukan")
        }

        if (userRole !== "admin") {
            const isOwnStudent = userRole === "guru" && userKelas && existingStudent.kelas === userKelas
            if (!isOwnStudent) {
                throw new Error("Akses ditolak. Anda hanya berhak mengedit data siswa di kelas yang Anda ampu.")
            }
        }

        const rawJk = data.jenisKelamin !== undefined ? String(data.jenisKelamin).trim().toUpperCase() : existingStudent.jenisKelamin
        const normalizedJk = rawJk.startsWith("P") ? "P" : "L"

        const updateData: Prisma.SiswaUpdateInput = {
            nama: data.nama !== undefined ? String(data.nama).trim() : existingStudent.nama,
            jenisKelamin: normalizedJk,
            alamat: data.alamat !== undefined ? data.alamat : existingStudent.alamat,
            namaOrtu: data.namaOrtu !== undefined ? data.namaOrtu : existingStudent.namaOrtu,
            noHp: data.noHp !== undefined ? data.noHp : existingStudent.noHp,
        }

        let targetKelas = existingStudent.kelas
        let targetStatus = existingStudent.status
        const settings = userRole === "admin" ? await prisma.schoolSettings.findFirst({ select: { tahunAjaran: true } }) : null
        const activeTahunAjaran = settings?.tahunAjaran || getDefaultAcademicYear()

        if (userRole === "admin") {
            if (data.kelas !== undefined && data.kelas !== null && String(data.kelas) !== "") {
                const parsedKelas = parseInt(String(data.kelas), 10)
                if (Number.isNaN(parsedKelas) || parsedKelas < 1 || parsedKelas > 6) {
                    throw new Error("Kelas harus berupa angka antara 1 sampai 6")
                }
                updateData.kelas = parsedKelas
                targetKelas = parsedKelas
            }
            if (data.status && ["aktif", "nonaktif", "alumni"].includes(data.status)) {
                updateData.status = data.status
                targetStatus = data.status
                if (data.status === "alumni") {
                    updateData.kelas = 0
                    targetKelas = 0
                    if (!existingStudent.tahunLulus) {
                        updateData.tahunLulus = activeTahunAjaran
                    }
                } else if (data.status === "aktif" && targetKelas < 1) {
                    throw new Error("Kelas tujuan (1-6) wajib dipilih saat mengaktifkan kembali siswa alumni.")
                }
            }
        }

        if (userRole === "admin" && data.nis) {
            const cleanNis = String(data.nis).trim()
            if (cleanNis !== existingStudent.nis) {
                const duplicateNis = await prisma.siswa.findUnique({ where: { nis: cleanNis } })
                if (duplicateNis) {
                    throw new Error("NIS sudah digunakan oleh siswa lain")
                }
                updateData.nis = cleanNis
            }
        }

        const updated = await prisma.siswa.update({
            where: { id },
            data: updateData,
        })

        // Keep active-year RiwayatKelas in sync on class transfer or status change
        if (userRole === "admin" && (targetKelas !== existingStudent.kelas || targetStatus !== existingStudent.status)) {
            try {
                const hasYearSnapshot = await prisma.riwayatKelas.count({
                    where: { tahunAjaran: activeTahunAjaran },
                })
                if (hasYearSnapshot > 0) {
                    await prisma.riwayatKelas.upsert({
                        where: {
                            siswaId_tahunAjaran: {
                                siswaId: updated.id,
                                tahunAjaran: activeTahunAjaran,
                            },
                        },
                        update: { kelas: updated.kelas, status: updated.status },
                        create: {
                            siswaId: updated.id,
                            tahunAjaran: activeTahunAjaran,
                            kelas: updated.kelas,
                            status: updated.status,
                        },
                    })
                }
            } catch (err) {
                console.error("RiwayatKelas sync on updateSiswa warning:", err)
            }
        }

        return updated
    },

    // Pratinjau Kenaikan Kelas v2 (perKelas, daftar siswa per kelas, & status rollback 24 jam)
    async getKenaikanKelasPreview() {
        const [counts, activeStudents, settings] = await Promise.all([
            prisma.siswa.groupBy({
                by: ["kelas"],
                where: { status: "aktif" },
                _count: { id: true },
                orderBy: { kelas: "asc" },
            }),
            typeof prisma.siswa?.findMany === "function"
                ? prisma.siswa.findMany({
                      where: { status: "aktif", kelas: { gte: 1, lte: 6 } },
                      select: { id: true, nis: true, nama: true, kelas: true },
                      orderBy: [{ kelas: "asc" }, { nama: "asc" }],
                  })
                : Promise.resolve([]),
            prisma.schoolSettings.findFirst(),
        ])

        const perKelas: Record<number, number> = {}
        for (const c of counts) {
            perKelas[c.kelas] = c._count.id
        }

        const studentsByKelas: Record<number, Array<{ id: string; nis: string; nama: string; kelas: number }>> = {
            1: [],
            2: [],
            3: [],
            4: [],
            5: [],
            6: [],
        }
        for (const s of activeStudents) {
            if (s.kelas >= 1 && s.kelas <= 6) {
                studentsByKelas[s.kelas].push({
                    id: s.id,
                    nis: s.nis,
                    nama: s.nama,
                    kelas: s.kelas,
                })
            }
        }

        const tahunAjaranSekarang = settings?.tahunAjaran || getDefaultAcademicYear()
        const tahunAjaranBaru = hitungTahunAjaranBaru(tahunAjaranSekarang)

        let rollback: {
            available: boolean
            logId?: string
            executedAt?: string
            fromYear?: string
            toYear?: string
            expiresAt?: string
        } = { available: false }

        if (typeof prisma.activityLog?.findFirst === "function") {
            const cutoff = new Date(Date.now() - ROLLBACK_WINDOW_MS)
            const latestLog = await prisma.activityLog.findFirst({
                where: {
                    action: "KENAIKAN_KELAS",
                    createdAt: { gte: cutoff },
                },
                orderBy: { createdAt: "desc" },
            })

            if (latestLog) {
                const executedMs = latestLog.createdAt instanceof Date
                    ? latestLog.createdAt.getTime()
                    : new Date(latestLog.createdAt).getTime()
                const expiresMs = executedMs + ROLLBACK_WINDOW_MS
                const meta = parseKenaikanMetadata(latestLog.metadata)

                if (meta && !meta.rolledBack && Date.now() < expiresMs) {
                    rollback = {
                        available: true,
                        logId: latestLog.id,
                        executedAt: new Date(executedMs).toISOString(),
                        fromYear: meta.fromYear,
                        toYear: meta.toYear,
                        expiresAt: new Date(expiresMs).toISOString(),
                    }
                }
            }
        }

        return {
            perKelas,
            tahunAjaranSekarang,
            tahunAjaranBaru,
            studentsByKelas,
            rollback,
        }
    },

    // Proses Kenaikan Kelas v2 (Tinggal Kelas, Pindah/Keluar, & Snapshot Rollback 24 Jam)
    async prosesKenaikanKelas(tahunAjaranBaru: string, userId?: string, options?: KenaikanKelasOptions) {
        const cleanTargetYear = String(tahunAjaranBaru || "").trim()
        if (!/^\d{4}\/\d{4}$/.test(cleanTargetYear)) {
            throw new Error("Format tahun ajaran baru harus YYYY/YYYY (contoh: 2026/2027).")
        }

        const retainedSet = new Set(
            (options?.retainedStudentIds || [])
                .filter((id): id is string => typeof id === "string" && id.trim().length > 0)
                .map((id) => id.trim())
        )
        const leftSet = new Set(
            (options?.leftStudentIds || [])
                .filter((id): id is string => typeof id === "string" && id.trim().length > 0)
                .map((id) => id.trim())
        )

        for (const id of retainedSet) {
            if (leftSet.has(id)) {
                throw new Error("Siswa yang sama tidak boleh ditandai tinggal kelas sekaligus pindah/keluar.")
            }
        }

        return prisma.$transaction(
            async (tx) => {
                // Serialize concurrent promotion / rollback requests with a transaction-scoped Postgres advisory lock
                if (typeof tx.$executeRaw === "function") {
                    await tx.$executeRaw`SELECT pg_advisory_xact_lock(74202601)`
                }

                // Read schoolSettings inside transaction to avoid race condition
                const settings = await tx.schoolSettings.findFirst()
                const tahunAjaranSekarang = settings?.tahunAjaran || getDefaultAcademicYear()
                const previousSemesterAktif = settings?.semesterAktif ?? 1

                if (cleanTargetYear === tahunAjaranSekarang) {
                    throw new Error(
                        `Tahun ajaran baru (${cleanTargetYear}) sama dengan tahun ajaran aktif saat ini. Kenaikan kelas dibatalkan untuk mencegah duplikasi.`
                    )
                }

                // Idempotency guard: prevent double promotion into an academic year that already has snapshots
                const existingTargetHistory = await tx.riwayatKelas.count({
                    where: { tahunAjaran: cleanTargetYear },
                })
                if (existingTargetHistory > 0) {
                    throw new Error(
                        `Kenaikan kelas ke tahun ajaran ${cleanTargetYear} sudah pernah diproses (${existingTargetHistory} catatan riwayat ditemukan).`
                    )
                }

                // Capture every active student BEFORE mutating for counts + rollback snapshot
                const currentActiveStudents = await tx.siswa.findMany({
                    where: { status: "aktif" },
                    select: { id: true, kelas: true, status: true, tahunLulus: true },
                })

                const perKelasBefore: Record<number, number> = {}
                const snapshot: KenaikanSnapshotEntry[] = []
                const leftIds: string[] = []
                const retainedStudents: Array<{ id: string; kelas: number }> = []
                const graduatingIds: string[] = []
                const promotingByKelas: Record<number, string[]> = { 1: [], 2: [], 3: [], 4: [], 5: [] }
                const targetHistoryRows: Array<{ siswaId: string; tahunAjaran: string; kelas: number; status: string }> = []

                for (const s of currentActiveStudents) {
                    perKelasBefore[s.kelas] = (perKelasBefore[s.kelas] || 0) + 1
                    snapshot.push({
                        id: s.id,
                        kelas: s.kelas,
                        status: s.status,
                        tahunLulus: s.tahunLulus ?? null,
                    })

                    if (leftSet.has(s.id)) {
                        leftIds.push(s.id)
                    } else if (retainedSet.has(s.id)) {
                        retainedStudents.push({ id: s.id, kelas: s.kelas })
                        targetHistoryRows.push({
                            siswaId: s.id,
                            tahunAjaran: cleanTargetYear,
                            kelas: s.kelas,
                            status: "aktif",
                        })
                    } else if (s.kelas === 6) {
                        graduatingIds.push(s.id)
                    } else if (s.kelas >= 1 && s.kelas <= 5) {
                        promotingByKelas[s.kelas].push(s.id)
                        targetHistoryRows.push({
                            siswaId: s.id,
                            tahunAjaran: cleanTargetYear,
                            kelas: s.kelas + 1,
                            status: "aktif",
                        })
                    }
                }

                // Capture which students already had a fromYear RiwayatKelas row prior to promotion (for clean rollback)
                const existingFromYearRows =
                    currentActiveStudents.length > 0 && typeof tx.riwayatKelas?.findMany === "function"
                        ? (await tx.riwayatKelas.findMany({
                              where: {
                                  tahunAjaran: tahunAjaranSekarang,
                                  siswaId: { in: currentActiveStudents.map((s) => s.id) },
                              },
                              select: { siswaId: true, kelas: true, status: true },
                          })) || []
                        : []
                const existingFromYearMap = new Map(existingFromYearRows.map((r) => [r.siswaId, r]))
                const fromYearCreatedIds: string[] = []
                const fromYearPriorRows: FromYearPriorRow[] = []
                for (const s of currentActiveStudents) {
                    const prior = existingFromYearMap.get(s.id)
                    if (prior) {
                        fromYearPriorRows.push({
                            siswaId: s.id,
                            kelas: prior.kelas,
                            status: prior.status,
                        })
                    } else {
                        fromYearCreatedIds.push(s.id)
                    }
                }

                // 1. Bulk snapshot RiwayatKelas sebelum kenaikan (tahun ajaran lama)
                // Siswa pindah/keluar (leftSet) tetap tercatat status "aktif" pada fromYear agar rekap/analitik tahun lama tetap memuat nilai mereka
                if (currentActiveStudents.length > 0) {
                    await tx.riwayatKelas.createMany({
                        data: currentActiveStudents.map((s) => ({
                            siswaId: s.id,
                            tahunAjaran: tahunAjaranSekarang,
                            kelas: s.kelas,
                            status:
                                s.kelas === 6 && !retainedSet.has(s.id) && !leftSet.has(s.id)
                                    ? "alumni"
                                    : "aktif",
                        })),
                        skipDuplicates: true,
                    })
                }

                // 2. Nonaktifkan siswa pindah/keluar (tidak dinaikkan/diluluskan, tidak dicatat di tahun ajaran baru)
                if (leftIds.length > 0) {
                    await tx.siswa.updateMany({
                        where: { id: { in: leftIds } },
                        data: { status: "nonaktif" },
                    })
                }

                // 3. Arsipkan siswa kelas 6 yang lulus menjadi alumni (kecuali yang tinggal kelas atau pindah)
                if (graduatingIds.length > 0) {
                    await tx.siswa.updateMany({
                        where: { id: { in: graduatingIds } },
                        data: {
                            status: "alumni",
                            kelas: 0,
                            tahunLulus: tahunAjaranSekarang,
                        },
                    })
                }

                // 4. Naikkan kelas 5 -> 6, 4 -> 5, 3 -> 4, 2 -> 3, 1 -> 2 (retained tetap di kelas asalnya)
                let naikCount = 0
                for (let k = 5; k >= 1; k--) {
                    const ids = promotingByKelas[k]
                    if (ids.length > 0) {
                        await tx.siswa.updateMany({
                            where: { id: { in: ids } },
                            data: { kelas: k + 1 },
                        })
                        naikCount += ids.length
                    }
                }

                // 5. Catat RiwayatKelas untuk tahun ajaran baru (naik kelas + tinggal kelas; tidak termasuk pindah/alumni)
                if (targetHistoryRows.length > 0) {
                    await tx.riwayatKelas.createMany({
                        data: targetHistoryRows,
                        skipDuplicates: true,
                    })
                }

                // 6. Update tahun ajaran di master setting dan reset semester ke 1 (Ganjil)
                await tx.schoolSettings.upsert({
                    where: { id: "main" },
                    update: { tahunAjaran: cleanTargetYear, semesterAktif: 1 },
                    create: { id: "main", tahunAjaran: cleanTargetYear, semesterAktif: 1 },
                })

                const lulusCount = graduatingIds.length
                const tinggalCount = retainedStudents.length
                const pindahCount = leftIds.length

                const summaryParts = [
                    `${naikCount} siswa naik kelas`,
                    `${lulusCount} siswa lulus (alumni)`,
                ]
                if (tinggalCount > 0) summaryParts.push(`${tinggalCount} siswa tinggal kelas`)
                if (pindahCount > 0) summaryParts.push(`${pindahCount} siswa pindah/keluar`)

                const message = `Kenaikan kelas ${tahunAjaranSekarang} → ${cleanTargetYear} berhasil diproses: ${summaryParts.join(", ")}.`

                // 7. Catat ActivityLog lengkap dengan rollback snapshot
                if (userId) {
                    const logMetadata: KenaikanLogMetadata = {
                        fromYear: tahunAjaranSekarang,
                        toYear: cleanTargetYear,
                        previousSemesterAktif,
                        snapshot,
                        fromYearCreatedIds,
                        fromYearPriorRows,
                        rolledBack: false,
                        perKelasBefore,
                        tahunAjaranSekarang,
                        tahunAjaranBaru: cleanTargetYear,
                        summary: {
                            naik: naikCount,
                            lulus: lulusCount,
                            tinggal: tinggalCount,
                            pindah: pindahCount,
                        },
                    }
                    await tx.activityLog.create({
                        data: {
                            userId,
                            action: "KENAIKAN_KELAS",
                            details: message.slice(0, 500),
                            metadata: JSON.stringify(logMetadata),
                        },
                    })
                }

                return {
                    message,
                    lulus: lulusCount,
                    alumni: lulusCount,
                    naik: naikCount,
                    tinggal: tinggalCount,
                    pindah: pindahCount,
                    perKelasBefore,
                    tahunAjaranSebelumnya: tahunAjaranSekarang,
                    tahunAjaranBaru: cleanTargetYear,
                }
            },
            { timeout: 25000 }
        )
    },

    // Rollback Kenaikan Kelas dalam jendela 24 jam
    async rollbackKenaikanKelas(userId: string) {
        const cutoff = new Date(Date.now() - ROLLBACK_WINDOW_MS)
        const latestLog = await prisma.activityLog.findFirst({
            where: {
                action: "KENAIKAN_KELAS",
                createdAt: { gte: cutoff },
            },
            orderBy: { createdAt: "desc" },
        })

        if (!latestLog) {
            throw new Error("Tidak ada riwayat kenaikan kelas yang dapat dibatalkan (batas waktu 24 jam).")
        }

        const executedMs = latestLog.createdAt instanceof Date
            ? latestLog.createdAt.getTime()
            : new Date(latestLog.createdAt).getTime()
        if (Date.now() - executedMs > ROLLBACK_WINDOW_MS) {
            throw new Error("Tidak ada riwayat kenaikan kelas yang dapat dibatalkan (batas waktu 24 jam).")
        }

        const initialMeta = parseKenaikanMetadata(latestLog.metadata)
        if (!initialMeta || initialMeta.rolledBack) {
            throw new Error("Tidak ada riwayat kenaikan kelas yang dapat dibatalkan (batas waktu 24 jam).")
        }

        return prisma.$transaction(
            async (tx) => {
                // Serialize concurrent promotion / rollback requests with a transaction-scoped Postgres advisory lock
                if (typeof tx.$executeRaw === "function") {
                    await tx.$executeRaw`SELECT pg_advisory_xact_lock(74202601)`
                }

                // Re-read log inside transaction to guard against concurrent double-rollback
                const lockedLog =
                    typeof tx.activityLog?.findUnique === "function"
                        ? await tx.activityLog.findUnique({ where: { id: latestLog.id } })
                        : latestLog
                const meta = parseKenaikanMetadata(lockedLog?.metadata)
                if (!lockedLog || !meta || meta.rolledBack) {
                    throw new Error("Tidak ada riwayat kenaikan kelas yang dapat dibatalkan (batas waktu 24 jam).")
                }

                // Group snapshot entries by identical target state for fast bulk restoration
                const groups = new Map<
                    string,
                    { kelas: number; status: string; tahunLulus: string | null; ids: string[] }
                >()
                const allStudentIds: string[] = []
                for (const entry of meta.snapshot) {
                    allStudentIds.push(entry.id)
                    const key = `${entry.kelas}|${entry.status}|${entry.tahunLulus ?? ""}`
                    const existing = groups.get(key)
                    if (existing) {
                        existing.ids.push(entry.id)
                    } else {
                        groups.set(key, {
                            kelas: entry.kelas,
                            status: entry.status,
                            tahunLulus: entry.tahunLulus ?? null,
                            ids: [entry.id],
                        })
                    }
                }

                let restoredCount = 0
                for (const group of groups.values()) {
                    const updated = await tx.siswa.updateMany({
                        where: { id: { in: group.ids } },
                        data: {
                            kelas: group.kelas,
                            status: group.status,
                            tahunLulus: group.tahunLulus,
                        },
                    })
                    restoredCount += updated.count
                }

                // Hapus RiwayatKelas yang dibuat untuk toYear bagi siswa dalam snapshot
                if (allStudentIds.length > 0) {
                    await tx.riwayatKelas.deleteMany({
                        where: {
                            tahunAjaran: meta.toYear,
                            siswaId: { in: allStudentIds },
                        },
                    })
                }

                // Kembalikan/hapus RiwayatKelas fromYear yang dibuat atau dimutasi saat promosi agar promosi ulang tidak terbentur status alumni/nonaktif lama
                if (Array.isArray(meta.fromYearCreatedIds)) {
                    if (meta.fromYearCreatedIds.length > 0) {
                        await tx.riwayatKelas.deleteMany({
                            where: {
                                tahunAjaran: meta.fromYear,
                                siswaId: { in: meta.fromYearCreatedIds },
                            },
                        })
                    }
                    if (
                        Array.isArray(meta.fromYearPriorRows) &&
                        meta.fromYearPriorRows.length > 0 &&
                        typeof tx.riwayatKelas?.updateMany === "function"
                    ) {
                        const priorGroups = new Map<string, { kelas: number; status: string; ids: string[] }>()
                        for (const row of meta.fromYearPriorRows) {
                            const key = `${row.kelas}|${row.status}`
                            const g = priorGroups.get(key)
                            if (g) g.ids.push(row.siswaId)
                            else priorGroups.set(key, { kelas: row.kelas, status: row.status, ids: [row.siswaId] })
                        }
                        for (const g of priorGroups.values()) {
                            await tx.riwayatKelas.updateMany({
                                where: {
                                    tahunAjaran: meta.fromYear,
                                    siswaId: { in: g.ids },
                                },
                                data: { kelas: g.kelas, status: g.status },
                            })
                        }
                    }
                } else if (allStudentIds.length > 0 && typeof tx.riwayatKelas?.updateMany === "function") {
                    // Fallback untuk log promosi lama yang belum menyimpan fromYearCreatedIds
                    await tx.riwayatKelas.updateMany({
                        where: {
                            tahunAjaran: meta.fromYear,
                            siswaId: { in: allStudentIds },
                            status: { in: ["alumni", "nonaktif"] },
                        },
                        data: { status: "aktif" },
                    })
                }

                // Kembalikan SchoolSettings ke tahun ajaran & semester sebelumnya
                await tx.schoolSettings.upsert({
                    where: { id: "main" },
                    update: {
                        tahunAjaran: meta.fromYear,
                        semesterAktif: meta.previousSemesterAktif,
                    },
                    create: {
                        id: "main",
                        tahunAjaran: meta.fromYear,
                        semesterAktif: meta.previousSemesterAktif,
                    },
                })

                // Tandai log asli sudah di-rollback
                const updatedMeta: KenaikanLogMetadata = {
                    ...meta,
                    rolledBack: true,
                    rolledBackAt: new Date().toISOString(),
                }
                await tx.activityLog.update({
                    where: { id: lockedLog.id },
                    data: {
                        metadata: JSON.stringify(updatedMeta),
                    },
                })

                const message = `Kenaikan kelas ${meta.fromYear} → ${meta.toYear} berhasil dibatalkan. ${restoredCount} siswa dipulihkan ke tahun ajaran ${meta.fromYear}.`

                // Catat log baru untuk aksi rollback
                if (userId) {
                    await tx.activityLog.create({
                        data: {
                            userId,
                            action: "ROLLBACK_KENAIKAN_KELAS",
                            details: message.slice(0, 500),
                            metadata: JSON.stringify({
                                rolledBackLogId: lockedLog.id,
                                fromYear: meta.fromYear,
                                toYear: meta.toYear,
                                previousSemesterAktif: meta.previousSemesterAktif,
                                restoredCount,
                            }),
                        },
                    })
                }

                return {
                    message,
                    restoredCount,
                    restoredTahunAjaran: meta.fromYear,
                }
            },
            { timeout: 25000 }
        )
    },
}
