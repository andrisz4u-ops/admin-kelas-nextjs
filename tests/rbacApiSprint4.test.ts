import { describe, it, expect, vi, beforeEach } from "vitest"
import { NextRequest } from "next/server"

const { mockGetServerSession, mockPrisma } = vi.hoisted(() => ({
    mockGetServerSession: vi.fn(),
    mockPrisma: {
        siswa: {
            findMany: vi.fn(),
            groupBy: vi.fn(),
            upsert: vi.fn(),
            updateMany: vi.fn(),
            deleteMany: vi.fn(),
        },
        riwayatKelas: {
            findMany: vi.fn(),
        },
        absensi: {
            findMany: vi.fn(),
        },
        jurnal: {
            groupBy: vi.fn(),
        },
        nilai: {
            groupBy: vi.fn(),
        },
        schoolSettings: {
            findFirst: vi.fn(),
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

vi.mock("@/services/absensiService", () => ({
    absensiService: {
        getAbsensiByKelasDanTanggal: vi.fn().mockResolvedValue([]),
        saveAbsensiBatch: vi.fn().mockResolvedValue({ success: true, count: 1 }),
    },
}))

vi.mock("@/services/nilaiService", () => ({
    nilaiService: {
        getNilai: vi.fn().mockResolvedValue([]),
        saveNilaiBatch: vi.fn().mockResolvedValue({ success: true, count: 1 }),
    },
}))

import { POST as postAbsensi } from "../src/app/api/absensi/route"
import { POST as postNilai } from "../src/app/api/nilai/route"
import { GET as getPrincipalOverview } from "../src/app/api/principal/overview/route"
import { POST as postSiswaImport } from "../src/app/api/siswa/import/route"

describe("Sprint 4 Integration: RBAC & Data Safety Across Core APIs", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mockPrisma.schoolSettings.findFirst.mockResolvedValue({
            id: "main",
            namaSekolah: "SDN 2 Nangerang",
            tahunAjaran: "2026/2027",
            semesterAktif: 1,
            kkm: 70,
        })
    })

    describe("POST /api/absensi", () => {
        it("rejects unauthenticated requests with 401", async () => {
            mockGetServerSession.mockResolvedValueOnce(null)
            const req = new NextRequest("http://localhost:3000/api/absensi", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ kelas: 5, entries: [{ siswaId: "s1", tanggal: "2026-10-01", status: "H" }] }),
            })
            const res = await postAbsensi(req)
            expect(res.status).toBe(401)
        })

        it("blocks guru_mapel from writing homeroom attendance (403)", async () => {
            mockGetServerSession.mockResolvedValueOnce({
                user: { id: "u-pai", role: "guru_mapel", kelas: null, mapelDiampu: "PAI" },
            })
            const req = new NextRequest("http://localhost:3000/api/absensi", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ kelas: 5, entries: [{ siswaId: "s1", tanggal: "2026-10-01", status: "H" }] }),
            })
            const res = await postAbsensi(req)
            expect(res.status).toBe(403)
        })

        it("blocks homeroom guru from writing another class's attendance (403)", async () => {
            mockGetServerSession.mockResolvedValueOnce({
                user: { id: "u-g5", role: "guru", kelas: 5 },
            })
            const req = new NextRequest("http://localhost:3000/api/absensi", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ kelas: 2, entries: [{ siswaId: "s1", tanggal: "2026-10-01", status: "H" }] }),
            })
            const res = await postAbsensi(req)
            expect(res.status).toBe(403)
        })

        it("rejects invalid attendance status outside H/S/I/A (400)", async () => {
            mockGetServerSession.mockResolvedValueOnce({
                user: { id: "u-g5", role: "guru", kelas: 5 },
            })
            const req = new NextRequest("http://localhost:3000/api/absensi", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ kelas: 5, entries: [{ siswaId: "s1", tanggal: "2026-10-01", status: "X" }] }),
            })
            const res = await postAbsensi(req)
            expect(res.status).toBe(400)
        })

        it("blocks IDOR when siswaId does not belong to target class (403)", async () => {
            mockGetServerSession.mockResolvedValueOnce({
                user: { id: "u-g5", role: "guru", kelas: 5 },
            })
            mockPrisma.siswa.findMany.mockResolvedValueOnce([])
            mockPrisma.riwayatKelas.findMany.mockResolvedValueOnce([])

            const req = new NextRequest("http://localhost:3000/api/absensi", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ kelas: 5, entries: [{ siswaId: "siswa-kelas-1", tanggal: "2026-10-01", status: "H" }] }),
            })
            const res = await postAbsensi(req)
            expect(res.status).toBe(403)
        })
    })

    describe("POST /api/nilai", () => {
        it("blocks kepsek (read-only supervisor) from writing grades (403)", async () => {
            mockGetServerSession.mockResolvedValueOnce({
                user: { id: "u-ks", role: "kepsek", kelas: null },
            })
            const req = new NextRequest("http://localhost:3000/api/nilai", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    kelas: 5,
                    entries: [{ siswaId: "s1", mapel: "Matematika", jenisNilai: "UH1", nilai: 85 }],
                }),
            })
            const res = await postNilai(req)
            expect(res.status).toBe(403)
        })

        it("blocks guru_mapel with empty mapelDiampu or unauthorized subject (403)", async () => {
            mockGetServerSession.mockResolvedValueOnce({
                user: { id: "u-gm", role: "guru_mapel", kelas: null, mapelDiampu: "PAI" },
            })
            const req = new NextRequest("http://localhost:3000/api/nilai", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    kelas: 5,
                    entries: [{ siswaId: "s1", mapel: "Matematika", jenisNilai: "UH1", nilai: 90 }],
                }),
            })
            const res = await postNilai(req)
            expect(res.status).toBe(403)
        })

        it("blocks per-entry kelas override attempt by homeroom guru (403)", async () => {
            mockGetServerSession.mockResolvedValueOnce({
                user: { id: "u-g5", role: "guru", kelas: 5 },
            })
            const req = new NextRequest("http://localhost:3000/api/nilai", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    kelas: 5,
                    entries: [
                        { siswaId: "s1", kelas: 5, mapel: "Matematika", jenisNilai: "UH1", nilai: 80 },
                        { siswaId: "s2", kelas: 3, mapel: "Matematika", jenisNilai: "UH1", nilai: 95 },
                    ],
                }),
            })
            const res = await postNilai(req)
            expect(res.status).toBe(403)
        })

        it("rejects invalid jenisNilai (400)", async () => {
            mockGetServerSession.mockResolvedValueOnce({
                user: { id: "u-admin", role: "admin", kelas: null },
            })
            const req = new NextRequest("http://localhost:3000/api/nilai", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    kelas: 5,
                    entries: [{ siswaId: "s1", mapel: "Matematika", jenisNilai: "QUIZ99", nilai: 80 }],
                }),
            })
            const res = await postNilai(req)
            expect(res.status).toBe(400)
        })
    })

    describe("GET /api/principal/overview", () => {
        it("rejects homeroom guru with 403", async () => {
            mockGetServerSession.mockResolvedValueOnce({
                user: { id: "u-g5", role: "guru", kelas: 5 },
            })
            const res = await getPrincipalOverview()
            expect(res.status).toBe(403)
        })

        it("returns aggregated overview filtered by active tahunAjaran & semester for kepsek", async () => {
            mockGetServerSession.mockResolvedValueOnce({
                user: { id: "u-ks", role: "kepsek", kelas: null },
            })
            mockPrisma.siswa.groupBy.mockResolvedValueOnce([
                { kelas: 1, _count: { id: 20 } },
                { kelas: 5, _count: { id: 25 } },
            ])
            mockPrisma.absensi.findMany.mockResolvedValueOnce([
                { siswaId: "s1", status: "H", siswa: { kelas: 5 } },
                { siswaId: "s2", status: "S", siswa: { kelas: 5 } },
            ])
            mockPrisma.jurnal.groupBy.mockResolvedValueOnce([{ kelas: 5, _count: { id: 12 } }])
            mockPrisma.nilai.groupBy.mockResolvedValueOnce([{ kelas: 5, _avg: { nilai: 84.5 } }])

            const res = await getPrincipalOverview()
            expect(res.status).toBe(200)

            const data = await res.json()
            expect(data.overview.totalStudents).toBe(45)
            expect(data.overview.tahunAjaran).toBe("2026/2027")
            expect(data.overview.semester).toBe(1)

            // Verify SQL groupBy on Nilai filtered strictly by active academic year and semester
            expect(mockPrisma.nilai.groupBy).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: expect.objectContaining({
                        tahunAjaran: "2026/2027",
                        semester: 1,
                    }),
                })
            )
        })
    })

    describe("POST /api/siswa/import", () => {
        it("rejects non-admin users with 403", async () => {
            mockGetServerSession.mockResolvedValueOnce({
                user: { id: "u-g5", role: "guru", kelas: 5 },
            })
            const req = new NextRequest("http://localhost:3000/api/siswa/import", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    kelas: 5,
                    students: [{ nis: "1001", nama: "Budi", jenisKelamin: "L" }],
                }),
            })
            const res = await postSiswaImport(req)
            expect(res.status).toBe(403)
        })

        it("uses safe upsert + soft-archive in replace mode and NEVER calls deleteMany", async () => {
            mockGetServerSession.mockResolvedValueOnce({
                user: { id: "u-admin", role: "admin", kelas: null },
            })

            const txMock = {
                siswa: {
                    findMany: vi.fn().mockResolvedValue([{ id: "s-existing", nis: "2026001" }]),
                    createMany: vi.fn().mockResolvedValue({ count: 1 }),
                    update: vi.fn().mockResolvedValue({ id: "s-existing" }),
                    updateMany: vi.fn().mockResolvedValue({ count: 2 }),
                    deleteMany: vi.fn(),
                },
                activityLog: {
                    create: vi.fn().mockResolvedValue({ id: "log-1" }),
                },
            }
            mockPrisma.$transaction.mockImplementationOnce(async (cb: (tx: typeof txMock) => Promise<unknown>) => cb(txMock))

            const req = new NextRequest("http://localhost:3000/api/siswa/import", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    kelas: 5,
                    replace: true,
                    students: [
                        { nis: "2026001", nama: "Andi", jenisKelamin: "L" },
                        { nis: "2026002", nama: "Siti", jenisKelamin: "Perempuan" },
                    ],
                }),
            })

            const res = await postSiswaImport(req)
            expect(res.status).toBe(200)
            const body = await res.json()
            expect(body.created).toBe(1)
            expect(body.updated).toBe(1)
            expect(body.archived).toBe(2)
            expect(txMock.siswa.createMany).toHaveBeenCalledTimes(1)
            expect(txMock.siswa.update).toHaveBeenCalledTimes(1)
            expect(txMock.siswa.updateMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: { status: "nonaktif" },
                })
            )
            expect(txMock.siswa.deleteMany).not.toHaveBeenCalled()
            expect(mockPrisma.siswa.deleteMany).not.toHaveBeenCalled()
        })
    })
})
