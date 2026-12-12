import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { rateLimitDistributed, getClientIp } from "@/lib/rateLimit"
import { hasActiveSession, validateProfilePhotoUrl, detectImageMimeFromBuffer, MAX_IMAGE_BYTES } from "@/lib/security"
import { getWIBDateParts, parseToUTCMidnight } from "@/lib/dateUtils"

const MAX_BACKUP_PAYLOAD_BYTES = 15 * 1024 * 1024 // 15 MB

function safeDateUTC(val: unknown): Date | null {
    if (!val) return null
    const d = parseToUTCMidnight(String(val))
    return Number.isNaN(d.getTime()) ? null : d
}

function safeFiniteNumber(val: unknown, fallback: number): number {
    if (val === null || val === undefined || val === "") return fallback
    const n = Number(val)
    return Number.isFinite(n) ? n : fallback
}

function safeNullableFiniteNumber(val: unknown): number | null {
    if (val === null || val === undefined || val === "") return null
    const n = Number(val)
    return Number.isFinite(n) ? n : null
}

function sanitizeRestoredSignatureDataUrl(val: unknown): string | null {
    if (!val || typeof val !== "string") return null
    const trimmed = val.trim()
    if (!trimmed) return null
    const match = trimmed.match(/^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/i)
    if (!match) return null
    const cleanBase64 = match[2].replace(/\s+/g, "")
    const buffer = Buffer.from(cleanBase64, "base64")
    if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) return null
    const detectedMime = detectImageMimeFromBuffer(buffer)
    if (!detectedMime) return null
    return `data:${detectedMime};base64,${cleanBase64}`
}

function sanitizeRestoredLogoUrl(val: unknown): string | null | undefined {
    if (val === undefined) return undefined
    if (val === null || val === "") return null
    if (typeof val !== "string") return undefined
    const trimmed = val.trim()
    if (!trimmed) return null
    if (/^\/logo\/[A-Za-z0-9._-]+\.(jpg|jpeg|png|webp|gif)$/i.test(trimmed) && !trimmed.includes("..")) {
        return trimmed
    }
    const checked = validateProfilePhotoUrl(trimmed)
    return checked.valid ? checked.normalized : undefined
}

