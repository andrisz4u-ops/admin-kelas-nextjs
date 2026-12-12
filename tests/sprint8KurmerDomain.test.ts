import { describe, it, expect, vi, beforeEach } from "vitest"
import { NextRequest } from "next/server"
import ExcelJS from "exceljs"

const { mockGetServerSession, mockPrisma } = vi.hoisted(() => ({
    mockGetServerSession: vi.fn(),
    mockPrisma: {
        schoolSettings: {
            findFirst: vi.fn(),
            upsert: vi.fn(),
            update: vi.fn(),
        },
        tujuanPembelajaran: {
            findMany: vi.fn(),
            findUnique: vi.fn(),
            upsert: vi.fn(),
            delete: vi.fn(),
        },
        siswa: {
            findMany: vi.fn(),
            update: vi.fn(),
            updateMany: vi.fn(),
        },
        riwayatKelas: {
            findMany: vi.fn(),
            count: vi.fn(),
            upsert: vi.fn(),
            createMany: vi.fn(),
            deleteMany: vi.fn(),
        },
        nilai: {
            findMany: vi.fn(),
            upsert: vi.fn(),
        },
        nilaiAuditLog: {
            create: vi.fn(),
            createMany: vi.fn(),
        },
        jadwalPelajaran: {
            findMany: vi.fn(),
            findFirst: vi.fn(),
            findUnique: vi.fn(),
            upsert: vi.fn(),
            create: vi.fn(),
            update: vi.fn(),
        },
        kalenderEvent: {
            findMany: vi.fn(),
            createMany: vi.fn(),
        },
        activityLog: {
            findFirst: vi.fn(),
            create: vi.fn(),
            update: vi.fn(),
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

import { computeWeightedSubjectAverage, generateRaporDeskripsi } from "../src/lib/gradeCalculation"
import { computeRincianPekanEfektif, getPresetHolidaysForYear } from "../src/lib/holidayPresets"
import { POST as postSchoolSettings } from "../src/app/api/settings/school/route"
import { POST as postNilaiTp } from "../src/app/api/nilai/tp/route"
import { POST as postNilaiImport } from "../src/app/api/nilai/import/route"
import { POST as postJadwal } from "../src/app/api/jadwal/route"
import { POST as postKalenderPreset } from "../src/app/api/kalender/preset/route"
import { siswaService } from "../src/services/siswaService"

describe("Sprint 8 — Kurikulum Merdeka, Jadwal v2, Kalender v2 & Kenaikan Kelas v2", () => {
    beforeEach(() => {
        vi.resetAllMocks()
        mockPrisma.activityLog.create.mockResolvedValue({ id: "log-1" })
        mockPrisma.riwayatKelas.count.mockResolvedValue(0)
        mockPrisma.riwayatKelas.createMany.mockResolvedValue({ count: 0 })
    })

    describe("1. Kurikulum Merdeka Grade Weighting & Rapor Narrative", () => {
        it("computes weighted subject average (60/20/20) and re-normalizes partial buckets cleanly", () => {
            // Full buckets: Formatif avg = (80+90)/2 = 85 (60%), STS = 70 (20%), SAS = 100 (20%)
            // 85*0.6 + 70*0.2 + 100*0.2 = 51 + 14 + 20 = 85
            const full = computeWeightedSubjectAverage(
                [
                    { jenisNilai: "UH1", nilai: 80 },
                    { jenisNilai: "UH2", nilai: 90 },
                    { jenisNilai: "UTS", nilai: 70 },
                    { jenisNilai: "UAS", nilai: 100 },
                ],
                { bobotFormatif: 60, bobotSts: 20, bobotSas: 20 }
            )
            expect(full).toBeCloseTo(85, 5)

            // Partial buckets: Formatif = 80 (weight 60), STS = 100 (weight 20) -> 80*(60/80) + 100*(20/80) = 60 + 25 = 85
            const partial = computeWeightedSubjectAverage(
                [
                    { jenisNilai: "UH1", nilai: 80 },
                    { jenisNilai: "STS", nilai: 100 },
                ],
                { bobotFormatif: 60, bobotSts: 20, bobotSas: 20 }
            )
            expect(partial).toBeCloseTo(85, 5)
        })

        it("generates distinct Kurikulum Merdeka Rapor narratives using TP descriptions", () => {
            const tpList = [
                { kode: "TP-1", deskripsi: "memahami operasi hitung pecahan" },
                { kode: "TP-2", deskripsi: "menyelesaikan soal cerita bangun datar" },
            ]
            const high = generateRaporDeskripsi({
                namaSiswa: "Ani",
                mapelDisplay: "Matematika",
                nilaiAkhir: 94,
                kkm: 75,
                tpList,
            })
            expect(high).toContain("sangat baik")
            expect(high).toContain("memahami operasi hitung pecahan")

            const remedial = generateRaporDeskripsi({
                namaSiswa: "Budi",
                mapelDisplay: "Matematika",
                nilaiAkhir: 68,
                kkm: 75,
                tpList,
            })
            expect(remedial).toContain("Perlu bimbingan")
            expect(remedial).toContain("75")
        })

        it("rejects SchoolSettings grade weights not summing to 100 (400) and accepts valid 50/25/25 (200)", async () => {
            mockGetServerSession.mockResolvedValue({ user: { id: "admin-1", role: "admin" } })

            const badReq = new NextRequest("http://localhost:3000/api/settings/school", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    namaSekolah: "SDN 2 Nangerang",
                    bobotFormatif: 50,
                    bobotSts: 20,
                    bobotSas: 20,
                }),
            })
            const badRes = await postSchoolSettings(badReq)
            expect(badRes.status).toBe(400)

            mockPrisma.schoolSettings.upsert.mockResolvedValueOnce({
                id: "main",
                namaSekolah: "SDN 2 Nangerang",
                bobotFormatif: 50,
                bobotSts: 25,
                bobotSas: 25,
            })
            const goodReq = new NextRequest("http://localhost:3000/api/settings/school", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    namaSekolah: "SDN 2 Nangerang",
                    bobotFormatif: 50,
                    bobotSts: 25,
                    bobotSas: 25,
                }),
            })
            const goodRes = await postSchoolSettings(goodReq)
            expect(goodRes.status).toBe(200)
        })

        it("enforces RBAC on TujuanPembelajaran POST (blocks homeroom guru from PAI)", async () => {
            mockGetServerSession.mockResolvedValueOnce({
                user: { id: "g-5", role: "guru", kelas: 5 },
            })
            const req = new NextRequest("http://localhost:3000/api/nilai/tp", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    kelas: 5,
                    mapel: "PAI",
                    semester: 1,
                    kode: "TP-1",
                    deskripsi: "Memahami rukun iman dengan baik",
                }),
            })
            const res = await postNilaiTp(req)
            expect(res.status).toBe(403)
        })

        it("imports Kurikulum Merdeka Excel scores (SLM1, STS, SAS + comma decimal) atomically", async () => {
            mockGetServerSession.mockResolvedValueOnce({
                user: { id: "admin-1", role: "admin" },
            })
            mockPrisma.schoolSettings.findFirst.mockResolvedValueOnce({
                tahunAjaran: "2026/2027",
                semesterAktif: 1,
            })
            mockPrisma.riwayatKelas.findMany.mockResolvedValueOnce([])
            mockPrisma.siswa.findMany.mockResolvedValueOnce([
                { id: "s1", nis: "2026001", nama: "Ani" },
            ])
            mockPrisma.nilai.findMany.mockResolvedValueOnce([])
            mockPrisma.$transaction.mockImplementationOnce(async (arg: unknown) => {
                if (typeof arg === "function") return arg(mockPrisma)
                return Promise.all(arg as Promise<unknown>[])
            })
            mockPrisma.nilai.upsert.mockResolvedValue({ id: "n-1" })
            mockPrisma.nilaiAuditLog.createMany.mockResolvedValue({ count: 3 })

            const wb = new ExcelJS.Workbook()
            const ws = wb.addWorksheet("Nilai")
            ws.addRow(["NIS", "Nama Siswa", "UH1/SLM1", "STS", "SAS"])
            ws.addRow(["2026001", "Ani", "85,5", 80, 90])
            const buffer = Buffer.from(await wb.xlsx.writeBuffer())

            const form = new FormData()
            form.append("file", new File([buffer], "nilai.xlsx", { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }))
            form.append("kelas", "5")
            form.append("mapel", "Matematika")
            form.append("semester", "1")
            form.append("tahunAjaran", "2026/2027")

            const req = new NextRequest("http://localhost:3000/api/nilai/import", {
                method: "POST",
                body: form,
            })
            const res = await postNilaiImport(req)
            expect(res.status).toBe(200)
            const body = await res.json()
            expect(body.imported).toBe(3)
            expect(mockPrisma.nilai.upsert).toHaveBeenCalledTimes(3)
        })
    })

    describe("2. Jadwal Pelajaran v2 — Cross-Class Conflict Detection", () => {
        it("returns 409 when scheduling exclusive PAI at a slot already taken in another class", async () => {
            mockGetServerSession.mockResolvedValueOnce({
                user: { id: "g-pai", role: "guru_mapel", mapelDiampu: "PAI", name: "Ust. Ahmad" },
            })
            mockPrisma.schoolSettings.findFirst.mockResolvedValueOnce({ tahunAjaran: "2026/2027" })
            mockPrisma.jadwalPelajaran.findUnique.mockResolvedValueOnce(null)
            mockPrisma.jadwalPelajaran.findMany.mockResolvedValueOnce([
                { id: "j-existing", kelas: 3, hari: "Senin", jamKe: 2, mapel: "PAI", guru: "Ust. Ahmad" },
            ])

            const req = new NextRequest("http://localhost:3000/api/jadwal", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    kelas: 5,
                    hari: "Senin",
                    jamKe: 2,
                    waktu: "07.35 - 08.10",
                    mapel: "PAI",
                    guru: "Ust. Ahmad",
                    semester: 1,
                    tahunAjaran: "2026/2027",
                }),
            })
            const res = await postJadwal(req)
            expect(res.status).toBe(409)
            const body = await res.json()
            expect(body.error).toContain("Kelas 3")
        })
    })

    describe("3. Kalender v2 — SKB 3 Menteri Preset & Rincian Pekan Efektif (RPE)", () => {
        it("imports SKB 3 Menteri presets idempotently skipping already existing events", async () => {
            mockGetServerSession.mockResolvedValueOnce({ user: { id: "admin-1", role: "admin" } })
            const presets = getPresetHolidaysForYear("2026/2027")
            expect(presets.length).toBeGreaterThan(10)

            // Pretend first 2 presets already exist in DB
            mockPrisma.kalenderEvent.findMany.mockResolvedValueOnce([
                { judul: presets[0].judul, tanggalMulai: new Date(`${presets[0].tanggalMulai}T00:00:00.000Z`) },
                { judul: presets[1].judul, tanggalMulai: new Date(`${presets[1].tanggalMulai}T00:00:00.000Z`) },
            ])
            mockPrisma.kalenderEvent.createMany.mockResolvedValueOnce({ count: presets.length - 2 })

            const req = new NextRequest("http://localhost:3000/api/kalender/preset", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ tahunAjaran: "2026/2027" }),
            })
            const res = await postKalenderPreset(req)
            expect(res.status).toBe(200)
            const body = await res.json()
            expect(body.skipped).toBe(2)
            expect(body.created).toBe(presets.length - 2)
        })

        it("computes accurate monthly Rincian Pekan Efektif (RPE)", () => {
            const holidays = new Set(["2026-08-17", "2026-08-25"])
            const rows = computeRincianPekanEfektif("2026-08-01", "2026-08-31", holidays)
            expect(rows).toHaveLength(1)
            expect(rows[0].label).toBe("Agustus 2026")
            expect(rows[0].holidayDays).toBe(2)
            expect(rows[0].effectiveDays).toBe(19) // August 2026 has 21 weekdays - 2 holidays
            expect(rows[0].effectiveWeeks).toBe(rows[0].totalWeeks - rows[0].nonEffectiveWeeks)
        })
    })

    describe("4. Siswa Historis & Kenaikan Kelas v2 (Tinggal/Pindah/Rollback)", () => {
        it("reads historical students from RiwayatKelas without leaking current active students", async () => {
            mockPrisma.schoolSettings.findFirst.mockResolvedValueOnce({ tahunAjaran: "2026/2027" })
            mockPrisma.riwayatKelas.findMany.mockResolvedValueOnce([
                {
                    kelas: 5,
                    status: "aktif",
                    siswa: { id: "s-old", nis: "2024001", nama: "Alumni Lama", jenisKelamin: "L", kelas: 6, status: "aktif" },
                },
            ])

            const res = await siswaService.getSiswaList({ kelas: 5, tahunAjaran: "2025/2026" })
            expect(Array.isArray(res)).toBe(true)
            expect((res as Array<{ id: string; kelas: number }>)).toHaveLength(1)
            expect((res as Array<{ id: string; kelas: number }>)[0].kelas).toBe(5)
            expect(mockPrisma.siswa.findMany).not.toHaveBeenCalled()
        })

        it("handles Tinggal Kelas & Pindah/Keluar exceptions in prosesKenaikanKelas and rolls back cleanly within 24h", async () => {
            mockPrisma.schoolSettings.findFirst.mockResolvedValue({
                id: "main",
                tahunAjaran: "2025/2026",
                semesterAktif: 2,
            })
            mockPrisma.siswa.findMany.mockResolvedValueOnce([
                { id: "s-promote", nis: "001", nama: "Naik", kelas: 4, status: "aktif", tahunLulus: null },
                { id: "s-retain", nis: "002", nama: "Tinggal", kelas: 4, status: "aktif", tahunLulus: null },
                { id: "s-leave", nis: "003", nama: "Pindah", kelas: 4, status: "aktif", tahunLulus: null },
                { id: "s-grad", nis: "004", nama: "Lulus", kelas: 6, status: "aktif", tahunLulus: null },
            ])
            mockPrisma.$transaction.mockImplementationOnce(async (cb: (tx: typeof mockPrisma) => Promise<unknown>) => cb(mockPrisma))
            mockPrisma.siswa.update.mockResolvedValue({})
            mockPrisma.riwayatKelas.upsert.mockResolvedValue({})
            mockPrisma.schoolSettings.upsert.mockResolvedValue({})

            const result = await siswaService.prosesKenaikanKelas("2026/2027", "admin-1", {
                retainedStudentIds: ["s-retain"],
                leftStudentIds: ["s-leave"],
            })
            expect(result.naik).toBe(1)
            expect(result.lulus).toBe(1)
            expect(result.tinggal).toBe(1)
            expect(result.pindah).toBe(1)

            // Verify rollback uses snapshot within 24h
            const snapshotPayload = {
                fromYear: "2025/2026",
                toYear: "2026/2027",
                previousSemesterAktif: 2,
                rolledBack: false,
                snapshot: [
                    { id: "s-promote", kelas: 4, status: "aktif", tahunLulus: null },
                    { id: "s-retain", kelas: 4, status: "aktif", tahunLulus: null },
                ],
            }
            mockPrisma.activityLog.findFirst.mockResolvedValueOnce({
                id: "log-kenaikan-1",
                action: "KENAIKAN_KELAS",
                metadata: JSON.stringify(snapshotPayload),
                createdAt: new Date(),
            })
            mockPrisma.$transaction.mockImplementationOnce(async (cb: (tx: typeof mockPrisma) => Promise<unknown>) => cb(mockPrisma))
            mockPrisma.siswa.updateMany.mockImplementation(
                async (args: { where?: { id?: { in?: string[] } } }) => ({
                    count: args?.where?.id?.in?.length ?? 1,
                })
            )
            mockPrisma.riwayatKelas.deleteMany.mockResolvedValue({ count: 2 })
            mockPrisma.activityLog.update.mockResolvedValue({})

            const rb = await siswaService.rollbackKenaikanKelas("admin-1")
            expect(rb.restoredCount).toBe(2)
            expect(rb.restoredTahunAjaran).toBe("2025/2026")
        })
    })
})
