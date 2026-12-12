import { describe, it, expect, vi, beforeEach } from "vitest"
import { NextRequest } from "next/server"
import ExcelJS from "exceljs"

const { mockGetServerSession, mockPrisma } = vi.hoisted(() => ({
    mockGetServerSession: vi.fn(),
    mockPrisma: {
        siswa: {
            findUnique: vi.fn(),
            findMany: vi.fn(),
            create: vi.fn(),
            update: vi.fn(),
            count: vi.fn(),
        },
        riwayatKelas: {
            findMany: vi.fn(),
            count: vi.fn(),
            upsert: vi.fn(),
            createMany: vi.fn(),
        },
        absensi: {
            findMany: vi.fn(),
            createMany: vi.fn(),
        },
        nilai: {
            findMany: vi.fn(),
            createMany: vi.fn(),
        },
        jurnal: {
            create: vi.fn(),
            createMany: vi.fn(),
            updateMany: vi.fn(),
        },
        jadwalPelajaran: {
            findUnique: vi.fn(),
            update: vi.fn(),
            upsert: vi.fn(),
        },
        kalenderConfig: {
            findUnique: vi.fn(),
            upsert: vi.fn(),
            createMany: vi.fn(),
        },
        kalenderEvent: {
            findMany: vi.fn(),
            count: vi.fn(),
            create: vi.fn(),
            createMany: vi.fn(),
            delete: vi.fn(),
        },
        schoolSettings: {
            findFirst: vi.fn(),
            findUnique: vi.fn(),
            upsert: vi.fn(),
        },
        waliKelas: {
            findMany: vi.fn(),
            upsert: vi.fn(),
        },
        mapelKelas: {
            findMany: vi.fn(),
            createMany: vi.fn(),
        },
        user: {
            findFirst: vi.fn(),
            findMany: vi.fn(),
            update: vi.fn(),
            create: vi.fn(),
        },
        absensiGuru: {
            findMany: vi.fn(),
        },
        buku: {
            create: vi.fn(),
            delete: vi.fn(),
            createMany: vi.fn(),
        },
        aset: {
            create: vi.fn(),
            delete: vi.fn(),
            createMany: vi.fn(),
        },
        activityLog: {
            create: vi.fn(),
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

import { canTeachMapel, checkAcademicWriteAccess, hasActiveSession } from "@/lib/security"
import { getCalendar } from "@/lib/schoolCalendar"
import { siswaService } from "@/services/siswaService"
import { absensiService } from "@/services/absensiService"
import { GET as getSiswa } from "../src/app/api/siswa/route"
import { GET as getRekapAbsensi } from "../src/app/api/rekap/absensi/route"
import { GET as getAnalyticsNilai } from "../src/app/api/analytics/nilai/route"
import { POST as postWaliKelas } from "../src/app/api/settings/wali-kelas/route"
import { GET as getSchoolSettings } from "../src/app/api/settings/school/route"
import { POST as postKalender } from "../src/app/api/kalender/route"
import { POST as copyKalender } from "../src/app/api/kalender/copy/route"
import { DELETE as deleteKalenderEvent } from "../src/app/api/kalender/event/[id]/route"
import { POST as postJurnal } from "../src/app/api/jurnal/route"
import { POST as postJadwal } from "../src/app/api/jadwal/route"
import { POST as exportAbsensiGuru } from "../src/app/api/absensi-guru/export/route"
import { POST as postDatabase } from "../src/app/api/settings/database/route"
import { POST as postAset } from "../src/app/api/aset/route"
import { DELETE as deleteAset } from "../src/app/api/aset/[id]/route"
import { POST as postBuku } from "../src/app/api/buku/route"
import { GET as getMapelSettings } from "../src/app/api/settings/mapel/route"

describe("Logic Audit Regression Suite (P0 & P1 Fixes)", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mockPrisma.schoolSettings.findFirst.mockResolvedValue({
            id: "main",
            namaSekolah: "SDN 2 Nangerang",
            tahunAjaran: "2026/2027",
            semesterAktif: 2,
            kkm: 75,
            kepalaSekolah: "H. Ujang",
            nipKepsek: "NIP. 196912122007011021",
        })
        mockPrisma.schoolSettings.findUnique.mockResolvedValue({
            id: "main",
            namaSekolah: "SDN 2 Nangerang",
            tahunAjaran: "2026/2027",
            semesterAktif: 2,
            kkm: 75,
            kepalaSekolah: "H. Ujang",
            nipKepsek: "NIP. 196912122007011021",
        })
    })

    describe("1. Revoked Session ({ user: undefined }) & RBAC Hardening", () => {
        it("hasActiveSession rejects revoked sessions with undefined user", () => {
            expect(hasActiveSession(null)).toBe(false)
            expect(hasActiveSession({ expires: "2099-01-01" } as unknown as Parameters<typeof hasActiveSession>[0])).toBe(false)
            expect(hasActiveSession({ expires: "2099-01-01", user: { id: "u1", role: "admin" } } as unknown as Parameters<typeof hasActiveSession>[0])).toBe(true)
        })

        it("blocks revoked session ({ user: undefined }) with 401 on protected routes and strips PII on school settings", async () => {
            const revokedSession = { expires: "2099-01-01", user: undefined }

            mockGetServerSession.mockResolvedValueOnce(revokedSession)
            const siswaRes = await getSiswa(new NextRequest("http://localhost:3000/api/siswa?kelas=1"))
            expect(siswaRes.status).toBe(401)

            mockGetServerSession.mockResolvedValueOnce(revokedSession)
            const rekapRes = await getRekapAbsensi(new NextRequest("http://localhost:3000/api/rekap/absensi?kelas=1"))
            expect(rekapRes.status).toBe(401)

            mockGetServerSession.mockResolvedValueOnce(revokedSession)
            const schoolRes = await getSchoolSettings()
            expect(schoolRes.status).toBe(200)
            const schoolBody = await schoolRes.json()
            expect(schoolBody.kepalaSekolah).toBeUndefined()
            expect(schoolBody.nipKepsek).toBeUndefined()
        })

        it("blocks non-admin from listing nonaktif students via status=all", async () => {
            mockGetServerSession.mockResolvedValueOnce({ user: { id: "u-ks", role: "kepsek", kelas: null } })
            mockPrisma.siswa.findMany.mockResolvedValueOnce([])
            const res = await getSiswa(new NextRequest("http://localhost:3000/api/siswa?status=all"))
            expect(res.status).toBe(200)
            expect(mockPrisma.siswa.findMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: expect.objectContaining({ status: "aktif" }),
                })
            )
        })

        it("blocks homeroom guru from reading another class's Rekap Absensi PII and blocks guru with null kelas", async () => {
            mockGetServerSession.mockResolvedValueOnce({ user: { id: "u-g5", role: "guru", kelas: 5 } })
            const crossClassRes = await getRekapAbsensi(new NextRequest("http://localhost:3000/api/rekap/absensi?kelas=2"))
            expect(crossClassRes.status).toBe(403)

            mockGetServerSession.mockResolvedValueOnce({ user: { id: "u-staff", role: "guru", kelas: null } })
            const nullKelasRes = await getSiswa(new NextRequest("http://localhost:3000/api/siswa?kelas=1"))
            expect(nullKelasRes.status).toBe(403)
        })

        it("blocks homeroom guru from writing exclusive PAI/AKPK on nilai/jurnal while allowing jadwal, and matches PAI symmetrically", () => {
            expect(checkAcademicWriteAccess({ role: "guru", kelas: 5 }, 5, "PAI")).toMatchObject({ allowed: false, status: 403 })
            expect(checkAcademicWriteAccess({ role: "guru", kelas: 5 }, 5, "AKPK")).toMatchObject({ allowed: false, status: 403 })
            expect(checkAcademicWriteAccess({ role: "guru", kelas: 5 }, 5, "PAI", { allowExclusiveForHomeroom: true })).toEqual({ allowed: true })
            expect(canTeachMapel("Pendidikan Agama Islam", "PAI")).toBe(true)
            expect(canTeachMapel("PAI", "Pendidikan Agama Islam")).toBe(true)
        })
    })

    describe("2. Wali Kelas Avatar Round-Trip & Password Revocation", () => {
        it("allows saving wali-kelas when unchanged /api/avatar?userId=... URL is sent back", async () => {
            mockGetServerSession.mockResolvedValueOnce({ user: { id: "u-admin", role: "admin" } })
            const txMock = {
                waliKelas: { upsert: vi.fn().mockResolvedValue({}) },
                user: {
                    findFirst: vi.fn().mockResolvedValue({ id: "uid-5" }),
                    update: vi.fn().mockResolvedValue({}),
                },
            }
            mockPrisma.$transaction.mockImplementationOnce(async (cb: (tx: typeof txMock) => Promise<unknown>) => cb(txMock))

            const req = new Request("http://localhost:3000/api/settings/wali-kelas", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    waliKelasData: [
                        {
                            kelas: 5,
                            nama: "Andris S.Pd",
                            nip: "123456",
                            username: "guru5",
                            fotoProfilUrl: "/api/avatar?userId=uid-5",
                        },
                    ],
                }),
            })
            const res = await postWaliKelas(req)
            expect(res.status).toBe(200)
            // fotoProfilUrl must NOT be overwritten with /api/avatar?... string
            expect(txMock.user.update).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: expect.not.objectContaining({ fotoProfilUrl: expect.anything() }),
                })
            )
        })

        it("rejects short password (<6 chars) and increments tokenVersion on valid password reset", async () => {
            mockGetServerSession.mockResolvedValueOnce({ user: { id: "u-admin", role: "admin" } })
            const shortReq = new Request("http://localhost:3000/api/settings/wali-kelas", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    waliKelasData: [{ kelas: 5, nama: "Andris", username: "guru5", password: "123" }],
                }),
            })
            expect((await postWaliKelas(shortReq)).status).toBe(400)

            mockGetServerSession.mockResolvedValueOnce({ user: { id: "u-admin", role: "admin" } })
            const txMock = {
                waliKelas: { upsert: vi.fn().mockResolvedValue({}) },
                user: {
                    findFirst: vi.fn().mockResolvedValue({ id: "uid-5" }),
                    update: vi.fn().mockResolvedValue({}),
                },
            }
            mockPrisma.$transaction.mockImplementationOnce(async (cb: (tx: typeof txMock) => Promise<unknown>) => cb(txMock))

            const validReq = new Request("http://localhost:3000/api/settings/wali-kelas", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    waliKelasData: [{ kelas: 5, nama: "Andris", username: "guru5", password: "newpassword123" }],
                }),
            })
            expect((await postWaliKelas(validReq)).status).toBe(200)
            expect(txMock.user.update).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: expect.objectContaining({ tokenVersion: { increment: 1 } }),
                })
            )
        })
    })

    describe("3. Analitik Nilai Tie-Ranking & Dynamic KKM Buckets", () => {
        it("assigns standard competition ranks (1, 1, 3) on tied averages and respects KKM > 80", async () => {
            mockGetServerSession.mockResolvedValueOnce({ user: { id: "u-admin", role: "admin" } })
            mockPrisma.schoolSettings.findFirst.mockResolvedValueOnce({
                id: "main",
                tahunAjaran: "2026/2027",
                semesterAktif: 1,
                kkm: 85,
            })
            mockPrisma.riwayatKelas.findMany.mockResolvedValueOnce([])
            mockPrisma.siswa.findMany.mockResolvedValueOnce([
                { id: "s1", nis: "001", nama: "Ani" },
                { id: "s2", nis: "002", nama: "Budi" },
                { id: "s3", nis: "003", nama: "Cici" },
            ])
            mockPrisma.nilai.findMany.mockResolvedValueOnce([
                { siswaId: "s1", mapel: "Matematika", jenisNilai: "UH1", nilai: 90 },
                { siswaId: "s2", mapel: "Matematika", jenisNilai: "UH1", nilai: 90 },
                { siswaId: "s3", mapel: "Matematika", jenisNilai: "UH1", nilai: 82 }, // < KKM 85!
            ])

            const req = new NextRequest("http://localhost:3000/api/analytics/nilai?kelas=5&semester=1&siswaId=s3")
            const res = await getAnalyticsNilai(req)
            expect(res.status).toBe(200)
            const body = await res.json()

            // Sprint 7: students below KKM (Cici=82 < 85) are excluded from topStudents to avoid overlap with bottomStudents
            expect(body.topStudents.map((s: { nama: string; rank: number }) => [s.nama, s.rank])).toEqual([
                ["Ani", 1],
                ["Budi", 1],
            ])
            expect(body.bottomStudents.map((s: { nama: string; rank: number }) => [s.nama, s.rank])).toEqual([
                ["Cici", 3],
            ])
            expect(body.studentDetail.rank).toBe(3)
            // Score 82 with KKM=85 must be in belowAverage, NOT good
            expect(body.distribution.good).toBe(0)
            expect(body.distribution.belowAverage).toBe(1)
            expect(body.distribution.excellent).toBe(2)
        })
    })

    describe("4. Calendar Dynamic Year Fallback & Clean HTTP Error Mapping", () => {
        it("synthesizes 2027/2028 UTC bounds instead of falling back to 2025/2026", () => {
            const cal = getCalendar("2027/2028")
            expect(cal.academicYear).toBe("2027/2028")
            expect(cal.semester1.start.getUTCFullYear()).toBe(2027)
            expect(cal.semester2.end.getUTCFullYear()).toBe(2028)
        })

        it("returns 400 on inverted date range, 409 on duplicate target year copy, and 404 on missing delete", async () => {
            mockGetServerSession.mockResolvedValueOnce({ user: { id: "u-admin", role: "admin" } })
            const badRange = await postKalender(
                new NextRequest("http://localhost:3000/api/kalender", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        tahunAjaran: "2026/2027",
                        judul: "Libur",
                        tanggalMulai: "2026-10-10",
                        tanggalSelesai: "2026-10-05",
                    }),
                })
            )
            expect(badRange.status).toBe(400)

            mockGetServerSession.mockResolvedValueOnce({ user: { id: "u-admin", role: "admin" } })
            mockPrisma.kalenderConfig.findUnique.mockResolvedValueOnce({ tahunAjaran: "2025/2026" })
            mockPrisma.kalenderEvent.findMany.mockResolvedValueOnce([])
            mockPrisma.kalenderEvent.count.mockResolvedValueOnce(5)
            const dupCopy = await copyKalender(
                new NextRequest("http://localhost:3000/api/kalender/copy", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ sourceTahunAjaran: "2025/2026", targetTahunAjaran: "2027/2028" }),
                })
            )
            expect(dupCopy.status).toBe(409)

            mockGetServerSession.mockResolvedValueOnce({ user: { id: "u-admin", role: "admin" } })
            mockPrisma.kalenderEvent.delete.mockRejectedValueOnce({ code: "P2025" })
            const missingDel = await deleteKalenderEvent(
                new NextRequest("http://localhost:3000/api/kalender/event/missing", { method: "DELETE" }),
                { params: Promise.resolve({ id: "missing" }) }
            )
            expect(missingDel.status).toBe(404)
        })
    })

    describe("5. Jurnal Backdating, Jadwal Conflict, & Absensi Guru Monthly Export", () => {
        it("auto-detects Semester 1 and tahunAjaran from backdated jurnal tanggal", async () => {
            mockGetServerSession.mockResolvedValueOnce({ user: { id: "u-admin", role: "admin" } })
            mockPrisma.jurnal.create.mockImplementationOnce(async ({ data }: { data: Record<string, unknown> }) => data)

            const req = new NextRequest("http://localhost:3000/api/jurnal", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    kelas: 5,
                    tanggal: "2025-10-15",
                    jamKe: "1-2",
                    mapel: "Matematika",
                    materi: "Pecahan",
                }),
            })
            const res = await postJurnal(req)
            expect(res.status).toBe(201)
            const saved = await res.json()
            expect(saved.tahunAjaran).toBe("2025/2026")
            expect(saved.semester).toBe(1)
        })

        it("rejects empty jamKe string and maps P2002 slot conflict on jadwal update to 409", async () => {
            mockGetServerSession.mockResolvedValueOnce({ user: { id: "u-admin", role: "admin" } })
            const emptyJam = await postJadwal(
                new NextRequest("http://localhost:3000/api/jadwal", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ kelas: 5, hari: "Senin", jamKe: "", waktu: "07:00", mapel: "Matematika" }),
                })
            )
            expect(emptyJam.status).toBe(400)

            mockGetServerSession.mockResolvedValueOnce({ user: { id: "u-admin", role: "admin" } })
            mockPrisma.jadwalPelajaran.findUnique.mockResolvedValueOnce({ id: "slot-1", kelas: 5, mapel: "Matematika" })
            mockPrisma.jadwalPelajaran.update.mockRejectedValueOnce({ code: "P2002" })
            const conflict = await postJadwal(
                new NextRequest("http://localhost:3000/api/jadwal", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ id: "slot-1", kelas: 5, hari: "Senin", jamKe: 2, waktu: "07:35", mapel: "Matematika", semester: 1 }),
                })
            )
            expect(conflict.status).toBe(409)
        })

        it("counts status='H' without waktuDatang/ttdDatang in monthly absensi-guru export and avoids NIP.NIP.", async () => {
            mockGetServerSession.mockResolvedValueOnce({ user: { id: "u-admin", role: "admin" } })
            mockPrisma.user.findMany.mockResolvedValueOnce([
                { id: "t1", name: "Guru Satu", role: "guru", kelas: 1, nip: "19900101" },
            ])
            mockPrisma.waliKelas.findMany.mockResolvedValueOnce([])
            mockPrisma.kalenderEvent.findMany.mockResolvedValueOnce([])
            mockPrisma.absensiGuru.findMany.mockResolvedValueOnce([
                {
                    userId: "t1",
                    tanggal: new Date(Date.UTC(2026, 9, 5)),
                    status: "H",
                    waktuDatang: null,
                    ttdDatang: null,
                },
            ])

            const res = await exportAbsensiGuru(
                new NextRequest("http://localhost:3000/api/absensi-guru/export", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ type: "monthly", bulan: "2026-10" }),
                })
            )
            expect(res.status).toBe(200)
            const wb = new ExcelJS.Workbook()
            await wb.xlsx.load(Buffer.from(await res.arrayBuffer()) as unknown as ArrayBuffer)
            const ws = wb.getWorksheet("Rekap Bulanan")!
            // Row 10 = first teacher row, col 2+5 = day 5, col 34 (2 + 31 + 1) = Jumlah
            expect(ws.getRow(10).getCell(7).value).toBe("✓")
            expect(ws.getRow(10).getCell(34).value).toBe(1)

            // Verify no double NIP.NIP. anywhere in the sheet
            let foundDoubleNip = false
            ws.eachRow((row) => {
                row.eachCell((cell) => {
                    if (typeof cell.value === "string" && /NIP\.?\s*NIP/i.test(cell.value)) {
                        foundDoubleNip = true
                    }
                })
            })
            expect(foundDoubleNip).toBe(false)
        })
    })

    describe("6. Restore Backup FK Remapping, Aset/Buku Validation, & Siswa Sync", () => {
        it("remaps siswaId by NIS on restore-backup and drops orphaned siswaId cleanly", async () => {
            mockGetServerSession.mockResolvedValueOnce({ user: { id: "u-admin-restore", role: "admin" } })
            const txMock = {
                siswa: {
                    createMany: vi.fn().mockResolvedValue({ count: 0 }),
                    // Existing DB student has id "db-id-1" for NIS "1001" (different from backup's "backup-id-1")
                    findMany: vi.fn().mockResolvedValue([{ id: "db-id-1", nis: "1001" }]),
                },
                absensi: {
                    createMany: vi.fn().mockResolvedValue({ count: 1 }),
                },
                activityLog: {
                    create: vi.fn().mockResolvedValue({}),
                },
            }
            mockPrisma.$transaction.mockImplementationOnce(async (cb: (tx: typeof txMock) => Promise<unknown>) => cb(txMock))

            const res = await postDatabase(
                new NextRequest("http://localhost:3000/api/settings/database", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        action: "restore-backup",
                        dryRun: false,
                        backupPayload: {
                            version: "2.1",
                            data: {
                                siswa: [{ id: "backup-id-1", nis: "1001", nama: "Budi", kelas: 5 }],
                                absensi: [
                                    { siswaId: "backup-id-1", kelas: 5, tanggal: "2026-10-01", status: "H" },
                                    { siswaId: "orphan-id", kelas: 5, tanggal: "2026-10-01", status: "H" },
                                ],
                            },
                        },
                    }),
                })
            )
            expect(res.status).toBe(200)
            expect(txMock.absensi.createMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: [
                        expect.objectContaining({ siswaId: "db-id-1" }),
                    ],
                })
            )
        })

        it("preserves nilaiPerUnit=0 on aset POST, returns 404 on P2025 DELETE, and validates buku fields", async () => {
            mockGetServerSession.mockResolvedValueOnce({ user: { id: "u-admin", role: "admin" } })
            mockPrisma.aset.create.mockImplementationOnce(async ({ data }: { data: Record<string, unknown> }) => data)
            const asetRes = await postAset(
                new Request("http://localhost:3000/api/aset", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        namaAset: "Meja Hibah",
                        kib: "B",
                        kategori: "Perabot",
                        jumlah: 2,
                        kondisi: "Baik",
                        tahunPerolehan: 2026,
                        sumberDana: "Hibah Pemda",
                        hargaPerolehan: 0,
                        nilaiPerUnit: 0,
                    }),
                })
            )
            expect(asetRes.status).toBe(201)
            expect((await asetRes.json()).nilaiPerUnit).toBe(0)

            mockGetServerSession.mockResolvedValueOnce({ user: { id: "u-admin", role: "admin" } })
            mockPrisma.aset.delete.mockRejectedValueOnce({ code: "P2025" })
            const delRes = await deleteAset(new Request("http://localhost:3000/api/aset/nope", { method: "DELETE" }), {
                params: Promise.resolve({ id: "nope" }),
            })
            expect(delRes.status).toBe(404)

            mockGetServerSession.mockResolvedValueOnce({ user: { id: "u-admin", role: "admin" } })
            const badBuku = await postBuku(
                new Request("http://localhost:3000/api/buku", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ judul: "IPA", penulis: "Kemendikbud", kategori: "Pelajaran", kelas: 9 }),
                })
            )
            expect(badBuku.status).toBe(400)
        })

        it("blocks reactivating alumni (kelas=0) without target class and merges new active students in Rekap Absensi", async () => {
            mockPrisma.siswa.findUnique.mockResolvedValueOnce({
                id: "s-alumni",
                nis: "9001",
                nama: "Alumni Satu",
                jenisKelamin: "L",
                kelas: 0,
                status: "alumni",
                tahunLulus: "2025/2026",
            })
            await expect(
                siswaService.updateSiswa("s-alumni", { status: "aktif" }, "admin", null)
            ).rejects.toThrow("Kelas tujuan (1-6) wajib dipilih")

            mockPrisma.kalenderConfig.findUnique.mockResolvedValueOnce(null)
            mockPrisma.riwayatKelas.findMany.mockResolvedValueOnce([
                { siswa: { id: "s1", nis: "1", nama: "Adi", namaOrtu: null, noHp: null, status: "aktif" } },
            ])
            mockPrisma.siswa.findMany.mockResolvedValueOnce([
                { id: "s1", nis: "1", nama: "Adi", namaOrtu: null, noHp: null },
                { id: "s2", nis: "2", nama: "Budi Baru", namaOrtu: null, noHp: null },
            ])
            mockPrisma.absensi.findMany.mockResolvedValueOnce([
                { siswaId: "s1", tanggal: new Date(Date.UTC(2026, 9, 1)), status: "H" },
            ])
            mockPrisma.kalenderEvent.findMany.mockResolvedValueOnce([])

            const rekap = await absensiService.getRekapAbsensi({
                kelas: 5,
                type: "month",
                month: 9,
                year: 2026,
                semester: 1,
                tahunAjaranParam: "2026/2027",
            })
            expect(rekap.recap.map((r) => r.nama)).toEqual(["Adi", "Budi Baru"])
        })

        it("supports GET /api/settings/mapel with and without ?kelas param and rejects invalid ?kelas", async () => {
            mockGetServerSession.mockResolvedValue({ user: { id: "u-admin", role: "admin" } })
            mockPrisma.mapelKelas.findMany.mockResolvedValueOnce([
                { kelas: 5, mapelCode: "B.Inggris", namaMapel: "Bahasa Inggris SD" },
            ])

            const allRes = await getMapelSettings(new NextRequest("http://localhost:3000/api/settings/mapel"))
            expect(allRes.status).toBe(200)
            const allBody = await allRes.json()
            expect(Object.keys(allBody).sort()).toEqual(["1", "2", "3", "4", "5", "6"])
            const k5Inggris = allBody["5"].find((m: { code: string }) => m.code === "B.Inggris")
            expect(k5Inggris).toEqual({ code: "B.Inggris", name: "Bahasa Inggris SD", isCustom: true })

            mockPrisma.mapelKelas.findMany.mockResolvedValueOnce([
                { kelas: 5, mapelCode: "B.Inggris", namaMapel: "Bahasa Inggris SD" },
            ])
            const singleRes = await getMapelSettings(new NextRequest("http://localhost:3000/api/settings/mapel?kelas=5"))
            expect(singleRes.status).toBe(200)
            const singleBody = await singleRes.json()
            expect(Array.isArray(singleBody)).toBe(true)
            expect(singleBody.find((m: { code: string }) => m.code === "B.Inggris")?.name).toBe("Bahasa Inggris SD")

            const badRes = await getMapelSettings(new NextRequest("http://localhost:3000/api/settings/mapel?kelas=9"))
            expect(badRes.status).toBe(400)
        })
    })
})
