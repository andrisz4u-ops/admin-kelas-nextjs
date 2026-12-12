import { describe, it, expect, vi, beforeEach } from "vitest"
import { NextRequest } from "next/server"

const { mockGetServerSession, mockPrisma } = vi.hoisted(() => ({
    mockGetServerSession: vi.fn(),
    mockPrisma: {
        jadwalPelajaran: {
            findUnique: vi.fn(),
            upsert: vi.fn(),
        },
        siswa: {
            findMany: vi.fn(),
        },
        riwayatKelas: {
            findMany: vi.fn(),
        },
        nilai: {
            findMany: vi.fn(),
            deleteMany: vi.fn(),
        },
        nilaiAuditLog: {
            findMany: vi.fn(),
            createMany: vi.fn(),
        },
        waliKelas: {
            findMany: vi.fn(),
        },
        user: {
            findMany: vi.fn(),
        },
        activityLog: {
            findMany: vi.fn(),
            count: vi.fn(),
        },
        schoolSettings: {
            findFirst: vi.fn(),
        },
        absensiGuru: {
            upsert: vi.fn(),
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

import { POST as postJadwal } from "../src/app/api/jadwal/route"
import { GET as getSiswa } from "../src/app/api/siswa/route"
import { GET as getWaliKelas } from "../src/app/api/settings/wali-kelas/route"
import { GET as getRekapNilai } from "../src/app/api/rekap/nilai/route"
import { DELETE as deleteNilai } from "../src/app/api/nilai/route"
import { GET as getActivityLog } from "../src/app/api/activity-log/route"
import { POST as postAbsensiGuru } from "../src/app/api/absensi-guru/route"
import { getAllMapelByKelas, getMapelByKelas } from "../src/lib/mapelConfig"

describe("Sprint 5 Regression Suite: Bug Sweep & Hardening", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mockPrisma.schoolSettings.findFirst.mockResolvedValue({
            id: "main",
            namaSekolah: "SDN 2 Nangerang",
            tahunAjaran: "2026/2027",
            semesterAktif: 1,
            kkm: 75,
        })
    })

    it("getAllMapelByKelas includes exclusive subjects PAI & AKPK while getMapelByKelas excludes them", () => {
        const all = getAllMapelByKelas(5)
        const homeroom = getMapelByKelas(5)
        expect(all).toContain("PAI")
        expect(all).toContain("AKPK")
        expect(homeroom).not.toContain("PAI")
        expect(homeroom).not.toContain("AKPK")
    })

    it("POST /api/jadwal blocks guru_mapel from overwriting an existing homeroom subject slot (403)", async () => {
        mockGetServerSession.mockResolvedValueOnce({
            user: { id: "u-pai", role: "guru_mapel", kelas: null, mapelDiampu: "PAI" },
        })
        mockPrisma.jadwalPelajaran.findUnique.mockResolvedValueOnce({
            id: "slot-1",
            kelas: 5,
            hari: "Senin",
            jamKe: 1,
            semester: 1,
            mapel: "Matematika",
        })

        const req = new NextRequest("http://localhost:3000/api/jadwal", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                kelas: 5,
                hari: "Senin",
                jamKe: 1,
                waktu: "07:00 - 07:35",
                mapel: "PAI",
                semester: 1,
            }),
        })
        const res = await postJadwal(req)
        expect(res.status).toBe(403)
        expect(mockPrisma.jadwalPelajaran.upsert).not.toHaveBeenCalled()
    })

    it("GET /api/siswa blocks homeroom guru from reading another class's student PII (403)", async () => {
        mockGetServerSession.mockResolvedValueOnce({
            user: { id: "u-g5", role: "guru", kelas: 5 },
        })
        const req = new NextRequest("http://localhost:3000/api/siswa?kelas=2&status=aktif")
        const res = await getSiswa(req)
        expect(res.status).toBe(403)
    })

    it("GET /api/settings/wali-kelas strips username for non-admin and replaces base64 photo with /api/avatar URL", async () => {
        mockGetServerSession.mockResolvedValueOnce({
            user: { id: "u-g5", role: "guru", kelas: 5 },
        })
        mockPrisma.waliKelas.findMany.mockResolvedValueOnce([
            { kelas: 5, nama: "Andris", nip: "12345" },
        ])
        mockPrisma.user.findMany.mockResolvedValueOnce([
            { id: "uid-5", username: "guru5", kelas: 5, fotoProfilUrl: "data:image/png;base64,iVBORw0KGgo=" },
        ])

        const res = await getWaliKelas()
        expect(res.status).toBe(200)
        const data = await res.json()
        const k5 = data.find((w: { kelas: number }) => w.kelas === 5)
        expect(k5.username).toBeUndefined()
        expect(k5.fotoProfilUrl).toBe("/api/avatar?userId=uid-5")
    })

    it("GET /api/rekap/nilai includes PAI and AKPK in mapelList for admin/kepsek", async () => {
        mockGetServerSession.mockResolvedValueOnce({
            user: { id: "u-admin", role: "admin", kelas: null },
        })
        mockPrisma.riwayatKelas.findMany.mockResolvedValueOnce([])
        mockPrisma.siswa.findMany.mockResolvedValueOnce([{ id: "s1", nis: "1001", nama: "Budi" }])
        mockPrisma.nilai.findMany.mockResolvedValueOnce([])

        const req = new NextRequest("http://localhost:3000/api/rekap/nilai?kelas=5&semester=1&tahunAjaran=2026/2027")
        const res = await getRekapNilai(req)
        expect(res.status).toBe(200)
        const body = await res.json()
        expect(body.meta.mapelList).toContain("PAI")
        expect(body.meta.mapelList).toContain("AKPK")
    })

    it("DELETE /api/nilai removes grade entries and logs DELETE action in NilaiAuditLog", async () => {
        mockGetServerSession.mockResolvedValueOnce({
            user: { id: "u-g5", role: "guru", kelas: 5 },
        })
        const txMock = {
            nilai: {
                findMany: vi.fn().mockResolvedValue([
                    { id: "n1", siswaId: "s1", kelas: 5, tahunAjaran: "2026/2027", semester: 1, mapel: "Matematika", jenisNilai: "UH1", nilai: 85 },
                ]),
                deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
            },
            nilaiAuditLog: {
                createMany: vi.fn().mockResolvedValue({ count: 1 }),
            },
        }
        mockPrisma.$transaction.mockImplementationOnce(async (cb: (tx: typeof txMock) => Promise<unknown>) => cb(txMock))

        const req = new NextRequest("http://localhost:3000/api/nilai", {
            method: "DELETE",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                siswaIds: ["s1"],
                kelas: 5,
                tahunAjaran: "2026/2027",
                semester: 1,
                mapel: "Matematika",
                jenisNilai: "UH1",
            }),
        })
        const res = await deleteNilai(req)
        expect(res.status).toBe(200)
        expect(txMock.nilai.deleteMany).toHaveBeenCalledTimes(1)
        expect(txMock.nilaiAuditLog.createMany).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.arrayContaining([
                    expect.objectContaining({ action: "DELETE", nilaiLama: 85, siswaId: "s1" }),
                ]),
            })
        )
    })

    it("GET /api/activity-log maps category RESET and BACKUP to prefix/multi-action queries", async () => {
        mockGetServerSession.mockResolvedValue({
            user: { id: "u-admin", role: "admin" },
        })
        mockPrisma.activityLog.findMany.mockResolvedValue([])
        mockPrisma.activityLog.count.mockResolvedValue(0)

        const reqReset = new NextRequest("http://localhost:3000/api/activity-log?action=RESET")
        expect((await getActivityLog(reqReset)).status).toBe(200)
        expect(mockPrisma.activityLog.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: expect.objectContaining({ action: { startsWith: "RESET" } }),
            })
        )

        const reqBackup = new NextRequest("http://localhost:3000/api/activity-log?action=BACKUP")
        expect((await getActivityLog(reqBackup)).status).toBe(200)
        expect(mockPrisma.activityLog.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: expect.objectContaining({
                    action: { in: ["BACKUP", "EXPORT_BACKUP", "IMPORT_BACKUP", "RESTORE_BACKUP"] },
                }),
            })
        )
    })

    it("POST /api/absensi-guru rejects non-image HTML signature payloads and invalid time format (400)", async () => {
        mockGetServerSession.mockResolvedValue({
            user: { id: "u-admin", role: "admin" },
        })

        const badSigReq = new NextRequest("http://localhost:3000/api/absensi-guru", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                tanggal: "2026-10-01",
                attendance: [{ userId: "u1", waktuDatang: "07:00", ttdDatang: "data:text/html;base64,PHNjcmlwdD4=" }],
            }),
        })
        expect((await postAbsensiGuru(badSigReq)).status).toBe(400)

        const badTimeReq = new NextRequest("http://localhost:3000/api/absensi-guru", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                tanggal: "2026-10-01",
                attendance: [{ userId: "u1", waktuDatang: "25:99", ttdDatang: "" }],
            }),
        })
        expect((await postAbsensiGuru(badTimeReq)).status).toBe(400)
    })
})
