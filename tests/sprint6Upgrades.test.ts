import { describe, it, expect, vi, beforeEach } from "vitest"
import { NextRequest } from "next/server"

const { mockGetServerSession, mockPrisma } = vi.hoisted(() => ({
    mockGetServerSession: vi.fn(),
    mockPrisma: {
        user: {
            findUnique: vi.fn(),
            findMany: vi.fn(),
            update: vi.fn(),
            delete: vi.fn(),
        },
        activityLog: {
            create: vi.fn(),
        },
        absensiGuru: {
            findMany: vi.fn(),
            upsert: vi.fn(),
        },
        schoolSettings: {
            upsert: vi.fn(),
        },
        $queryRaw: vi.fn(),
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

import { DELETE as deactivateSpecialAccount } from "../src/app/api/settings/special-accounts/route"
import { GET as getAbsensiGuru, POST as postAbsensiGuru } from "../src/app/api/absensi-guru/route"
import { POST as postDatabase } from "../src/app/api/settings/database/route"
import { POST as postSchoolSettings } from "../src/app/api/settings/school/route"
import { GET as getHealth } from "../src/app/api/health/route"
import { formatIndonesianPhoneForWa, buildAttendanceWarningWaUrl } from "../src/lib/whatsapp"

describe("Sprint 6 Upgrades: Soft-Delete, AbsensiGuru Status, Restore Backup, WA Ortu & Health", () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    describe("Soft-delete User & Protection (special-accounts DELETE)", () => {
        it("soft-deactivates guru_mapel via isActive=false & bumps tokenVersion without calling prisma.user.delete", async () => {
            mockGetServerSession.mockResolvedValueOnce({ user: { id: "admin-1", role: "admin" } })
            mockPrisma.user.findUnique.mockResolvedValueOnce({
                id: "u-gm",
                name: "Guru PAI",
                username: "gurupai",
                role: "guru_mapel",
            })
            mockPrisma.$transaction.mockResolvedValueOnce([{}, {}])

            const req = new NextRequest("http://localhost:3000/api/settings/special-accounts", {
                method: "DELETE",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ id: "u-gm" }),
            })
            const res = await deactivateSpecialAccount(req)
            expect(res.status).toBe(200)
            expect(mockPrisma.user.delete).not.toHaveBeenCalled()
            expect(mockPrisma.user.update).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: { id: "u-gm" },
                    data: expect.objectContaining({
                        isActive: false,
                        tokenVersion: { increment: 1 },
                    }),
                })
            )
        })

        it("blocks deactivating kepsek and pengawas accounts (403)", async () => {
            mockGetServerSession.mockResolvedValueOnce({ user: { id: "admin-1", role: "admin" } })
            mockPrisma.user.findUnique.mockResolvedValueOnce({
                id: "u-ks",
                name: "Kepala Sekolah",
                username: "kepsek",
                role: "kepsek",
            })

            const req = new NextRequest("http://localhost:3000/api/settings/special-accounts", {
                method: "DELETE",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ id: "u-ks" }),
            })
            const res = await deactivateSpecialAccount(req)
            expect(res.status).toBe(403)
        })
    })

    describe("Absensi Guru Status (H/S/I/DL/C/A) & Kepsek Read Access", () => {
        it("allows kepsek to read teacher attendance (200)", async () => {
            mockGetServerSession.mockResolvedValueOnce({ user: { id: "u-ks", role: "kepsek" } })
            mockPrisma.user.findMany.mockResolvedValueOnce([])
            mockPrisma.absensiGuru.findMany.mockResolvedValueOnce([])
            const req = new NextRequest("http://localhost:3000/api/absensi-guru?tanggal=2026-10-01")
            const res = await getAbsensiGuru(req)
            expect(res.status).toBe(200)
        })

        it("rejects invalid teacher attendance status outside H/S/I/DL/C/A (400)", async () => {
            mockGetServerSession.mockResolvedValueOnce({ user: { id: "admin-1", role: "admin" } })
            const req = new NextRequest("http://localhost:3000/api/absensi-guru", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    tanggal: "2026-10-01",
                    attendance: [{ userId: "u1", status: "INVALID" }],
                }),
            })
            const res = await postAbsensiGuru(req)
            expect(res.status).toBe(400)
        })
    })

    describe("Validated Restore Backup (dryRun & invalid payload)", () => {
        it("rejects malformed backup JSON without data object (400)", async () => {
            mockGetServerSession.mockResolvedValueOnce({ user: { id: "admin-1", role: "admin" } })
            const req = new NextRequest("http://localhost:3000/api/settings/database", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action: "restore-backup", backupPayload: { hello: "world" }, dryRun: true }),
            })
            const res = await postDatabase(req)
            expect(res.status).toBe(400)
        })

        it("returns accurate dry-run counts preview without mutating DB", async () => {
            mockGetServerSession.mockResolvedValueOnce({ user: { id: "admin-2", role: "admin" } })
            const req = new NextRequest("http://localhost:3000/api/settings/database", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    action: "restore-backup",
                    dryRun: true,
                    backupPayload: {
                        version: "2.1",
                        exportDate: "2026-12-11T00:00:00Z",
                        data: {
                            schoolSettings: { namaSekolah: "SDN Test" },
                            siswa: [{ id: "s1", nis: "1001", nama: "Ani" }],
                            buku: [{ id: "b1", judul: "Matematika", penulis: "Kemendikbud" }],
                            aset: [],
                        },
                    },
                }),
            })
            const res = await postDatabase(req)
            expect(res.status).toBe(200)
            const body = await res.json()
            expect(body.dryRun).toBe(true)
            expect(body.preview.counts.siswa).toBe(1)
            expect(body.preview.counts.buku).toBe(1)
            expect(mockPrisma.$transaction).not.toHaveBeenCalled()
        })
    })

    describe("SchoolSettings NPSN & Logo Validation", () => {
        it("rejects XSS SVG data URL on logoSekolahUrl (400)", async () => {
            mockGetServerSession.mockResolvedValueOnce({ user: { id: "admin-1", role: "admin" } })
            const req = new Request("http://localhost:3000/api/settings/school", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    namaSekolah: "SDN 2 Nangerang",
                    npsn: "20217500",
                    tahunAjaran: "2026/2027",
                    semesterAktif: 1,
                    kkm: 75,
                    logoSekolahUrl: "data:image/svg+xml;base64,PHN2Zy8+",
                }),
            })
            const res = await postSchoolSettings(req)
            expect(res.status).toBe(400)
        })
    })

    describe("WhatsApp Helper & /api/health", () => {
        it("normalizes Indonesian phone formats into 62... wa.me links", () => {
            expect(formatIndonesianPhoneForWa("0812-3456-7890")).toBe("6281234567890")
            expect(formatIndonesianPhoneForWa("+62 857 1111 2222")).toBe("6285711112222")
            expect(formatIndonesianPhoneForWa("81300009999")).toBe("6281300009999")
            expect(formatIndonesianPhoneForWa("123")).toBeNull()

            const url = buildAttendanceWarningWaUrl({
                phone: "08123456789",
                namaSiswa: "Budi",
                namaOrtu: "Pak Agus",
                kelas: 5,
                alpha: 3,
                sakit: 1,
                izin: 0,
                percentage: 72,
                namaSekolah: "SDN 2 Nangerang",
            })
            expect(url).toContain("https://wa.me/628123456789?text=")
            expect(decodeURIComponent(url!)).toContain("Budi")
            expect(decodeURIComponent(url!)).toContain("Alpha): 3 hari")
        })

        it("GET /api/health returns 200 when DB responds and 503 when DB fails", async () => {
            mockPrisma.$queryRaw.mockResolvedValueOnce([{ "?column?": 1 }])
            const okRes = await getHealth()
            expect(okRes.status).toBe(200)
            const okBody = await okRes.json()
            expect(okBody.status).toBe("ok")

            mockPrisma.$queryRaw.mockRejectedValueOnce(new Error("DB down"))
            const errRes = await getHealth()
            expect(errRes.status).toBe(503)
        })
    })
})
