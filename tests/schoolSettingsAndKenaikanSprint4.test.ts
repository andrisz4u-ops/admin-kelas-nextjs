import { describe, it, expect, vi, beforeEach } from "vitest"

const { mockGetServerSession, mockPrisma } = vi.hoisted(() => ({
    mockGetServerSession: vi.fn(),
    mockPrisma: {
        schoolSettings: {
            findFirst: vi.fn(),
            upsert: vi.fn(),
        },
        user: {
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

import { GET as getSchoolSettings, POST as postSchoolSettings } from "../src/app/api/settings/school/route"
import { siswaService } from "../src/services/siswaService"

describe("Sprint 4 Integration: SchoolSettings & Kenaikan Kelas Idempotency", () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    describe("GET /api/settings/school", () => {
        it("strips PII (kepalaSekolah & nipKepsek) when unauthenticated", async () => {
            mockGetServerSession.mockResolvedValueOnce(null)
            mockPrisma.schoolSettings.findFirst.mockResolvedValueOnce({
                id: "main",
                namaSekolah: "SDN 2 Nangerang",
                alamatSekolah: "Jl. Contoh No. 1",
                kabupaten: "Purwakarta",
                kecamatan: "Wanayasa",
                kepalaSekolah: "H. Ujang",
                nipKepsek: "196912122007011021",
                tahunAjaran: "2026/2027",
                semesterAktif: 1,
                kkm: 75,
            })

            const res = await getSchoolSettings()
            expect(res.status).toBe(200)
            const body = await res.json()
            expect(body.namaSekolah).toBe("SDN 2 Nangerang")
            expect(body.kkm).toBe(75)
            expect(body.kabupaten).toBe("Purwakarta")
            expect(body.kepalaSekolah).toBeUndefined()
            expect(body.nipKepsek).toBeUndefined()
        })

        it("includes full settings including PII & configurable fields when authenticated", async () => {
            mockGetServerSession.mockResolvedValueOnce({
                user: { id: "u-admin", role: "admin" },
            })
            mockPrisma.schoolSettings.findFirst.mockResolvedValueOnce({
                id: "main",
                namaSekolah: "SDN Merdeka",
                alamatSekolah: "Jl. Merdeka 10",
                kabupaten: "Bandung",
                kecamatan: "Coblong",
                kepalaSekolah: "Drs. Budi",
                nipKepsek: "197001011999031001",
                tahunAjaran: "2026/2027",
                semesterAktif: 2,
                kkm: 78,
            })

            const res = await getSchoolSettings()
            expect(res.status).toBe(200)
            const body = await res.json()
            expect(body.kepalaSekolah).toBe("Drs. Budi")
            expect(body.nipKepsek).toBe("197001011999031001")
            expect(body.alamatSekolah).toBe("Jl. Merdeka 10")
            expect(body.kecamatan).toBe("Coblong")
            expect(body.kkm).toBe(78)
        })
    })

    describe("POST /api/settings/school", () => {
        it("rejects non-admin with 403", async () => {
            mockGetServerSession.mockResolvedValueOnce({
                user: { id: "u-g5", role: "guru", kelas: 5 },
            })
            const req = new Request("http://localhost:3000/api/settings/school", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ namaSekolah: "SDN Baru", tahunAjaran: "2026/2027", semesterAktif: 1, kkm: 75 }),
            })
            const res = await postSchoolSettings(req)
            expect(res.status).toBe(403)
        })

        it("validates KKM range (1-100), semesterAktif (1-2), and tahunAjaran format", async () => {
            mockGetServerSession.mockResolvedValue({
                user: { id: "u-admin", role: "admin" },
            })

            const badKkmReq = new Request("http://localhost:3000/api/settings/school", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ namaSekolah: "SDN 2", tahunAjaran: "2026/2027", semesterAktif: 1, kkm: 120 }),
            })
            expect((await postSchoolSettings(badKkmReq)).status).toBe(400)

            const badSemReq = new Request("http://localhost:3000/api/settings/school", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ namaSekolah: "SDN 2", tahunAjaran: "2026/2027", semesterAktif: 3, kkm: 75 }),
            })
            expect((await postSchoolSettings(badSemReq)).status).toBe(400)

            const badYearReq = new Request("http://localhost:3000/api/settings/school", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ namaSekolah: "SDN 2", tahunAjaran: "2026", semesterAktif: 1, kkm: 75 }),
            })
            expect((await postSchoolSettings(badYearReq)).status).toBe(400)
        })

        it("persists all validated SchoolSettings fields for admin", async () => {
            mockGetServerSession.mockResolvedValueOnce({
                user: { id: "u-admin", role: "admin" },
            })
            mockPrisma.schoolSettings.upsert.mockImplementationOnce(async ({ create }: { create: Record<string, unknown> }) => create)

            const req = new Request("http://localhost:3000/api/settings/school", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    namaSekolah: "SDN Nusantara",
                    alamatSekolah: "Jl. Pendidikan No. 7",
                    kabupaten: "Subang",
                    kecamatan: "Jalancagak",
                    kepalaSekolah: "Ibu Sari, S.Pd",
                    nipKepsek: "198001012005012001",
                    tahunAjaran: "2026/2027",
                    semesterAktif: 2,
                    kkm: 75,
                }),
            })

            const res = await postSchoolSettings(req)
            expect(res.status).toBe(200)
            const body = await res.json()
            expect(body.namaSekolah).toBe("SDN Nusantara")
            expect(body.kabupaten).toBe("Subang")
            expect(body.kecamatan).toBe("Jalancagak")
            expect(body.kkm).toBe(75)
        })
    })

    describe("siswaService.prosesKenaikanKelas idempotency guards", () => {
        it("rejects malformed academic year", async () => {
            await expect(siswaService.prosesKenaikanKelas("2027")).rejects.toThrow("YYYY/YYYY")
        })

        it("rejects promoting into the currently active academic year", async () => {
            const tx = {
                schoolSettings: { findFirst: vi.fn().mockResolvedValue({ tahunAjaran: "2026/2027" }) },
                riwayatKelas: { count: vi.fn().mockResolvedValue(0) },
            }
            mockPrisma.$transaction.mockImplementationOnce(async (cb: (t: typeof tx) => Promise<unknown>) => cb(tx))

            await expect(siswaService.prosesKenaikanKelas("2026/2027")).rejects.toThrow("sama dengan tahun ajaran aktif")
        })

        it("rejects double promotion when target academic year already has RiwayatKelas snapshots", async () => {
            const tx = {
                schoolSettings: { findFirst: vi.fn().mockResolvedValue({ tahunAjaran: "2026/2027" }) },
                riwayatKelas: { count: vi.fn().mockResolvedValue(42) },
            }
            mockPrisma.$transaction.mockImplementationOnce(async (cb: (t: typeof tx) => Promise<unknown>) => cb(tx))

            await expect(siswaService.prosesKenaikanKelas("2027/2028")).rejects.toThrow("sudah pernah diproses")
        })
    })
})
