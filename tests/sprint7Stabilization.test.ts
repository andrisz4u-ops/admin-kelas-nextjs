import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { NextRequest } from "next/server"
import ExcelJS from "exceljs"

const { mockGetServerSession, mockPrisma } = vi.hoisted(() => ({
    mockGetServerSession: vi.fn(),
    mockPrisma: {
        absensiGuru: {
            findMany: vi.fn(),
            upsert: vi.fn(),
        },
        user: {
            findMany: vi.fn(),
        },
        siswa: {
            findMany: vi.fn(),
            findUnique: vi.fn(),
            groupBy: vi.fn(),
            count: vi.fn(),
        },
        riwayatKelas: {
            findMany: vi.fn(),
        },
        nilai: {
            findMany: vi.fn(),
            groupBy: vi.fn(),
        },
        nilaiAuditLog: {
            findMany: vi.fn(),
        },
        absensi: {
            findMany: vi.fn(),
            deleteMany: vi.fn(),
            upsert: vi.fn(),
        },
        jurnal: {
            findUnique: vi.fn(),
            update: vi.fn(),
            updateMany: vi.fn(),
            groupBy: vi.fn(),
        },
        kalenderEvent: {
            findMany: vi.fn(),
        },
        kalenderConfig: {
            findUnique: vi.fn(),
        },
        schoolSettings: {
            findFirst: vi.fn(),
        },
        activityLog: {
            findMany: vi.fn(),
            count: vi.fn(),
            create: vi.fn(),
            deleteMany: vi.fn(),
        },
        aset: {
            findMany: vi.fn(),
            createMany: vi.fn(),
        },
        buku: {
            findMany: vi.fn(),
            createMany: vi.fn(),
        },
        $transaction: vi.fn(),
    },
}))

vi.mock("next-auth", () => ({
    getServerSession: (...args: unknown[]) => mockGetServerSession(...args),
}))

vi.mock("@/lib/auth", () => ({
    authOptions: {},
}))

vi.mock("@/lib/prisma", () => ({
    prisma: mockPrisma,
}))

import { GET as getAbsensiGuru, POST as postAbsensiGuru } from "../src/app/api/absensi-guru/route"
import { GET as getRekapNilai } from "../src/app/api/rekap/nilai/route"
import { GET as getAnalyticsNilai } from "../src/app/api/analytics/nilai/route"
import { GET as getNilai } from "../src/app/api/nilai/route"
import { GET as getNilaiHistory } from "../src/app/api/nilai/history/route"
import { GET as getSiswa } from "../src/app/api/siswa/route"
import { GET as getSiswaById } from "../src/app/api/siswa/[id]/route"
import { GET as getPrincipalOverview } from "../src/app/api/principal/overview/route"
import { DELETE as deleteAbsensi } from "../src/app/api/absensi/route"
import { absensiService } from "../src/services/absensiService"
import { PUT as putJurnal } from "../src/app/api/jurnal/[id]/route"
import { POST as exportJurnal } from "../src/app/api/jurnal/export/route"
import { GET as getActivityLog, DELETE as deleteActivityLog } from "../src/app/api/activity-log/route"
import { GET as getSpecialAccounts } from "../src/app/api/settings/special-accounts/route"
import { GET as exportAset } from "../src/app/api/aset/export/route"
import { POST as importAset } from "../src/app/api/aset/import/route"
import { POST as importBuku } from "../src/app/api/buku/import/route"
import { getMapelShortLabel } from "../src/lib/mapelConfig"

