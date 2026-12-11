import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { rateLimit, getClientIp } from "@/lib/rateLimit"

// GET database statistics and info
export async function GET() {
    try {
        const session = await getServerSession(authOptions)
        if (!session || session.user.role !== "admin") {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }

        // Get counts for all tables
        const [
            siswaCount,
            absensiCount,
            nilaiCount,
            jurnalCount,
            bukuCount,
            asetCount,
            userCount
        ] = await Promise.all([
            prisma.siswa.count(),
            prisma.absensi.count(),
            prisma.nilai.count(),
            prisma.jurnal.count(),
            prisma.buku.count(),
            prisma.aset.count(),
            prisma.user.count()
        ])

        // Get date ranges
        const oldestAbsensi = await prisma.absensi.findFirst({
            orderBy: { tanggal: 'asc' },
            select: { tanggal: true }
        })

        const newestAbsensi = await prisma.absensi.findFirst({
            orderBy: { tanggal: 'desc' },
            select: { tanggal: true }
        })

        return NextResponse.json({
            counts: {
                siswa: siswaCount,
                absensi: absensiCount,
                nilai: nilaiCount,
                jurnal: jurnalCount,
                buku: bukuCount,
                aset: asetCount,
                user: userCount
            },
            dateRanges: {
                absensi: {
                    oldest: oldestAbsensi?.tanggal || null,
                    newest: newestAbsensi?.tanggal || null
                }
            }
        })
    } catch (error) {
        console.error("Error fetching database info:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}

// POST - Perform database maintenance operations
export async function POST(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        if (!session) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }
        if (session.user.role !== "admin") {
            return NextResponse.json({ error: "Forbidden" }, { status: 403 })
        }

        const ip = getClientIp(request)
        const limiter = rateLimit(`db-maintenance:${session.user.id}`, { intervalMs: 60 * 1000, maxRequests: 10 })
        if (!limiter.success) {
            return NextResponse.json({
                error: "Terlalu banyak permintaan maintenance database. Silakan tunggu 1 menit.",
                reset: limiter.reset
            }, { status: 429 })
        }

        const body = await request.json()
        const { action, options } = body

        switch (action) {
            case "reset-absensi": {
                const deleted = await prisma.$transaction(async (tx) => {
                    const res = await tx.absensi.deleteMany({})
                    await tx.activityLog.create({
                        data: {
                            userId: session.user.id,
                            action: "RESET_ABSENSI",
                            details: `Menghapus seluruh ${res.count} data absensi siswa`,
                            ipAddress: ip,
                        }
                    })
                    return res
                })
                return NextResponse.json({
                    success: true,
                    message: `${deleted.count} data absensi berhasil dihapus`
                })
            }

            case "reset-absensi-year": {
                const yearNum = parseInt(String(options?.year || ""), 10)
                if (Number.isNaN(yearNum) || yearNum < 2000 || yearNum > 2100) {
                    return NextResponse.json({ error: "Tahun tidak valid (2000-2100)" }, { status: 400 })
                }

                const startDate = new Date(Date.UTC(yearNum, 0, 1, 0, 0, 0, 0))
                const endDate = new Date(Date.UTC(yearNum, 11, 31, 23, 59, 59, 999))

                const deleted = await prisma.$transaction(async (tx) => {
                    const res = await tx.absensi.deleteMany({
                        where: {
                            tanggal: {
                                gte: startDate,
                                lte: endDate
                            }
                        }
                    })
                    await tx.activityLog.create({
                        data: {
                            userId: session.user.id,
                            action: "RESET_ABSENSI",
                            details: `Menghapus ${res.count} data absensi tahun ${yearNum}`,
                            ipAddress: ip,
                        }
                    })
                    return res
                })
                return NextResponse.json({
                    success: true,
                    message: `${deleted.count} data absensi tahun ${yearNum} berhasil dihapus`
                })
            }

            case "reset-nilai": {
                const deleted = await prisma.$transaction(async (tx) => {
                    const res = await tx.nilai.deleteMany({})
                    await tx.activityLog.create({
                        data: {
                            userId: session.user.id,
                            action: "RESET_NILAI",
                            details: `Menghapus seluruh ${res.count} data nilai siswa`,
                            ipAddress: ip,
                        }
                    })
                    return res
                })
                return NextResponse.json({
                    success: true,
                    message: `${deleted.count} data nilai berhasil dihapus`
                })
            }

            case "reset-jurnal": {
                const deleted = await prisma.$transaction(async (tx) => {
                    const res = await tx.jurnal.deleteMany({})
                    await tx.activityLog.create({
                        data: {
                            userId: session.user.id,
                            action: "RESET_JURNAL",
                            details: `Menghapus seluruh ${res.count} data jurnal mengajar`,
                            ipAddress: ip,
                        }
                    })
                    return res
                })
                return NextResponse.json({
                    success: true,
                    message: `${deleted.count} data jurnal berhasil dihapus`
                })
            }

            case "export-backup": {
                // Export all 17 models as comprehensive JSON backup (v2.1)
                const [
                    siswa,
                    absensi,
                    nilai,
                    jurnal,
                    buku,
                    aset,
                    waliKelas,
                    schoolSettings,
                    mapelKelas,
                    kalenderConfig,
                    kalenderEvent,
                    riwayatKelas,
                    jadwalPelajaran,
                    nilaiAuditLog,
                    absensiGuru,
                    activityLog,
                    users,
                ] = await Promise.all([
                    prisma.siswa.findMany(),
                    prisma.absensi.findMany(),
                    prisma.nilai.findMany(),
                    prisma.jurnal.findMany(),
                    prisma.buku.findMany(),
                    prisma.aset.findMany(),
                    prisma.waliKelas.findMany(),
                    prisma.schoolSettings.findFirst(),
                    prisma.mapelKelas.findMany(),
                    prisma.kalenderConfig.findMany(),
                    prisma.kalenderEvent.findMany(),
                    prisma.riwayatKelas.findMany(),
                    prisma.jadwalPelajaran.findMany(),
                    prisma.nilaiAuditLog.findMany(),
                    prisma.absensiGuru.findMany(),
                    prisma.activityLog.findMany({ orderBy: { createdAt: "desc" }, take: 5000 }),
                    prisma.user.findMany({
                        select: {
                            id: true,
                            username: true,
                            name: true,
                            nip: true,
                            role: true,
                            kelas: true,
                            mapelDiampu: true,
                            isActive: true,
                            createdAt: true,
                        },
                    }),
                ])

                const backup = {
                    appName: `Administrasi Wali Kelas ${schoolSettings?.namaSekolah || "SDN 2 Nangerang"}`,
                    exportDate: new Date().toISOString(),
                    version: "2.1",
                    summary: {
                        totalSiswa: siswa.length,
                        totalAbsensi: absensi.length,
                        totalNilai: nilai.length,
                        totalJurnal: jurnal.length,
                        totalBuku: buku.length,
                        totalAset: aset.length,
                        totalKalenderEvent: kalenderEvent.length,
                        totalRiwayatKelas: riwayatKelas.length,
                        totalJadwal: jadwalPelajaran.length,
                        totalAuditNilai: nilaiAuditLog.length,
                        totalAbsensiGuru: absensiGuru.length,
                        totalActivityLog: activityLog.length,
                        totalUser: users.length,
                    },
                    data: {
                        siswa,
                        absensi,
                        nilai,
                        jurnal,
                        buku,
                        aset,
                        waliKelas,
                        schoolSettings,
                        mapelKelas,
                        kalenderConfig,
                        kalenderEvent,
                        riwayatKelas,
                        jadwalPelajaran,
                        nilaiAuditLog,
                        absensiGuru,
                        activityLog,
                        users,
                    },
                }

                if (session.user?.id) {
                    await prisma.activityLog.create({
                        data: {
                            userId: session.user.id,
                            action: "EXPORT_BACKUP",
                            details: `Admin mengunduh backup database komprehensif v2.1 (17 tabel).`,
                            metadata: JSON.stringify(backup.summary),
                        },
                    })
                }

                return NextResponse.json(backup)
            }

            case "restore-backup": {
                const { backupPayload, dryRun } = body as {
                    backupPayload?: { version?: string; exportDate?: string; data?: Record<string, unknown> }
                    dryRun?: boolean
                }

                if (!backupPayload || typeof backupPayload !== "object" || !backupPayload.data || typeof backupPayload.data !== "object") {
                    return NextResponse.json({ error: "Format file backup JSON tidak valid (objek 'data' tidak ditemukan)." }, { status: 400 })
                }

                const d = backupPayload.data
                const arr = (k: string) => (Array.isArray(d[k]) ? (d[k] as Record<string, unknown>[]) : [])
                const siswaRows = arr("siswa")
                const waliRows = arr("waliKelas")
                const mapelRows = arr("mapelKelas")
                const kalConfigRows = arr("kalenderConfig")
                const kalEventRows = arr("kalenderEvent")
                const jadwalRows = arr("jadwalPelajaran")
                const bukuRows = arr("buku")
                const asetRows = arr("aset")
                const riwayatRows = arr("riwayatKelas")
                const absensiRows = arr("absensi")
                const nilaiRows = arr("nilai")
                const jurnalRows = arr("jurnal")
                const schoolRow = d.schoolSettings && typeof d.schoolSettings === "object" ? (d.schoolSettings as Record<string, unknown>) : null

                const preview = {
                    version: backupPayload.version || "unknown",
                    exportDate: backupPayload.exportDate || null,
                    counts: {
                        schoolSettings: schoolRow ? 1 : 0,
                        waliKelas: waliRows.length,
                        mapelKelas: mapelRows.length,
                        siswa: siswaRows.length,
                        riwayatKelas: riwayatRows.length,
                        absensi: absensiRows.length,
                        nilai: nilaiRows.length,
                        jurnal: jurnalRows.length,
                        jadwalPelajaran: jadwalRows.length,
                        kalenderConfig: kalConfigRows.length,
                        kalenderEvent: kalEventRows.length,
                        buku: bukuRows.length,
                        aset: asetRows.length,
                    },
                }

                if (dryRun) {
                    return NextResponse.json({ success: true, dryRun: true, preview })
                }

                // Safe non-destructive merge/skipDuplicates restore inside a transaction (never touches User credentials)
                const restored = await prisma.$transaction(
                    async (tx) => {
                        let applied = 0

                        if (schoolRow && typeof schoolRow.namaSekolah === "string") {
                            await tx.schoolSettings.upsert({
                                where: { id: "main" },
                                update: {
                                    namaSekolah: String(schoolRow.namaSekolah),
                                    npsn: schoolRow.npsn ? String(schoolRow.npsn) : undefined,
                                    alamatSekolah: schoolRow.alamatSekolah ? String(schoolRow.alamatSekolah) : undefined,
                                    kabupaten: schoolRow.kabupaten ? String(schoolRow.kabupaten) : undefined,
                                    kecamatan: schoolRow.kecamatan ? String(schoolRow.kecamatan) : undefined,
                                    kepalaSekolah: schoolRow.kepalaSekolah ? String(schoolRow.kepalaSekolah) : null,
                                    nipKepsek: schoolRow.nipKepsek ? String(schoolRow.nipKepsek) : null,
                                    tahunAjaran: schoolRow.tahunAjaran ? String(schoolRow.tahunAjaran) : "2026/2027",
                                    semesterAktif: Number(schoolRow.semesterAktif) === 2 ? 2 : 1,
                                    kkm: Number(schoolRow.kkm) >= 1 && Number(schoolRow.kkm) <= 100 ? Number(schoolRow.kkm) : 70,
                                },
                                create: {
                                    id: "main",
                                    namaSekolah: String(schoolRow.namaSekolah),
                                    npsn: schoolRow.npsn ? String(schoolRow.npsn) : null,
                                    alamatSekolah: schoolRow.alamatSekolah ? String(schoolRow.alamatSekolah) : undefined,
                                    kabupaten: schoolRow.kabupaten ? String(schoolRow.kabupaten) : undefined,
                                    kecamatan: schoolRow.kecamatan ? String(schoolRow.kecamatan) : undefined,
                                    kepalaSekolah: schoolRow.kepalaSekolah ? String(schoolRow.kepalaSekolah) : null,
                                    nipKepsek: schoolRow.nipKepsek ? String(schoolRow.nipKepsek) : null,
                                    tahunAjaran: schoolRow.tahunAjaran ? String(schoolRow.tahunAjaran) : "2026/2027",
                                    semesterAktif: Number(schoolRow.semesterAktif) === 2 ? 2 : 1,
                                    kkm: Number(schoolRow.kkm) >= 1 && Number(schoolRow.kkm) <= 100 ? Number(schoolRow.kkm) : 70,
                                },
                            })
                            applied++
                        }

                        if (waliRows.length > 0) {
                            for (const w of waliRows) {
                                const k = Number(w.kelas)
                                if (k >= 1 && k <= 6 && typeof w.nama === "string") {
                                    await tx.waliKelas.upsert({
                                        where: { kelas: k },
                                        update: { nama: w.nama, nip: w.nip ? String(w.nip) : null },
                                        create: { kelas: k, nama: w.nama, nip: w.nip ? String(w.nip) : null },
                                    })
                                    applied++
                                }
                            }
                        }

                        if (mapelRows.length > 0) {
                            const res = await tx.mapelKelas.createMany({
                                data: mapelRows
                                    .filter((m) => Number(m.kelas) >= 1 && Number(m.kelas) <= 6 && m.mapelCode && m.namaMapel)
                                    .map((m) => ({
                                        kelas: Number(m.kelas),
                                        mapelCode: String(m.mapelCode),
                                        namaMapel: String(m.namaMapel),
                                    })),
                                skipDuplicates: true,
                            })
                            applied += res.count
                        }

                        if (siswaRows.length > 0) {
                            const res = await tx.siswa.createMany({
                                data: siswaRows
                                    .filter((s) => s.id && s.nis && s.nama)
                                    .map((s) => ({
                                        id: String(s.id),
                                        nis: String(s.nis),
                                        nama: String(s.nama),
                                        jenisKelamin: String(s.jenisKelamin || "L"),
                                        kelas: Number(s.kelas ?? 1),
                                        alamat: s.alamat ? String(s.alamat) : null,
                                        namaOrtu: s.namaOrtu ? String(s.namaOrtu) : null,
                                        noHp: s.noHp ? String(s.noHp) : null,
                                        status: s.status ? String(s.status) : "aktif",
                                        tahunLulus: s.tahunLulus ? String(s.tahunLulus) : null,
                                    })),
                                skipDuplicates: true,
                            })
                            applied += res.count
                        }

                        if (kalConfigRows.length > 0) {
                            const res = await tx.kalenderConfig.createMany({
                                data: kalConfigRows
                                    .filter((c) => c.tahunAjaran && c.semester1Mulai && c.semester1Selesai && c.semester2Mulai && c.semester2Selesai)
                                    .map((c) => ({
                                        tahunAjaran: String(c.tahunAjaran),
                                        semester1Mulai: new Date(String(c.semester1Mulai)),
                                        semester1Selesai: new Date(String(c.semester1Selesai)),
                                        semester2Mulai: new Date(String(c.semester2Mulai)),
                                        semester2Selesai: new Date(String(c.semester2Selesai)),
                                    })),
                                skipDuplicates: true,
                            })
                            applied += res.count
                        }

                        if (kalEventRows.length > 0) {
                            const res = await tx.kalenderEvent.createMany({
                                data: kalEventRows
                                    .filter((e) => e.id && e.tahunAjaran && e.tanggalMulai && e.judul)
                                    .map((e) => ({
                                        id: String(e.id),
                                        tahunAjaran: String(e.tahunAjaran),
                                        semester: e.semester ? Number(e.semester) : null,
                                        tanggalMulai: new Date(String(e.tanggalMulai)),
                                        tanggalSelesai: e.tanggalSelesai ? new Date(String(e.tanggalSelesai)) : null,
                                        judul: String(e.judul),
                                        deskripsi: e.deskripsi ? String(e.deskripsi) : null,
                                        tipe: e.tipe ? String(e.tipe) : "event",
                                        isLibur: Boolean(e.isLibur),
                                    })),
                                skipDuplicates: true,
                            })
                            applied += res.count
                        }

                        if (jadwalRows.length > 0) {
                            const res = await tx.jadwalPelajaran.createMany({
                                data: jadwalRows
                                    .filter((j) => j.kelas && j.hari && j.jamKe !== undefined && j.waktu && j.mapel)
                                    .map((j) => ({
                                        kelas: Number(j.kelas),
                                        hari: String(j.hari),
                                        jamKe: Number(j.jamKe),
                                        waktu: String(j.waktu),
                                        mapel: String(j.mapel),
                                        guru: j.guru ? String(j.guru) : null,
                                        semester: Number(j.semester || 1),
                                    })),
                                skipDuplicates: true,
                            })
                            applied += res.count
                        }

                        if (riwayatRows.length > 0) {
                            const res = await tx.riwayatKelas.createMany({
                                data: riwayatRows
                                    .filter((r) => r.siswaId && r.tahunAjaran)
                                    .map((r) => ({
                                        siswaId: String(r.siswaId),
                                        kelas: Number(r.kelas ?? 1),
                                        tahunAjaran: String(r.tahunAjaran),
                                        status: r.status ? String(r.status) : "aktif",
                                    })),
                                skipDuplicates: true,
                            })
                            applied += res.count
                        }

                        if (absensiRows.length > 0) {
                            const res = await tx.absensi.createMany({
                                data: absensiRows
                                    .filter((a) => a.siswaId && a.tanggal && a.status)
                                    .map((a) => ({
                                        siswaId: String(a.siswaId),
                                        kelas: Number(a.kelas ?? 1),
                                        tanggal: new Date(String(a.tanggal)),
                                        status: String(a.status),
                                        tahunAjaran: a.tahunAjaran ? String(a.tahunAjaran) : "2026/2027",
                                        semester: Number(a.semester || 1),
                                    })),
                                skipDuplicates: true,
                            })
                            applied += res.count
                        }

                        if (nilaiRows.length > 0) {
                            const res = await tx.nilai.createMany({
                                data: nilaiRows
                                    .filter((n) => n.siswaId && n.mapel && n.jenisNilai && n.nilai !== undefined)
                                    .map((n) => ({
                                        siswaId: String(n.siswaId),
                                        kelas: Number(n.kelas ?? 1),
                                        tahunAjaran: n.tahunAjaran ? String(n.tahunAjaran) : "2026/2027",
                                        semester: Number(n.semester || 1),
                                        mapel: String(n.mapel),
                                        jenisNilai: String(n.jenisNilai),
                                        nilai: Number(n.nilai),
                                    })),
                                skipDuplicates: true,
                            })
                            applied += res.count
                        }

                        if (jurnalRows.length > 0) {
                            const res = await tx.jurnal.createMany({
                                data: jurnalRows
                                    .filter((j) => j.id && j.kelas && j.tanggal && j.mapel && j.materi)
                                    .map((j) => ({
                                        id: String(j.id),
                                        kelas: Number(j.kelas),
                                        tanggal: new Date(String(j.tanggal)),
                                        jamKe: String(j.jamKe || "1"),
                                        mapel: String(j.mapel),
                                        materi: String(j.materi),
                                        metode: String(j.metode || "-"),
                                        catatan: j.catatan ? String(j.catatan) : null,
                                        siswaAbsen: j.siswaAbsen ? String(j.siswaAbsen) : null,
                                        kategori: j.kategori ? String(j.kategori) : "KBM",
                                        jmlSakit: Number(j.jmlSakit ?? 0),
                                        jmlIzin: Number(j.jmlIzin ?? 0),
                                        jmlAlpha: Number(j.jmlAlpha ?? 0),
                                        jmlHadir: j.jmlHadir !== null && j.jmlHadir !== undefined ? Number(j.jmlHadir) : null,
                                        jmlTdkHadir: Number(j.jmlTdkHadir ?? 0),
                                        paraf: j.paraf ? String(j.paraf) : null,
                                        tahunAjaran: j.tahunAjaran ? String(j.tahunAjaran) : "2026/2027",
                                        semester: Number(j.semester || 1),
                                    })),
                                skipDuplicates: true,
                            })
                            applied += res.count
                        }

                        if (bukuRows.length > 0) {
                            const res = await tx.buku.createMany({
                                data: bukuRows
                                    .filter((b) => b.id && b.judul && b.penulis)
                                    .map((b) => ({
                                        id: String(b.id),
                                        judul: String(b.judul),
                                        penulis: String(b.penulis),
                                        penerbit: b.penerbit ? String(b.penerbit) : null,
                                        tahunTerbit: b.tahunTerbit ? Number(b.tahunTerbit) : null,
                                        isbn: b.isbn ? String(b.isbn) : null,
                                        kategori: String(b.kategori || "Pelajaran"),
                                        kelas: b.kelas ? Number(b.kelas) : null,
                                        jumlahCopy: Number(b.jumlahCopy || 1),
                                        lokasi: b.lokasi ? String(b.lokasi) : null,
                                    })),
                                skipDuplicates: true,
                            })
                            applied += res.count
                        }

                        if (asetRows.length > 0) {
                            const res = await tx.aset.createMany({
                                data: asetRows
                                    .filter((a) => a.id && a.namaAset && a.kib)
                                    .map((a) => ({
                                        id: String(a.id),
                                        namaAset: String(a.namaAset),
                                        kib: String(a.kib),
                                        kategori: String(a.kategori || "Lainnya"),
                                        jumlah: Number(a.jumlah || 1),
                                        kondisi: String(a.kondisi || "Baik"),
                                        lokasi: a.lokasi ? String(a.lokasi) : null,
                                        tahunPerolehan: Number(a.tahunPerolehan || new Date().getFullYear()),
                                        sumberDana: String(a.sumberDana || "BOS Reguler"),
                                        hargaPerolehan: Number(a.hargaPerolehan || 0),
                                        nilaiPerUnit: a.nilaiPerUnit !== null && a.nilaiPerUnit !== undefined ? Number(a.nilaiPerUnit) : null,
                                        buktiKepemilikan: a.buktiKepemilikan ? String(a.buktiKepemilikan) : null,
                                        tanggalBeli: a.tanggalBeli ? new Date(String(a.tanggalBeli)) : null,
                                        keterangan: a.keterangan ? String(a.keterangan) : null,
                                    })),
                                skipDuplicates: true,
                            })
                            applied += res.count
                        }

                        if (session.user?.id) {
                            await tx.activityLog.create({
                                data: {
                                    userId: session.user.id,
                                    action: "IMPORT_BACKUP",
                                    details: `Admin memulihkan backup JSON (${applied} baris baru/diperbarui, mode aman non-destruktif).`,
                                    metadata: JSON.stringify(preview.counts),
                                },
                            })
                        }

                        return applied
                    },
                    { timeout: 30000 }
                )

                return NextResponse.json({
                    success: true,
                    restored,
                    message: `Restore selesai (${restored} rekaman baru/diperbarui dipulihkan tanpa menimpa akun user).`,
                })
            }

            case "naik-kelas": {
                return NextResponse.json({
                    success: false,
                    error: "Aksi ini telah dinonaktifkan demi keamanan data. Silakan gunakan menu resmi Kenaikan Kelas untuk pengarsipan alumni yang aman."
                }, { status: 400 })
            }

            case "clean-duplicate-users": {
                // Disabled automatic name-based deletion to protect against cascade-wiping
                // legitimate users (AbsensiGuru, NilaiAuditLog, ActivityLog).
                return NextResponse.json(
                    {
                        success: false,
                        error: "Penghapusan otomatis akun berdasarkan nama dinonaktifkan untuk melindungi riwayat absensi & audit log. Kelola akun duplikat secara manual di menu Manajemen Akun."
                    },
                    { status: 400 }
                )
            }

            default:
                return NextResponse.json({ error: "Invalid action" }, { status: 400 })
        }
    } catch (error) {
        console.error("Error performing database maintenance:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}
