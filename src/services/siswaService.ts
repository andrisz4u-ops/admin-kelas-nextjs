import { prisma } from "@/lib/prisma"
import { Prisma } from "@prisma/client"
import { getDefaultAcademicYear, hitungTahunAjaranBaru } from "@/lib/academicYear"

export { hitungTahunAjaranBaru }

export const siswaService = {
    // Ambil daftar siswa dengan filter kelas, status, search, dan pagination
    async getSiswaList(params: {
        kelas?: number
        status?: string
        tahunLulus?: string
        search?: string
        page?: number
        limit?: number
    }) {
        const { kelas, status = "aktif", tahunLulus, search, page, limit } = params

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

    // Proses Kenaikan Kelas & Riwayat Kelas Snapshot (idempotent + bulk optimized)
    async prosesKenaikanKelas(tahunAjaranBaru: string, userId?: string) {
        const cleanTargetYear = String(tahunAjaranBaru || "").trim()
        if (!/^\d{4}\/\d{4}$/.test(cleanTargetYear)) {
            throw new Error("Format tahun ajaran baru harus YYYY/YYYY (contoh: 2026/2027).")
        }

        return prisma.$transaction(
            async (tx) => {
                // Read schoolSettings inside transaction to avoid race condition
                const settings = await tx.schoolSettings.findFirst()
                const tahunAjaranSekarang = settings?.tahunAjaran || getDefaultAcademicYear()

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

                const countsBefore = await tx.siswa.groupBy({
                    by: ["kelas"],
                    where: { status: "aktif" },
                    _count: { id: true },
                    orderBy: { kelas: "asc" },
                })
                const perKelasBefore: Record<number, number> = {}
                for (const c of countsBefore) {
                    perKelasBefore[c.kelas] = c._count.id
                }

                // 1. Bulk snapshot RiwayatKelas sebelum kenaikan (status tetap "aktif" untuk histori tahun tsb)
                const currentActiveStudents = await tx.siswa.findMany({
                    where: { status: "aktif" },
                    select: { id: true, kelas: true },
                })
                if (currentActiveStudents.length > 0) {
                    await tx.riwayatKelas.createMany({
                        data: currentActiveStudents.map((s) => ({
                            siswaId: s.id,
                            tahunAjaran: tahunAjaranSekarang,
                            kelas: s.kelas,
                            status: s.kelas === 6 ? "alumni" : "aktif",
                        })),
                        skipDuplicates: true,
                    })
                }

                // 2. Arsipkan siswa kelas 6 menjadi alumni
                const alumni = await tx.siswa.updateMany({
                    where: { kelas: 6, status: "aktif" },
                    data: {
                        status: "alumni",
                        kelas: 0,
                        tahunLulus: tahunAjaranSekarang,
                    },
                })

                // 3. Naikkan kelas 5 -> 6, 4 -> 5, 3 -> 4, 2 -> 3, 1 -> 2
                await tx.siswa.updateMany({ where: { kelas: 5, status: "aktif" }, data: { kelas: 6 } })
                await tx.siswa.updateMany({ where: { kelas: 4, status: "aktif" }, data: { kelas: 5 } })
                await tx.siswa.updateMany({ where: { kelas: 3, status: "aktif" }, data: { kelas: 4 } })
                await tx.siswa.updateMany({ where: { kelas: 2, status: "aktif" }, data: { kelas: 3 } })
                await tx.siswa.updateMany({ where: { kelas: 1, status: "aktif" }, data: { kelas: 2 } })

                // 4. Bulk catat RiwayatKelas untuk tahun ajaran baru
                const newlyPromotedStudents = await tx.siswa.findMany({
                    where: { status: "aktif" },
                    select: { id: true, kelas: true },
                })
                if (newlyPromotedStudents.length > 0) {
                    await tx.riwayatKelas.createMany({
                        data: newlyPromotedStudents.map((s) => ({
                            siswaId: s.id,
                            tahunAjaran: cleanTargetYear,
                            kelas: s.kelas,
                            status: "aktif",
                        })),
                        skipDuplicates: true,
                    })
                }

                // 5. Update tahun ajaran di master setting dan reset semester ke 1 (Ganjil)
                await tx.schoolSettings.upsert({
                    where: { id: "main" },
                    update: { tahunAjaran: cleanTargetYear, semesterAktif: 1 },
                    create: { id: "main", tahunAjaran: cleanTargetYear, semesterAktif: 1 },
                })

                // 6. Catat ActivityLog
                if (userId) {
                    await tx.activityLog.create({
                        data: {
                            userId,
                            action: "KENAIKAN_KELAS",
                            details: `Proses kenaikan kelas ${tahunAjaranSekarang} → ${cleanTargetYear}. ${alumni.count} siswa diarsipkan ke alumni.`,
                            metadata: JSON.stringify({ perKelasBefore, tahunAjaranSekarang, tahunAjaranBaru: cleanTargetYear }),
                        },
                    })
                }

                return {
                    alumni: alumni.count,
                    perKelasBefore,
                    tahunAjaranSebelumnya: tahunAjaranSekarang,
                    tahunAjaranBaru: cleanTargetYear,
                }
            },
            { timeout: 20000 }
        )
    },
}