describe("Sprint 7 Stabilization Suite", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mockPrisma.schoolSettings.findFirst.mockResolvedValue({
            id: "main",
            namaSekolah: "SDN 2 Nangerang",
            tahunAjaran: "2026/2027",
            semesterAktif: 1,
            kkm: 75,
        })
        mockPrisma.activityLog.create.mockResolvedValue({ id: "log-1" })
    })

    afterEach(() => {
        vi.useRealTimers()
    })

    describe("1. Absensi Guru payload optimization & validation", () => {
        it("GET /api/absensi-guru?bulan= selects metadata and omits ttdDatang/ttdPulang blobs", async () => {
            mockGetServerSession.mockResolvedValueOnce({ user: { id: "u-admin", role: "admin" } })
            mockPrisma.absensiGuru.findMany.mockResolvedValueOnce([
                {
                    id: "ag-1",
                    userId: "u-g1",
                    tanggal: new Date(Date.UTC(2026, 9, 1)),
                    status: "H",
                    keterangan: null,
                    waktuDatang: "07:05",
                    waktuPulang: "14:00",
                    user: { name: "Guru Satu", nip: "19900101", role: "guru" },
                },
            ])

            const req = new NextRequest("http://localhost:3000/api/absensi-guru?bulan=2026-10")
            const res = await getAbsensiGuru(req)
            expect(res.status).toBe(200)

            const callArg = mockPrisma.absensiGuru.findMany.mock.calls[0][0]
            expect(callArg.select).toBeDefined()
            expect(callArg.select.ttdDatang).toBeUndefined()
            expect(callArg.select.ttdPulang).toBeUndefined()
            expect(callArg.select.user).toEqual({
                select: { name: true, nip: true, role: true },
            })

            const body = await res.json()
            expect(body[0].ttdDatang).toBeUndefined()
            expect(body[0].ttdPulang).toBeUndefined()
        })

        it("POST /api/absensi-guru rejects unknown or inactive userId with 400", async () => {
            mockGetServerSession.mockResolvedValueOnce({ user: { id: "u-admin", role: "admin" } })
            mockPrisma.user.findMany.mockResolvedValueOnce([])

            const req = new NextRequest("http://localhost:3000/api/absensi-guru", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    tanggal: "2026-10-01",
                    attendance: [{ userId: "non-existent-user", status: "H" }],
                }),
            })
            const res = await postAbsensiGuru(req)
            expect(res.status).toBe(400)
            expect(mockPrisma.$transaction).not.toHaveBeenCalled()
        })
    })

    describe("2. guru_mapel Isolation (Rekap Nilai, Analytics, Nilai, History, Siswa PII)", () => {
        it("GET /api/rekap/nilai computes overallAverage strictly from guru_mapel mapelDiampu", async () => {
            mockGetServerSession.mockResolvedValueOnce({
                user: { id: "u-pai", role: "guru_mapel", kelas: null, mapelDiampu: "PAI" },
            })
            mockPrisma.riwayatKelas.findMany.mockResolvedValueOnce([])
            mockPrisma.siswa.findMany.mockResolvedValueOnce([{ id: "s1", nis: "1001", nama: "Budi" }])
            mockPrisma.nilai.findMany.mockResolvedValueOnce([
                { siswaId: "s1", mapel: "PAI", jenisNilai: "UH1", nilai: 90 },
                { siswaId: "s1", mapel: "Matematika", jenisNilai: "UH1", nilai: 40 }, // Must be excluded!
                { siswaId: "s1", mapel: "Bahasa Indonesia", jenisNilai: "UH1", nilai: 50 }, // Must be excluded!
            ])

            const req = new NextRequest("http://localhost:3000/api/rekap/nilai?kelas=5&semester=1&tahunAjaran=2026/2027")
            const res = await getRekapNilai(req)
            expect(res.status).toBe(200)
            const body = await res.json()

            expect(body.recap[0].overallAverage).toBe(90)
            expect(Object.keys(body.recap[0].mapelAverages)).toEqual(["PAI"])
            expect(body.recap[0].nilaiByMapel["Matematika"]).toBeUndefined()
            expect(body.meta.mapelList).toEqual(["PAI"])
        })

        it("GET /api/analytics/nilai isolates guru_mapel, builds non-inverted buckets for KKM >= 80, and excludes < KKM from topStudents", async () => {
            mockGetServerSession.mockResolvedValueOnce({
                user: { id: "u-pai", role: "guru_mapel", kelas: null, mapelDiampu: "PAI" },
            })
            mockPrisma.schoolSettings.findFirst.mockResolvedValueOnce({
                id: "main",
                tahunAjaran: "2026/2027",
                semesterAktif: 1,
                kkm: 85,
            })
            mockPrisma.riwayatKelas.findMany.mockResolvedValueOnce([])
            mockPrisma.siswa.findMany.mockResolvedValueOnce([
                { id: "s1", nis: "1", nama: "Ani" },
                { id: "s2", nis: "2", nama: "Budi" },
            ])
            mockPrisma.nilai.findMany.mockResolvedValueOnce([
                { siswaId: "s1", mapel: "PAI", jenisNilai: "UH1", nilai: 92 },
                { siswaId: "s2", mapel: "PAI", jenisNilai: "UH1", nilai: 78 }, // < KKM 85
                { siswaId: "s2", mapel: "Matematika", jenisNilai: "UH1", nilai: 100 }, // Excluded for guru_mapel PAI
            ])

            const req = new NextRequest("http://localhost:3000/api/analytics/nilai?kelas=5&semester=1")
            const res = await getAnalyticsNilai(req)
            expect(res.status).toBe(200)
            const body = await res.json()

            expect(body.subjects).toEqual(["PAI"])
            expect(body.topStudents.map((s: { nama: string }) => s.nama)).toEqual(["Ani"])
            expect(body.bottomStudents.map((s: { nama: string }) => s.nama)).toEqual(["Budi"])
            // Ensure no distribution bucket has inverted min > max
            expect(Array.isArray(body.distributionBuckets)).toBe(true)
            for (const b of body.distributionBuckets) {
                expect(b.min).toBeLessThanOrEqual(b.max)
            }
            expect(body.distributionBuckets.some((b: { key: string }) => b.key === "average")).toBe(false)
        })

        it("GET /api/nilai and GET /api/nilai/history enforce guru_mapel subject isolation", async () => {
            mockGetServerSession.mockResolvedValueOnce({
                user: { id: "u-pai", role: "guru_mapel", kelas: null, mapelDiampu: "PAI" },
            })
            const nilaiRes = await getNilai(
                new NextRequest("http://localhost:3000/api/nilai?kelas=5&mapel=Matematika&jenisNilai=UH1&semester=1")
            )
            expect(nilaiRes.status).toBe(403)

            mockGetServerSession.mockResolvedValueOnce({
                user: { id: "u-pai", role: "guru_mapel", kelas: null, mapelDiampu: "PAI" },
            })
            mockPrisma.nilaiAuditLog.findMany.mockResolvedValueOnce([
                { id: "l1", mapel: "PAI", nilaiBaru: 88 },
                { id: "l2", mapel: "Matematika", nilaiBaru: 70 },
            ])
            const histRes = await getNilaiHistory(new NextRequest("http://localhost:3000/api/nilai/history?kelas=5"))
            expect(histRes.status).toBe(200)
            const histBody = await histRes.json()
            expect(histBody).toHaveLength(1)
            expect(histBody[0].mapel).toBe("PAI")
        })

        it("GET /api/siswa and GET /api/siswa/[id] strip alamat, namaOrtu, noHp for guru_mapel", async () => {
            const fullStudent = {
                id: "s1",
                nis: "1001",
                nama: "Budi",
                jenisKelamin: "L",
                kelas: 5,
                status: "aktif",
                alamat: "Jl. Rahasia No. 1",
                namaOrtu: "Pak Rahasia",
                noHp: "081234567890",
            }
            mockGetServerSession.mockResolvedValueOnce({
                user: { id: "u-pai", role: "guru_mapel", kelas: null, mapelDiampu: "PAI" },
            })
            mockPrisma.siswa.findMany.mockResolvedValueOnce([fullStudent])

            const listRes = await getSiswa(new NextRequest("http://localhost:3000/api/siswa?kelas=5"))
            expect(listRes.status).toBe(200)
            const listBody = await listRes.json()
            expect(listBody[0].nama).toBe("Budi")
            expect(listBody[0].alamat).toBeUndefined()
            expect(listBody[0].namaOrtu).toBeUndefined()
            expect(listBody[0].noHp).toBeUndefined()

            mockGetServerSession.mockResolvedValueOnce({
                user: { id: "u-pai", role: "guru_mapel", kelas: null, mapelDiampu: "PAI" },
            })
            mockPrisma.siswa.findUnique.mockResolvedValueOnce(fullStudent)
            const detailRes = await getSiswaById(new NextRequest("http://localhost:3000/api/siswa/s1"), {
                params: Promise.resolve({ id: "s1" }),
            })
            expect(detailRes.status).toBe(200)
            const detailBody = await detailRes.json()
            expect(detailBody.alamat).toBeUndefined()
            expect(detailBody.namaOrtu).toBeUndefined()
            expect(detailBody.noHp).toBeUndefined()
        })
    })

    describe("3. Principal Overview Holiday Suppression & Equal-Weighted Grade Avg", () => {
        it("suppresses unmarked-attendance false alarm on weekend (Saturday/Sunday) and active holiday", async () => {
            // Saturday 2026-10-03 10:00 WIB (03:00 UTC)
            vi.useFakeTimers()
            vi.setSystemTime(new Date("2026-10-03T03:00:00.000Z"))

            mockGetServerSession.mockResolvedValueOnce({ user: { id: "u-ks", role: "kepsek" } })
            mockPrisma.siswa.groupBy.mockResolvedValueOnce([{ kelas: 5, _count: { id: 25 } }])
            mockPrisma.absensi.findMany.mockResolvedValueOnce([])
            mockPrisma.jurnal.groupBy.mockResolvedValueOnce([{ kelas: 5, _count: { id: 8 } }])
            mockPrisma.nilai.groupBy.mockResolvedValueOnce([
                { kelas: 5, mapel: "Matematika", _avg: { nilai: 80 } },
                { kelas: 5, mapel: "Bahasa Indonesia", _avg: { nilai: 90 } },
            ])
            mockPrisma.kalenderEvent.findMany.mockResolvedValueOnce([])

            const weekendRes = await getPrincipalOverview()
            expect(weekendRes.status).toBe(200)
            const weekendBody = await weekendRes.json()
            expect(weekendBody.isHoliday).toBe(true)
            expect(weekendBody.overview.isHoliday).toBe(true)
            expect(weekendBody.holidayReason).toContain("Sabtu")
            expect(weekendBody.warnings.unmarkedClasses).toEqual([])
            // Equal-weighted per-subject average: (80 + 90) / 2 = 85
            expect(weekendBody.classSummary.find((c: { kelas: number }) => c.kelas === 5).rataRataNilai).toBe(85)

            // Weekday matching active KalenderEvent with isLibur: true (Wednesday 2026-10-07)
            vi.setSystemTime(new Date("2026-10-07T03:00:00.000Z"))
            mockGetServerSession.mockResolvedValueOnce({ user: { id: "u-ks", role: "kepsek" } })
            mockPrisma.siswa.groupBy.mockResolvedValueOnce([{ kelas: 5, _count: { id: 25 } }])
            mockPrisma.absensi.findMany.mockResolvedValueOnce([])
            mockPrisma.jurnal.groupBy.mockResolvedValueOnce([])
            mockPrisma.nilai.groupBy.mockResolvedValueOnce([])
            mockPrisma.kalenderEvent.findMany.mockResolvedValueOnce([
                {
                    judul: "Libur Maulid Nabi",
                    tanggalMulai: new Date(Date.UTC(2026, 9, 7)),
                    tanggalSelesai: null,
                    isLibur: true,
                    tipe: "holiday",
                },
            ])

            const holidayRes = await getPrincipalOverview()
            expect(holidayRes.status).toBe(200)
            const holidayBody = await holidayRes.json()
            expect(holidayBody.isHoliday).toBe(true)
            expect(holidayBody.holidayReason).toBe("Libur Maulid Nabi")
            expect(holidayBody.warnings.unmarkedClasses).toEqual([])
        })
    })

    describe("4. Absensi DELETE & Auto-Sync Jurnal Hadir Count", () => {
        it("DELETE /api/absensi clears date for own homeroom guru & admin and blocks wrong class (403)", async () => {
            mockGetServerSession.mockResolvedValueOnce({ user: { id: "u-g5", role: "guru", kelas: 5 } })
            const wrongClassRes = await deleteAbsensi(
                new NextRequest("http://localhost:3000/api/absensi?kelas=2&tanggal=2026-10-03", { method: "DELETE" })
            )
            expect(wrongClassRes.status).toBe(403)
            expect(mockPrisma.absensi.deleteMany).not.toHaveBeenCalled()

            mockGetServerSession.mockResolvedValueOnce({ user: { id: "u-g5", role: "guru", kelas: 5 } })
            mockPrisma.absensi.deleteMany.mockResolvedValueOnce({ count: 24 })
            const okRes = await deleteAbsensi(
                new NextRequest("http://localhost:3000/api/absensi?kelas=5&tanggal=2026-10-03", { method: "DELETE" })
            )
            expect(okRes.status).toBe(200)
            const okBody = await okRes.json()
            expect(okBody.deleted).toBe(24)
            expect(mockPrisma.activityLog.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: expect.objectContaining({ action: "DELETE", userId: "u-g5" }),
                })
            )
        })

        it("absensiService.saveBatchAbsensi counts jmlHadir strictly from status='H' records (does not falsify unmarked students)", async () => {
            mockPrisma.$transaction.mockResolvedValueOnce([])
            mockPrisma.absensi.findMany.mockResolvedValueOnce([
                { status: "H", siswa: { nama: "Ani" } },
                { status: "S", siswa: { nama: "Budi" } },
            ])
            mockPrisma.jurnal.updateMany.mockResolvedValueOnce({ count: 1 })

            await absensiService.saveBatchAbsensi({
                targetKelas: 5,
                entries: [
                    { siswaId: "s1", status: "H", tanggal: "2026-10-05" },
                    { siswaId: "s2", status: "S", tanggal: "2026-10-05" },
                ],
            })

            expect(mockPrisma.jurnal.updateMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: expect.objectContaining({
                        jmlHadir: 1,
                        jmlSakit: 1,
                        jmlTdkHadir: 1,
                    }),
                })
            )
        })

        it("absensiService.getRekapAbsensi includes hasRecordedAttendance=false when no attendance exists", async () => {
            mockPrisma.kalenderConfig.findUnique.mockResolvedValueOnce(null)
            mockPrisma.riwayatKelas.findMany.mockResolvedValueOnce([])
            mockPrisma.siswa.findMany.mockResolvedValueOnce([{ id: "s1", nis: "1", nama: "Ani", namaOrtu: null, noHp: null }])
            mockPrisma.absensi.findMany.mockResolvedValueOnce([])
            mockPrisma.kalenderEvent.findMany.mockResolvedValueOnce([])

            const res = await absensiService.getRekapAbsensi({
                kelas: 5,
                type: "month",
                month: 9,
                year: 2026,
                semester: 1,
                tahunAjaranParam: "2026/2027",
            })
            expect(res.meta.hasRecordedAttendance).toBe(false)
        })
    })

    describe("5. Jurnal Supervision Paraf, Date Recalculation & Blank Export Paraf", () => {
        it("PUT /api/jurnal/[id] allows kepsek paraf-only update and blocks content edit (403)", async () => {
            mockGetServerSession.mockResolvedValueOnce({ user: { id: "u-ks", role: "kepsek" } })
            mockPrisma.jurnal.findUnique.mockResolvedValueOnce({
                id: "j1",
                kelas: 5,
                mapel: "Matematika",
                materi: "Pecahan",
            })
            mockPrisma.jurnal.update.mockResolvedValueOnce({ id: "j1", paraf: "✓ Kepsek" })

            const parafReq = new NextRequest("http://localhost:3000/api/jurnal/j1", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ paraf: "✓ Kepsek" }),
            })
            const parafRes = await putJurnal(parafReq, { params: Promise.resolve({ id: "j1" }) })
            expect(parafRes.status).toBe(200)
            expect(mockPrisma.jurnal.update).toHaveBeenCalledWith({
                where: { id: "j1" },
                data: { paraf: "✓ Kepsek" },
            })

            mockGetServerSession.mockResolvedValueOnce({ user: { id: "u-ks", role: "kepsek" } })
            const contentEditReq = new NextRequest("http://localhost:3000/api/jurnal/j1", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ paraf: "✓", materi: "Materi Diubah Kepsek" }),
            })
            const contentEditRes = await putJurnal(contentEditReq, { params: Promise.resolve({ id: "j1" }) })
            expect(contentEditRes.status).toBe(403)
        })

        it("PUT /api/jurnal/[id] recalculates tahunAjaran and semester when tanggal changes", async () => {
            mockGetServerSession.mockResolvedValueOnce({ user: { id: "u-admin", role: "admin" } })
            mockPrisma.jurnal.findUnique.mockResolvedValueOnce({
                id: "j2",
                kelas: 5,
                tanggal: new Date(Date.UTC(2026, 9, 1)),
                jamKe: "1-2",
                mapel: "Matematika",
                materi: "Pecahan",
                metode: "Ceramah",
                catatan: null,
                siswaAbsen: null,
                kategori: "KBM",
                jmlSakit: 0,
                jmlIzin: 0,
                jmlAlpha: 0,
                jmlHadir: 20,
                jmlTdkHadir: 0,
                paraf: null,
            })
            mockPrisma.jurnal.update.mockImplementationOnce(async ({ data }: { data: Record<string, unknown> }) => data)

            const req = new NextRequest("http://localhost:3000/api/jurnal/j2", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ tanggal: "2027-02-10" }),
            })
            const res = await putJurnal(req, { params: Promise.resolve({ id: "j2" }) })
            expect(res.status).toBe(200)
            const body = await res.json()
            expect(body.tahunAjaran).toBe("2026/2027")
            expect(body.semester).toBe(2)
        })

        it("POST /api/jurnal/export leaves unverified paraf cell blank instead of fake checkmark", async () => {
            mockGetServerSession.mockResolvedValueOnce({ user: { id: "u-g5", role: "guru", kelas: 5, name: "Guru 5" } })
            const req = new NextRequest("http://localhost:3000/api/jurnal/export", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    printMode: "HARIAN",
                    kelas: 5,
                    currentDate: "2026-10-05",
                    totalSiswa: 25,
                    printItems: [
                        { tanggal: "2026-10-05", jamKe: "1-2", mapel: "Matematika", materi: "Pecahan", jmlHadir: 25, paraf: null },
                    ],
                }),
            })
            const res = await exportJurnal(req)
            expect(res.status).toBe(200)
            const wb = new ExcelJS.Workbook()
            await wb.xlsx.load(Buffer.from(await res.arrayBuffer()) as unknown as ArrayBuffer)
            const ws = wb.worksheets[0]
            expect(ws.getRow(11).getCell(11).value || "").toBe("")
        })
    })

    describe("6. Activity Log Filters, Search & Clear Audit + Special Accounts Avatar", () => {
        it("GET /api/activity-log maps BACKUP to include IMPORT_BACKUP & RESTORE_BACKUP and searches across user.name", async () => {
            mockGetServerSession.mockResolvedValue({ user: { id: "u-admin", role: "admin" } })
            mockPrisma.activityLog.findMany.mockResolvedValue([])
            mockPrisma.activityLog.count.mockResolvedValue(0)

            const req = new NextRequest("http://localhost:3000/api/activity-log?action=BACKUP&search=Andris")
            const res = await getActivityLog(req)
            expect(res.status).toBe(200)

            expect(mockPrisma.activityLog.findMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: expect.objectContaining({
                        action: { in: ["BACKUP", "EXPORT_BACKUP", "IMPORT_BACKUP", "RESTORE_BACKUP"] },
                        OR: expect.arrayContaining([
                            { details: { contains: "Andris", mode: "insensitive" } },
                            { ipAddress: { contains: "Andris", mode: "insensitive" } },
                            { user: { name: { contains: "Andris", mode: "insensitive" } } },
                            { user: { username: { contains: "Andris", mode: "insensitive" } } },
                        ]),
                    }),
                })
            )
        })

        it("DELETE /api/activity-log writes a fresh CLEAR_LOGS audit record", async () => {
            mockGetServerSession.mockResolvedValueOnce({ user: { id: "u-admin", role: "admin" } })
            mockPrisma.activityLog.deleteMany.mockResolvedValueOnce({ count: 12 })

            const req = new NextRequest("http://localhost:3000/api/activity-log?daysOld=30", { method: "DELETE" })
            const res = await deleteActivityLog(req)
            expect(res.status).toBe(200)
            expect(mockPrisma.activityLog.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: expect.objectContaining({ action: "CLEAR_LOGS", userId: "u-admin" }),
                })
            )
        })

        it("GET /api/settings/special-accounts replaces raw base64 fotoProfilUrl with /api/avatar URL", async () => {
            mockGetServerSession.mockResolvedValueOnce({ user: { id: "u-admin", role: "admin" } })
            mockPrisma.user.findMany.mockResolvedValueOnce([
                {
                    id: "u-ks",
                    name: "Kepala Sekolah",
                    username: "kepsek",
                    role: "kepsek",
                    mapelDiampu: null,
                    nip: "1970",
                    isActive: true,
                    fotoProfilUrl: "data:image/png;base64,iVBORw0KGgo=",
                },
            ])
            const res = await getSpecialAccounts()
            expect(res.status).toBe(200)
            const body = await res.json()
            expect(body[0].fotoProfilUrl).toBe("/api/avatar?userId=u-ks")
        })
    })

    describe("7. Aset Export Total Nilai Alignment & Mapel Short Codes", () => {
        it("GET /api/aset/export aligns Total Nilai column mathematically with TOTAL footer", async () => {
            mockGetServerSession.mockResolvedValueOnce({ user: { id: "u-admin", role: "admin" } })
            mockPrisma.aset.findMany.mockResolvedValueOnce([
                {
                    id: "a1",
                    namaAset: "Meja Siswa",
                    kib: "B",
                    kategori: "Perabot",
                    jumlah: 10,
                    kondisi: "Baik",
                    lokasi: "Kelas 5",
                    tahunPerolehan: 2025,
                    sumberDana: "BOS Reguler",
                    hargaPerolehan: 250000,
                    nilaiPerUnit: 250000,
                    tanggalBeli: new Date(Date.UTC(2025, 0, 15)),
                    buktiKepemilikan: "INV-01",
                    keterangan: "-",
                },
            ])

            const res = await exportAset()
            expect(res.status).toBe(200)
            const wb = new ExcelJS.Workbook()
            await wb.xlsx.load(Buffer.from(await res.arrayBuffer()) as unknown as ArrayBuffer)
            const ws = wb.getWorksheet("Rekap Semua KIB")!

            // Row 8 is header, Row 9 is item 1, Row 10 is TOTAL
            expect(ws.getRow(8).getCell(10).value).toBe("Harga Satuan")
            expect(ws.getRow(8).getCell(11).value).toBe("Total Nilai")
            expect(ws.getRow(9).getCell(10).value).toBe(250000)
            expect(ws.getRow(9).getCell(11).value).toBe(2500000)
            expect(ws.getRow(10).getCell(3).value).toBe("TOTAL")
            expect(ws.getRow(10).getCell(5).value).toBe(10)
            expect(ws.getRow(10).getCell(11).value).toBe(2500000)
        })

        it("getMapelShortLabel returns distinct codes BIN, BING, BSUN", () => {
            expect(getMapelShortLabel("Bahasa Indonesia")).toBe("BIN")
            expect(getMapelShortLabel("B.Inggris")).toBe("BING")
            expect(getMapelShortLabel("Bahasa Inggris")).toBe("BING")
            expect(getMapelShortLabel("Bahasa Sunda")).toBe("BSUN")
        })

        it("POST /api/aset/import detects header below kop rows, skips TOTAL/signature rows, and deduplicates", async () => {
            mockGetServerSession.mockResolvedValueOnce({ user: { id: "u-admin", role: "admin" } })
            mockPrisma.aset.findMany.mockResolvedValueOnce([
                { namaAset: "Meja Guru", kib: "B", tahunPerolehan: 2025, lokasi: "Kelas 1" },
            ])
            mockPrisma.aset.createMany.mockResolvedValueOnce({ count: 1 })

            const wb = new ExcelJS.Workbook()
            const ws = wb.addWorksheet("Rekap Semua KIB")
            ws.addRow(["PEMERINTAH KABUPATEN PURWAKARTA"])
            ws.addRow(["DINAS PENDIDIKAN"])
            ws.addRow(["SDN 2 NANGERANG"])
            ws.addRow(["Alamat: ..."])
            ws.addRow([""])
            ws.addRow(["KARTU INVENTARIS BARANG"])
            ws.addRow([])
            ws.addRow(["No", "KIB", "Nama Aset", "Kategori", "Jumlah", "Kondisi", "Lokasi", "Tahun", "Sumber Dana", "Harga Satuan", "Total Nilai", "Nilai/Unit", "Tgl Beli", "Bukti Kepemilikan", "Keterangan"])
            // Duplicate of existing DB row
            ws.addRow([1, "B", "Meja Guru", "Perabot", 2, "Baik", "Kelas 1", 2025, "BOS Reguler", 500000, 1000000, "", "2025-01-10", "-", "-"])
            // New row
            ws.addRow([2, "B", "Proyektor LCD", "Elektronik", 1, "Baik", "Kelas 5", 2026, "BOS Reguler", 4500000, 4500000, "", "2026-02-15", "INV-2", "-"])
            // Footer TOTAL row (must be skipped)
            ws.addRow(["", "", "TOTAL", "", 3, "", "", "", "", "", 5500000, "", "", "", ""])

            const buf = await wb.xlsx.writeBuffer()
            const file = new File([buf], "kib_export.xlsx", {
                type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            })
            const formData = new FormData()
            formData.append("file", file)
            const req = new Request("http://localhost:3000/api/aset/import", {
                method: "POST",
                body: formData,
            })

            const res = await importAset(req)
            expect(res.status).toBe(200)
            const body = await res.json()
            expect(body.imported).toBe(1)
            expect(body.skipped).toBe(1)
            expect(mockPrisma.aset.createMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: [
                        expect.objectContaining({
                            namaAset: "Proyektor LCD",
                            hargaPerolehan: 4500000,
                        }),
                    ],
                })
            )
        })

        it("POST /api/buku/import detects dynamic headers and deduplicates by ISBN or (judul, penulis)", async () => {
            mockGetServerSession.mockResolvedValueOnce({ user: { id: "u-admin", role: "admin" } })
            mockPrisma.buku.findMany.mockResolvedValueOnce([
                { isbn: "978-602-1234-56-7", judul: "Matematika SD", penulis: "Kemendikbud" },
            ])
            mockPrisma.buku.createMany.mockResolvedValueOnce({ count: 1 })

            const wb = new ExcelJS.Workbook()
            const ws = wb.addWorksheet("Buku")
            ws.addRow(["DAFTAR KOLEKSI PERPUSTAKAAN"])
            ws.addRow(["No", "Judul Buku", "Penulis", "Penerbit", "Tahun Terbit", "ISBN", "Kategori", "Kelas", "Jumlah Copy", "Lokasi"])
            // Duplicate by ISBN (different formatting)
            ws.addRow([1, "Matematika SD Revisi", "Tim Kemendikbud", "Kemendikbud", 2025, "9786021234567", "Pelajaran", "Kelas 5", 5, "Rak A"])
            // New book
            ws.addRow([2, "IPAS SD Kelas 5", "Amalia Fitri", "Kemendikbud", 2025, "978-602-9999-00-1", "Pelajaran", "5", 10, "Rak B"])

            const buf = await wb.xlsx.writeBuffer()
            const file = new File([buf], "buku.xlsx", {
                type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            })
            const formData = new FormData()
            formData.append("file", file)
            const req = new Request("http://localhost:3000/api/buku/import", {
                method: "POST",
                body: formData,
            })

            const res = await importBuku(req)
            expect(res.status).toBe(200)
            const body = await res.json()
            expect(body.imported).toBe(1)
            expect(body.skipped).toBe(1)
            expect(mockPrisma.buku.createMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: [expect.objectContaining({ judul: "IPAS SD Kelas 5", kelas: 5 })],
                })
            )
        })
    })
})