// GET database statistics and info
export async function GET() {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }
        if (session.user.role !== "admin") {
            return NextResponse.json({ error: "Forbidden" }, { status: 403 })
        }

        // Get counts for operational & master tables
        const [
            siswaCount,
            absensiCount,
            nilaiCount,
            jurnalCount,
            bukuCount,
            asetCount,
            userCount,
            tujuanPembelajaranCount,
            peminjamanBukuCount,
            mutasiAsetCount,
            absensiGuruCount,
        ] = await Promise.all([
            prisma.siswa.count(),
            prisma.absensi.count(),
            prisma.nilai.count(),
            prisma.jurnal.count(),
            prisma.buku.count(),
            prisma.aset.count(),
            prisma.user.count(),
            prisma.tujuanPembelajaran?.count?.() ?? Promise.resolve(0),
            prisma.peminjamanBuku?.count?.() ?? Promise.resolve(0),
            prisma.mutasiAset?.count?.() ?? Promise.resolve(0),
            prisma.absensiGuru?.count?.() ?? Promise.resolve(0),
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
                user: userCount,
                tujuanPembelajaran: tujuanPembelajaranCount,
                peminjamanBuku: peminjamanBukuCount,
                mutasiAset: mutasiAsetCount,
                absensiGuru: absensiGuruCount,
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
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }
        if (session.user.role !== "admin") {
            return NextResponse.json({ error: "Forbidden" }, { status: 403 })
        }

        const ip = getClientIp(request)
        const limiter = await rateLimitDistributed(`db-maintenance:${session.user.id}`, 10, 60 * 1000)
        if (!limiter.success) {
            return NextResponse.json({
                error: "Terlalu banyak permintaan maintenance database. Silakan tunggu 1 menit.",
                reset: limiter.reset
            }, { status: 429 })
        }

        const contentLengthHeader = request.headers.get("content-length")
        if (contentLengthHeader) {
            const contentLength = Number(contentLengthHeader)
            if (Number.isFinite(contentLength) && contentLength > MAX_BACKUP_PAYLOAD_BYTES) {
                return NextResponse.json(
                    { error: "Ukuran payload backup melebihi batas maksimal 15 MB." },
                    { status: 413 }
                )
            }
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
                // Export all 20 models as comprehensive JSON backup (v3.0)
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
                    tujuanPembelajaran,
                    kalenderConfig,
                    kalenderEvent,
                    riwayatKelas,
                    jadwalPelajaran,
                    nilaiAuditLog,
                    absensiGuru,
                    peminjamanBuku,
                    mutasiAset,
                    activityLog,
                    users,
                ] = await Promise.all([
                    prisma.siswa?.findMany?.() ?? Promise.resolve([]),
                    prisma.absensi?.findMany?.() ?? Promise.resolve([]),
                    prisma.nilai?.findMany?.() ?? Promise.resolve([]),
                    prisma.jurnal?.findMany?.() ?? Promise.resolve([]),
                    prisma.buku?.findMany?.() ?? Promise.resolve([]),
                    prisma.aset?.findMany?.() ?? Promise.resolve([]),
                    prisma.waliKelas?.findMany?.() ?? Promise.resolve([]),
                    prisma.schoolSettings?.findFirst?.() ?? Promise.resolve(null),
                    prisma.mapelKelas?.findMany?.() ?? Promise.resolve([]),
                    prisma.tujuanPembelajaran?.findMany?.() ?? Promise.resolve([]),
                    prisma.kalenderConfig?.findMany?.() ?? Promise.resolve([]),
                    prisma.kalenderEvent?.findMany?.() ?? Promise.resolve([]),
                    prisma.riwayatKelas?.findMany?.() ?? Promise.resolve([]),
                    prisma.jadwalPelajaran?.findMany?.() ?? Promise.resolve([]),
                    prisma.nilaiAuditLog?.findMany?.() ?? Promise.resolve([]),
                    prisma.absensiGuru?.findMany?.() ?? Promise.resolve([]),
                    prisma.peminjamanBuku?.findMany?.() ?? Promise.resolve([]),
                    prisma.mutasiAset?.findMany?.() ?? Promise.resolve([]),
                    prisma.activityLog?.findMany?.({ orderBy: { createdAt: "desc" }, take: 5000 }) ?? Promise.resolve([]),
                    prisma.user?.findMany?.({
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
                    }) ?? Promise.resolve([]),
                ])

                const userIdToUsername: Record<string, string> = {}
                for (const u of users) {
                    if (u.id && u.username) {
                        userIdToUsername[u.id] = u.username
                    }
                }

                const exportedAbsensiGuru = absensiGuru.map((g) => ({
                    ...g,
                    username: userIdToUsername[g.userId] ?? null,
                }))
                const exportedNilaiAuditLog = nilaiAuditLog.map((l) => ({
                    ...l,
                    username: userIdToUsername[l.userId] ?? null,
                }))

                const backup = {
                    appName: `Administrasi Wali Kelas ${schoolSettings?.namaSekolah || "SDN 2 Nangerang"}`,
                    exportDate: new Date().toISOString(),
                    version: "3.0",
                    summary: {
                        totalSiswa: siswa.length,
                        totalAbsensi: absensi.length,
                        totalNilai: nilai.length,
                        totalJurnal: jurnal.length,
                        totalBuku: buku.length,
                        totalPeminjamanBuku: peminjamanBuku.length,
                        totalAset: aset.length,
                        totalMutasiAset: mutasiAset.length,
                        totalTujuanPembelajaran: tujuanPembelajaran.length,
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
                        peminjamanBuku,
                        aset,
                        mutasiAset,
                        waliKelas,
                        schoolSettings,
                        mapelKelas,
                        tujuanPembelajaran,
                        kalenderConfig,
                        kalenderEvent,
                        riwayatKelas,
                        jadwalPelajaran,
                        nilaiAuditLog: exportedNilaiAuditLog,
                        absensiGuru: exportedAbsensiGuru,
                        activityLog,
                        users,
                        userIdToUsername,
                    },
                }

                if (session.user?.id) {
                    await prisma.activityLog.create({
                        data: {
                            userId: session.user.id,
                            action: "EXPORT_BACKUP",
                            details: `Admin mengunduh backup database komprehensif v3.0 (20 tabel).`,
                            metadata: JSON.stringify(backup.summary),
                            ipAddress: ip,
                        },
                    })
                }

                return NextResponse.json(backup)
            }

            case "restore-backup": {
                const { backupPayload, dryRun, mode: rawMode, confirmPhrase } = body as {
                    backupPayload?: { version?: string; exportDate?: string; data?: Record<string, unknown> }
                    dryRun?: boolean
                    mode?: "merge" | "overwrite"
                    confirmPhrase?: string
                }

                if (!backupPayload || typeof backupPayload !== "object" || !backupPayload.data || typeof backupPayload.data !== "object") {
                    return NextResponse.json({ error: "Format file backup JSON tidak valid (objek 'data' tidak ditemukan)." }, { status: 400 })
                }

                // Server-side payload size guard (max 15 MB)
                const serializedSize = JSON.stringify(backupPayload).length
                if (serializedSize > MAX_BACKUP_PAYLOAD_BYTES) {
                    return NextResponse.json(
                        { error: "Ukuran payload backup melebihi batas maksimal 15 MB." },
                        { status: 413 }
                    )
                }

                const mode: "merge" | "overwrite" = rawMode === undefined ? "merge" : rawMode
                if (mode !== "merge" && mode !== "overwrite") {
                    return NextResponse.json(
                        { error: "Mode restore tidak valid. Gunakan 'merge' atau 'overwrite'." },
                        { status: 400 }
                    )
                }

                const d = backupPayload.data
                const arr = (k: string) => (Array.isArray(d[k]) ? (d[k] as Record<string, unknown>[]) : [])
                const siswaRows = arr("siswa")
                const waliRows = arr("waliKelas")
                const mapelRows = arr("mapelKelas")
                const tpRows = arr("tujuanPembelajaran")
                const kalConfigRows = arr("kalenderConfig")
                const kalEventRows = arr("kalenderEvent")
                const jadwalRows = arr("jadwalPelajaran")
                const bukuRows = arr("buku")
                const peminjamanRows = arr("peminjamanBuku")
                const asetRows = arr("aset")
                const mutasiAsetRows = arr("mutasiAset")
                const riwayatRows = arr("riwayatKelas")
                const absensiRows = arr("absensi")
                const nilaiRows = arr("nilai")
                const nilaiAuditRows = arr("nilaiAuditLog")
                const jurnalRows = arr("jurnal")
                const absensiGuruRows = arr("absensiGuru")
                const schoolRow = d.schoolSettings && typeof d.schoolSettings === "object" ? (d.schoolSettings as Record<string, unknown>) : null

                const preview = {
                    version: backupPayload.version || "unknown",
                    exportDate: backupPayload.exportDate || null,
                    mode,
                    counts: {
                        schoolSettings: schoolRow ? 1 : 0,
                        waliKelas: waliRows.length,
                        mapelKelas: mapelRows.length,
                        tujuanPembelajaran: tpRows.length,
                        siswa: siswaRows.length,
                        riwayatKelas: riwayatRows.length,
                        absensi: absensiRows.length,
                        nilai: nilaiRows.length,
                        nilaiAuditLog: nilaiAuditRows.length,
                        jurnal: jurnalRows.length,
                        jadwalPelajaran: jadwalRows.length,
                        kalenderConfig: kalConfigRows.length,
                        kalenderEvent: kalEventRows.length,
                        absensiGuru: absensiGuruRows.length,
                        buku: bukuRows.length,
                        peminjamanBuku: peminjamanRows.length,
                        aset: asetRows.length,
                        mutasiAset: mutasiAsetRows.length,
                    },
                }

                if (dryRun) {
                    return NextResponse.json({ success: true, dryRun: true, preview })
                }

                if (mode === "overwrite" && confirmPhrase !== "TIMPA DATA") {
                    return NextResponse.json(
                        { error: 'Konfirmasi tidak valid. Ketik tepat "TIMPA DATA" untuk menjalankan mode Timpa Penuh.' },
                        { status: 400 }
                    )
                }

                // Restore inside a transaction (never deletes or overwrites User credentials or ActivityLog)
                const restored = await prisma.$transaction(
                    async (tx) => {
                        let applied = 0

                        if (mode === "overwrite") {
                            // Clear ONLY operational tables in FK-safe child-first order (NEVER User or ActivityLog!)
                            await tx.mutasiAset?.deleteMany?.({})
                            await tx.peminjamanBuku?.deleteMany?.({})
                            await tx.nilaiAuditLog?.deleteMany?.({})
                            await tx.nilai?.deleteMany?.({})
                            await tx.absensi?.deleteMany?.({})
                            await tx.riwayatKelas?.deleteMany?.({})
                            await tx.jurnal?.deleteMany?.({})
                            await tx.jadwalPelajaran?.deleteMany?.({})
                            await tx.tujuanPembelajaran?.deleteMany?.({})
                            await tx.kalenderEvent?.deleteMany?.({})
                            await tx.kalenderConfig?.deleteMany?.({})
                            await tx.mapelKelas?.deleteMany?.({})
                            await tx.buku?.deleteMany?.({})
                            await tx.aset?.deleteMany?.({})
                            await tx.siswa?.deleteMany?.({})
                            await tx.waliKelas?.deleteMany?.({})
                            await tx.absensiGuru?.deleteMany?.({})
                        }

                        if (schoolRow && typeof schoolRow.namaSekolah === "string") {
                            const rawBf = safeFiniteNumber(schoolRow.bobotFormatif, -1)
                            const rawBsts = safeFiniteNumber(schoolRow.bobotSts, -1)
                            const rawBsas = safeFiniteNumber(schoolRow.bobotSas, -1)
                            const weightsValid =
                                Number.isInteger(rawBf) &&
                                Number.isInteger(rawBsts) &&
                                Number.isInteger(rawBsas) &&
                                rawBf >= 0 &&
                                rawBsts >= 0 &&
                                rawBsas >= 0 &&
                                rawBf + rawBsts + rawBsas === 100
                            const bobotFormatif = weightsValid ? rawBf : 60
                            const bobotSts = weightsValid ? rawBsts : 20
                            const bobotSas = weightsValid ? rawBsas : 20
                            const rawKkm = safeFiniteNumber(schoolRow.kkm, 70)
                            const validKkm = rawKkm >= 1 && rawKkm <= 100 ? Math.round(rawKkm) : 70
                            const validSemester = safeFiniteNumber(schoolRow.semesterAktif, 1) === 2 ? 2 : 1
                            const logoSekolahUrl = sanitizeRestoredLogoUrl(schoolRow.logoSekolahUrl)
                            const logoPemdaUrl = sanitizeRestoredLogoUrl(schoolRow.logoPemdaUrl)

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
                                    ...(logoSekolahUrl !== undefined ? { logoSekolahUrl } : {}),
                                    ...(logoPemdaUrl !== undefined ? { logoPemdaUrl } : {}),
                                    tahunAjaran: schoolRow.tahunAjaran ? String(schoolRow.tahunAjaran) : "2026/2027",
                                    semesterAktif: validSemester,
                                    kkm: validKkm,
                                    bobotFormatif,
                                    bobotSts,
                                    bobotSas,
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
                                    logoSekolahUrl: logoSekolahUrl ?? null,
                                    logoPemdaUrl: logoPemdaUrl ?? null,
                                    tahunAjaran: schoolRow.tahunAjaran ? String(schoolRow.tahunAjaran) : "2026/2027",
                                    semesterAktif: validSemester,
                                    kkm: validKkm,
                                    bobotFormatif,
                                    bobotSts,
                                    bobotSas,
                                },
                            })
                            applied++
                        }

                        if (waliRows.length > 0) {
                            for (const w of waliRows) {
                                const k = safeFiniteNumber(w.kelas, 0)
                                if (Number.isInteger(k) && k >= 1 && k <= 6 && typeof w.nama === "string") {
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
                                    .filter((m) => {
                                        const k = safeFiniteNumber(m.kelas, 0)
                                        return Number.isInteger(k) && k >= 1 && k <= 6 && Boolean(m.mapelCode) && Boolean(m.namaMapel)
                                    })
                                    .map((m) => {
                                        const kkmVal = safeNullableFiniteNumber(m.kkm)
                                        return {
                                            kelas: safeFiniteNumber(m.kelas, 1),
                                            mapelCode: String(m.mapelCode),
                                            namaMapel: String(m.namaMapel),
                                            kkm: kkmVal !== null && Number.isInteger(kkmVal) && kkmVal >= 1 && kkmVal <= 100 ? kkmVal : null,
                                        }
                                    }),
                                skipDuplicates: true,
                            })
                            applied += res.count
                        }

                        if (tpRows.length > 0 && tx.tujuanPembelajaran?.createMany) {
                            const validTp = tpRows
                                .filter((t) => {
                                    const k = safeFiniteNumber(t.kelas, 0)
                                    return Number.isInteger(k) && k >= 1 && k <= 6 && Boolean(t.mapel) && Boolean(t.kode) && Boolean(t.deskripsi)
                                })
                                .map((t) => ({
                                    ...(t.id ? { id: String(t.id) } : {}),
                                    kelas: safeFiniteNumber(t.kelas, 1),
                                    mapel: String(t.mapel),
                                    semester: safeFiniteNumber(t.semester, 1) === 2 ? 2 : 1,
                                    kode: String(t.kode),
                                    deskripsi: String(t.deskripsi),
                                }))
                            if (validTp.length > 0) {
                                const res = await tx.tujuanPembelajaran.createMany({
                                    data: validTp,
                                    skipDuplicates: true,
                                })
                                applied += res.count
                            }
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
                                        kelas: Math.trunc(safeFiniteNumber(s.kelas, 1)),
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
                            const validConfigs = kalConfigRows
                                .map((c) => {
                                    const s1m = safeDateUTC(c.semester1Mulai)
                                    const s1s = safeDateUTC(c.semester1Selesai)
                                    const s2m = safeDateUTC(c.semester2Mulai)
                                    const s2s = safeDateUTC(c.semester2Selesai)
                                    if (!c.tahunAjaran || !s1m || !s1s || !s2m || !s2s) return null
                                    return {
                                        tahunAjaran: String(c.tahunAjaran),
                                        semester1Mulai: s1m,
                                        semester1Selesai: s1s,
                                        semester2Mulai: s2m,
                                        semester2Selesai: s2s,
                                    }
                                })
                                .filter((x): x is NonNullable<typeof x> => x !== null)
                            if (validConfigs.length > 0) {
                                const res = await tx.kalenderConfig.createMany({
                                    data: validConfigs,
                                    skipDuplicates: true,
                                })
                                applied += res.count
                            }
                        }

                        if (kalEventRows.length > 0) {
                            const validEvents = kalEventRows
                                .map((e) => {
                                    const tm = safeDateUTC(e.tanggalMulai)
                                    if (!e.id || !e.tahunAjaran || !tm || !e.judul) return null
                                    return {
                                        id: String(e.id),
                                        tahunAjaran: String(e.tahunAjaran),
                                        semester: safeNullableFiniteNumber(e.semester),
                                        tanggalMulai: tm,
                                        tanggalSelesai: e.tanggalSelesai ? safeDateUTC(e.tanggalSelesai) : null,
                                        judul: String(e.judul),
                                        deskripsi: e.deskripsi ? String(e.deskripsi) : null,
                                        tipe: e.tipe ? String(e.tipe) : "event",
                                        isLibur: Boolean(e.isLibur),
                                    }
                                })
                                .filter((x): x is NonNullable<typeof x> => x !== null)
                            if (validEvents.length > 0) {
                                const res = await tx.kalenderEvent.createMany({
                                    data: validEvents,
                                    skipDuplicates: true,
                                })
                                applied += res.count
                            }
                        }

                        if (jadwalRows.length > 0) {
                            const res = await tx.jadwalPelajaran.createMany({
                                data: jadwalRows
                                    .filter((j) => {
                                        const k = safeFiniteNumber(j.kelas, 0)
                                        const jam = safeNullableFiniteNumber(j.jamKe)
                                        return Number.isInteger(k) && k >= 1 && k <= 6 && jam !== null && Boolean(j.hari) && Boolean(j.waktu) && Boolean(j.mapel)
                                    })
                                    .map((j) => ({
                                        kelas: Math.trunc(safeFiniteNumber(j.kelas, 1)),
                                        hari: String(j.hari),
                                        jamKe: Math.trunc(safeFiniteNumber(j.jamKe, 1)),
                                        waktu: String(j.waktu),
                                        mapel: String(j.mapel),
                                        guru: j.guru ? String(j.guru) : null,
                                        tahunAjaran: j.tahunAjaran ? String(j.tahunAjaran) : "2026/2027",
                                        semester: safeFiniteNumber(j.semester, 1) === 2 ? 2 : 1,
                                    })),
                                skipDuplicates: true,
                            })
                            applied += res.count
                        }

                        // Resolve actual DB Siswa IDs (handles NIS collisions where existing student kept its original DB ID)
                        const dbStudents = (await tx.siswa?.findMany?.({ select: { id: true, nis: true } })) ?? []
                        const validSiswaIdSet = new Set(dbStudents.map((s) => s.id))
                        const nisToDbId = new Map(dbStudents.map((s) => [s.nis, s.id]))
                        const backupIdToDbId = new Map<string, string>()
                        for (const s of siswaRows) {
                            if (!s.id) continue
                            const rawId = String(s.id)
                            if (validSiswaIdSet.has(rawId)) {
                                backupIdToDbId.set(rawId, rawId)
                            } else if (s.nis && nisToDbId.has(String(s.nis))) {
                                backupIdToDbId.set(rawId, nisToDbId.get(String(s.nis))!)
                            }
                        }
                        const resolveSiswaId = (rawId: unknown): string | null => {
                            if (!rawId) return null
                            const key = String(rawId)
                            if (backupIdToDbId.has(key)) return backupIdToDbId.get(key)!
                            if (validSiswaIdSet.has(key)) return key
                            return null
                        }

                        if (riwayatRows.length > 0) {
                            const validRiwayat = riwayatRows
                                .map((r) => {
                                    const siswaId = resolveSiswaId(r.siswaId)
                                    if (!siswaId || !r.tahunAjaran) return null
                                    return {
                                        siswaId,
                                        kelas: Math.trunc(safeFiniteNumber(r.kelas, 1)),
                                        tahunAjaran: String(r.tahunAjaran),
                                        status: r.status ? String(r.status) : "aktif",
                                    }
                                })
                                .filter((x): x is NonNullable<typeof x> => x !== null)
                            if (validRiwayat.length > 0) {
                                const res = await tx.riwayatKelas.createMany({
                                    data: validRiwayat,
                                    skipDuplicates: true,
                                })
                                applied += res.count
                            }
                        }

                        if (absensiRows.length > 0) {
                            const validAbsensi = absensiRows
                                .map((a) => {
                                    const siswaId = resolveSiswaId(a.siswaId)
                                    const tanggal = safeDateUTC(a.tanggal)
                                    if (!siswaId || !tanggal || !a.status) return null
                                    return {
                                        siswaId,
                                        kelas: Math.trunc(safeFiniteNumber(a.kelas, 1)),
                                        tanggal,
                                        status: String(a.status),
                                        tahunAjaran: a.tahunAjaran ? String(a.tahunAjaran) : "2026/2027",
                                        semester: safeFiniteNumber(a.semester, 1) === 2 ? 2 : 1,
                                    }
                                })
                                .filter((x): x is NonNullable<typeof x> => x !== null)
                            if (validAbsensi.length > 0) {
                                const res = await tx.absensi.createMany({
                                    data: validAbsensi,
                                    skipDuplicates: true,
                                })
                                applied += res.count
                            }
                        }

                        if (nilaiRows.length > 0) {
                            const validNilai = nilaiRows
                                .map((n) => {
                                    const siswaId = resolveSiswaId(n.siswaId)
                                    const num = safeNullableFiniteNumber(n.nilai)
                                    if (!siswaId || !n.mapel || !n.jenisNilai || num === null) return null
                                    return {
                                        siswaId,
                                        kelas: Math.trunc(safeFiniteNumber(n.kelas, 1)),
                                        tahunAjaran: n.tahunAjaran ? String(n.tahunAjaran) : "2026/2027",
                                        semester: safeFiniteNumber(n.semester, 1) === 2 ? 2 : 1,
                                        mapel: String(n.mapel),
                                        jenisNilai: String(n.jenisNilai),
                                        nilai: num,
                                    }
                                })
                                .filter((x): x is NonNullable<typeof x> => x !== null)
                            if (validNilai.length > 0) {
                                const res = await tx.nilai.createMany({
                                    data: validNilai,
                                    skipDuplicates: true,
                                })
                                applied += res.count
                            }
                        }

                        if (jurnalRows.length > 0) {
                            const validJurnal = jurnalRows
                                .map((j) => {
                                    const tanggal = safeDateUTC(j.tanggal)
                                    const kelasNum = safeFiniteNumber(j.kelas, 0)
                                    if (!j.id || kelasNum < 1 || kelasNum > 6 || !tanggal || !j.mapel || !j.materi) return null
                                    return {
                                        id: String(j.id),
                                        kelas: Math.trunc(kelasNum),
                                        tanggal,
                                        jamKe: String(j.jamKe || "1"),
                                        mapel: String(j.mapel),
                                        materi: String(j.materi),
                                        metode: String(j.metode || "-"),
                                        catatan: j.catatan ? String(j.catatan) : null,
                                        siswaAbsen: j.siswaAbsen ? String(j.siswaAbsen) : null,
                                        kategori: j.kategori ? String(j.kategori) : "KBM",
                                        jmlSakit: Math.max(0, Math.trunc(safeFiniteNumber(j.jmlSakit, 0))),
                                        jmlIzin: Math.max(0, Math.trunc(safeFiniteNumber(j.jmlIzin, 0))),
                                        jmlAlpha: Math.max(0, Math.trunc(safeFiniteNumber(j.jmlAlpha, 0))),
                                        jmlHadir: safeNullableFiniteNumber(j.jmlHadir),
                                        jmlTdkHadir: Math.max(0, Math.trunc(safeFiniteNumber(j.jmlTdkHadir, 0))),
                                        paraf: j.paraf ? String(j.paraf) : null,
                                        tahunAjaran: j.tahunAjaran ? String(j.tahunAjaran) : "2026/2027",
                                        semester: safeFiniteNumber(j.semester, 1) === 2 ? 2 : 1,
                                    }
                                })
                                .filter((x): x is NonNullable<typeof x> => x !== null)
                            if (validJurnal.length > 0) {
                                const res = await tx.jurnal.createMany({
                                    data: validJurnal,
                                    skipDuplicates: true,
                                })
                                applied += res.count
                            }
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
                                        tahunTerbit: safeNullableFiniteNumber(b.tahunTerbit),
                                        isbn: b.isbn ? String(b.isbn) : null,
                                        kategori: String(b.kategori || "Pelajaran"),
                                        kelas: safeNullableFiniteNumber(b.kelas),
                                        jumlahCopy: Math.max(1, Math.trunc(safeFiniteNumber(b.jumlahCopy, 1))),
                                        lokasi: b.lokasi ? String(b.lokasi) : null,
                                    })),
                                skipDuplicates: true,
                            })
                            applied += res.count
                        }

                        if (peminjamanRows.length > 0 && tx.peminjamanBuku?.createMany) {
                            const dbBuku = (await tx.buku?.findMany?.({ select: { id: true } })) ?? []
                            const validBukuIdSet = new Set(dbBuku.map((b) => b.id))
                            const validPeminjaman = peminjamanRows
                                .map((p) => {
                                    const bukuId = p.bukuId ? String(p.bukuId) : ""
                                    const tanggalPinjam = safeDateUTC(p.tanggalPinjam)
                                    const jatuhTempo = safeDateUTC(p.jatuhTempo)
                                    if (!bukuId || !validBukuIdSet.has(bukuId) || !p.namaPeminjam || !tanggalPinjam || !jatuhTempo) {
                                        return null
                                    }
                                    return {
                                        ...(p.id ? { id: String(p.id) } : {}),
                                        bukuId,
                                        siswaId: resolveSiswaId(p.siswaId),
                                        namaPeminjam: String(p.namaPeminjam),
                                        kelas: safeNullableFiniteNumber(p.kelas),
                                        tanggalPinjam,
                                        jatuhTempo,
                                        tanggalKembali: p.tanggalKembali ? safeDateUTC(p.tanggalKembali) : null,
                                        jumlah: Math.max(1, Math.trunc(safeFiniteNumber(p.jumlah, 1))),
                                        status: p.status ? String(p.status) : "dipinjam",
                                        denda: Math.max(0, safeFiniteNumber(p.denda, 0)),
                                        catatan: p.catatan ? String(p.catatan) : null,
                                    }
                                })
                                .filter((x): x is NonNullable<typeof x> => x !== null)
                            if (validPeminjaman.length > 0) {
                                const res = await tx.peminjamanBuku.createMany({
                                    data: validPeminjaman,
                                    skipDuplicates: true,
                                })
                                applied += res.count
                            }
                        }

                        if (asetRows.length > 0) {
                            const wibYear = getWIBDateParts().year
                            const res = await tx.aset.createMany({
                                data: asetRows
                                    .filter((a) => a.id && a.namaAset && a.kib)
                                    .map((a) => ({
                                        id: String(a.id),
                                        namaAset: String(a.namaAset),
                                        kodeBarang: a.kodeBarang ? String(a.kodeBarang) : null,
                                        nomorRegister: a.nomorRegister ? String(a.nomorRegister) : null,
                                        kib: String(a.kib),
                                        kategori: String(a.kategori || "Lainnya"),
                                        jumlah: Math.max(1, Math.trunc(safeFiniteNumber(a.jumlah, 1))),
                                        kondisi: String(a.kondisi || "Baik"),
                                        lokasi: a.lokasi ? String(a.lokasi) : null,
                                        tahunPerolehan: Math.trunc(safeFiniteNumber(a.tahunPerolehan, wibYear)),
                                        sumberDana: String(a.sumberDana || "BOS Reguler"),
                                        hargaPerolehan: Math.max(0, safeFiniteNumber(a.hargaPerolehan, 0)),
                                        nilaiPerUnit: safeNullableFiniteNumber(a.nilaiPerUnit),
                                        umurEkonomis: safeNullableFiniteNumber(a.umurEkonomis),
                                        statusAset: a.statusAset ? String(a.statusAset) : "aktif",
                                        buktiKepemilikan: a.buktiKepemilikan ? String(a.buktiKepemilikan) : null,
                                        tanggalBeli: a.tanggalBeli ? safeDateUTC(a.tanggalBeli) : null,
                                        keterangan: a.keterangan ? String(a.keterangan) : null,
                                    })),
                                skipDuplicates: true,
                            })
                            applied += res.count
                        }

                        // Resolve DB User IDs by exact CUID first, then fallback via username -> dbUser.id for disaster recovery
                        const backupUserIdToUsername = new Map<string, string>()
                        if (d.userIdToUsername && typeof d.userIdToUsername === "object" && !Array.isArray(d.userIdToUsername)) {
                            for (const [uid, uname] of Object.entries(d.userIdToUsername as Record<string, unknown>)) {
                                if (uid && typeof uname === "string" && uname.trim()) {
                                    backupUserIdToUsername.set(uid, uname.trim())
                                }
                            }
                        }
                        for (const u of arr("users")) {
                            if (u.id && typeof u.username === "string" && u.username.trim()) {
                                backupUserIdToUsername.set(String(u.id), u.username.trim())
                            }
                        }

                        let resolveUserId: (rawUserId: unknown, rawUsername?: unknown) => string | null = () => null
                        if (mutasiAsetRows.length > 0 || absensiGuruRows.length > 0 || nilaiAuditRows.length > 0) {
                            const dbUsers = (await tx.user?.findMany?.({ select: { id: true, username: true } })) ?? []
                            const validUserIdSet = new Set(dbUsers.map((u) => u.id))
                            const usernameToDbId = new Map<string, string>()
                            for (const u of dbUsers) {
                                if (u.username) usernameToDbId.set(u.username, u.id)
                            }
                            resolveUserId = (rawUserId: unknown, rawUsername?: unknown): string | null => {
                                const uidStr = rawUserId ? String(rawUserId) : ""
                                if (uidStr && validUserIdSet.has(uidStr)) {
                                    return uidStr
                                }
                                if (typeof rawUsername === "string" && rawUsername.trim() && usernameToDbId.has(rawUsername.trim())) {
                                    return usernameToDbId.get(rawUsername.trim())!
                                }
                                const mappedUsername = uidStr ? backupUserIdToUsername.get(uidStr) : undefined
                                if (mappedUsername && usernameToDbId.has(mappedUsername)) {
                                    return usernameToDbId.get(mappedUsername)!
                                }
                                return null
                            }
                        }

                        if (mutasiAsetRows.length > 0 && tx.mutasiAset?.createMany) {
                            const dbAset = (await tx.aset?.findMany?.({ select: { id: true } })) ?? []
                            const validAsetIdSet = new Set(dbAset.map((a) => a.id))
                            const validMutasi = mutasiAsetRows
                                .map((m) => {
                                    const asetId = m.asetId ? String(m.asetId) : ""
                                    const tanggal = safeDateUTC(m.tanggal)
                                    if (!asetId || !validAsetIdSet.has(asetId) || !m.jenis || !tanggal) return null
                                    return {
                                        ...(m.id ? { id: String(m.id) } : {}),
                                        asetId,
                                        jenis: String(m.jenis),
                                        tanggal,
                                        lokasiLama: m.lokasiLama ? String(m.lokasiLama) : null,
                                        lokasiBaru: m.lokasiBaru ? String(m.lokasiBaru) : null,
                                        kondisiLama: m.kondisiLama ? String(m.kondisiLama) : null,
                                        kondisiBaru: m.kondisiBaru ? String(m.kondisiBaru) : null,
                                        nomorBeritaAcara: m.nomorBeritaAcara ? String(m.nomorBeritaAcara) : null,
                                        keterangan: m.keterangan ? String(m.keterangan) : null,
                                        userId: resolveUserId(m.userId, m.username),
                                    }
                                })
                                .filter((x): x is NonNullable<typeof x> => x !== null)
                            if (validMutasi.length > 0) {
                                const res = await tx.mutasiAset.createMany({
                                    data: validMutasi,
                                    skipDuplicates: true,
                                })
                                applied += res.count
                            }
                        }

                        if (absensiGuruRows.length > 0 || nilaiAuditRows.length > 0) {
                            if (absensiGuruRows.length > 0 && tx.absensiGuru?.createMany) {
                                const validAbsensiGuru = absensiGuruRows
                                    .map((g) => {
                                        const userId = resolveUserId(g.userId, g.username)
                                        const tanggal = safeDateUTC(g.tanggal)
                                        if (!userId || !tanggal) return null
                                        return {
                                            ...(g.id ? { id: String(g.id) } : {}),
                                            userId,
                                            tanggal,
                                            status: g.status ? String(g.status) : "H",
                                            keterangan: g.keterangan ? String(g.keterangan) : null,
                                            waktuDatang: g.waktuDatang ? String(g.waktuDatang) : null,
                                            ttdDatang: sanitizeRestoredSignatureDataUrl(g.ttdDatang),
                                            waktuPulang: g.waktuPulang ? String(g.waktuPulang) : null,
                                            ttdPulang: sanitizeRestoredSignatureDataUrl(g.ttdPulang),
                                        }
                                    })
                                    .filter((x): x is NonNullable<typeof x> => x !== null)
                                if (validAbsensiGuru.length > 0) {
                                    const res = await tx.absensiGuru.createMany({
                                        data: validAbsensiGuru,
                                        skipDuplicates: true,
                                    })
                                    applied += res.count
                                }
                            }

                            if (nilaiAuditRows.length > 0 && tx.nilaiAuditLog?.createMany) {
                                const validAuditLogs = nilaiAuditRows
                                    .map((l) => {
                                        const userId = resolveUserId(l.userId, l.username)
                                        const siswaId = resolveSiswaId(l.siswaId)
                                        const nilaiBaru = safeNullableFiniteNumber(l.nilaiBaru)
                                        if (!userId || !siswaId || !l.mapel || !l.jenisNilai || nilaiBaru === null) {
                                            return null
                                        }
                                        const nilaiLama = safeNullableFiniteNumber(l.nilaiLama)
                                        return {
                                            ...(l.id ? { id: String(l.id) } : {}),
                                            userId,
                                            siswaId,
                                            kelas: Math.trunc(safeFiniteNumber(l.kelas, 1)),
                                            tahunAjaran: l.tahunAjaran ? String(l.tahunAjaran) : "2026/2027",
                                            semester: safeFiniteNumber(l.semester, 1) === 2 ? 2 : 1,
                                            mapel: String(l.mapel),
                                            jenisNilai: String(l.jenisNilai),
                                            nilaiLama,
                                            nilaiBaru,
                                            action: l.action ? String(l.action) : "UPDATE",
                                        }
                                    })
                                    .filter((x): x is NonNullable<typeof x> => x !== null)
                                if (validAuditLogs.length > 0) {
                                    const res = await tx.nilaiAuditLog.createMany({
                                        data: validAuditLogs,
                                        skipDuplicates: true,
                                    })
                                    applied += res.count
                                }
                            }
                        }

                        if (session.user?.id) {
                            await tx.activityLog.create({
                                data: {
                                    userId: session.user.id,
                                    action: "IMPORT_BACKUP",
                                    details:
                                        mode === "overwrite"
                                            ? `Admin memulihkan backup JSON (${applied} baris dipulihkan, mode Timpa Penuh / Disaster Recovery tanpa menghapus akun user).`
                                            : `Admin memulihkan backup JSON (${applied} baris baru/diperbarui, mode aman non-destruktif).`,
                                    metadata: JSON.stringify({ mode, counts: preview.counts }),
                                    ipAddress: ip,
                                },
                            })
                        }

                        return applied
                    },
                    { timeout: 60000 }
                )

                return NextResponse.json({
                    success: true,
                    mode,
                    restored,
                    message:
                        mode === "overwrite"
                            ? `Restore Timpa Penuh selesai (${restored} rekaman dipulihkan; akun user & log aktivitas tetap terlindungi).`
                            : `Restore selesai (${restored} rekaman baru/diperbarui dipulihkan tanpa menimpa akun user).`,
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
