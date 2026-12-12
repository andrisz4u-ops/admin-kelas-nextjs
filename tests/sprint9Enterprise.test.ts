import { describe, it, expect, vi, beforeEach } from "vitest"
import { NextRequest } from "next/server"

const { mockGetServerSession, mockPrisma } = vi.hoisted(() => ({
    mockGetServerSession: vi.fn(),
    mockPrisma: {
        buku: {
            findMany: vi.fn(),
            findUnique: vi.fn(),
            count: vi.fn(),
        },
        peminjamanBuku: {
            findMany: vi.fn(),
            findUnique: vi.fn(),
            groupBy: vi.fn(),
            aggregate: vi.fn(),
            create: vi.fn(),
            update: vi.fn(),
            delete: vi.fn(),
        },
        aset: {
            findUnique: vi.fn(),
            update: vi.fn(),
        },
        mutasiAset: {
            findMany: vi.fn(),
            create: vi.fn(),
        },
        activityLog: {
            create: vi.fn(),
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

import { computeAssetDepreciation } from "../src/lib/assetDepreciation"
import { generateQrMatrix, generateQrSvgDataUrl } from "../src/lib/qrSvg"
import { rateLimitDistributed } from "../src/lib/rateLimit"
import { GET as getBuku } from "../src/app/api/buku/route"
import { POST as postPeminjaman, PUT as putPeminjaman } from "../src/app/api/buku/peminjaman/route"
import { POST as postMutasiAset } from "../src/app/api/aset/mutasi/route"
import { POST as postDatabase } from "../src/app/api/settings/database/route"
import { GET as getHealth } from "../src/app/api/health/route"
import manifest from "../src/app/manifest"

describe("Sprint 9 — Perpustakaan Sirkulasi, Aset KIB Lifecycle & Enterprise Infra", () => {
    beforeEach(() => {
        vi.resetAllMocks()
        mockPrisma.activityLog.create.mockResolvedValue({ id: "log-1" })
    })

    describe("1. Perpustakaan Sirkulasi (PeminjamanBuku & Live Stock)", () => {
        it("enriches GET /api/buku with live sedangDipinjam and tersedia counts", async () => {
            mockGetServerSession.mockResolvedValueOnce({ user: { id: "admin-1", role: "admin" } })
            mockPrisma.buku.findMany.mockResolvedValueOnce([
                { id: "b1", judul: "Matematika SD", penulis: "Kemendikbud", jumlahCopy: 10 },
                { id: "b2", judul: "IPA SD", penulis: "Kemendikbud", jumlahCopy: 3 },
            ])
            mockPrisma.peminjamanBuku.groupBy.mockResolvedValueOnce([
                { bukuId: "b1", _sum: { jumlah: 4 } },
                { bukuId: "b2", _sum: { jumlah: 3 } },
            ])

            const req = new NextRequest("http://localhost:3000/api/buku")
            const res = await getBuku(req)
            expect(res.status).toBe(200)
            const body = await res.json()
            expect(body[0].sedangDipinjam).toBe(4)
            expect(body[0].tersedia).toBe(6)
            expect(body[1].sedangDipinjam).toBe(3)
            expect(body[1].tersedia).toBe(0)
        })

        it("blocks borrowing when requested quantity exceeds available stock (409) and allows return (200)", async () => {
            mockGetServerSession.mockResolvedValueOnce({ user: { id: "g1", role: "guru", kelas: 5 } })
            mockPrisma.$transaction.mockImplementationOnce(async (cb: (tx: typeof mockPrisma) => Promise<unknown>) => cb(mockPrisma))
            mockPrisma.buku.findUnique.mockResolvedValueOnce({ id: "b1", judul: "Matematika SD", jumlahCopy: 3 })
            mockPrisma.peminjamanBuku.aggregate.mockResolvedValueOnce({ _sum: { jumlah: 2 } })

            const borrowReq = new NextRequest("http://localhost:3000/api/buku/peminjaman", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    bukuId: "b1",
                    namaPeminjam: "Ani",
                    kelas: 5,
                    tanggalPinjam: "2026-10-01",
                    jatuhTempo: "2026-10-08",
                    jumlah: 2,
                }),
            })
            const borrowRes = await postPeminjaman(borrowReq)
            expect(borrowRes.status).toBe(409)

            // Return flow
            mockGetServerSession.mockResolvedValueOnce({ user: { id: "g1", role: "guru", kelas: 5 } })
            mockPrisma.peminjamanBuku.findUnique.mockResolvedValueOnce({
                id: "p1",
                bukuId: "b1",
                namaPeminjam: "Ani",
                status: "dipinjam",
                buku: { judul: "Matematika SD" },
            })
            mockPrisma.peminjamanBuku.update.mockResolvedValueOnce({
                id: "p1",
                status: "kembali",
                denda: 0,
            })

            const returnReq = new NextRequest("http://localhost:3000/api/buku/peminjaman", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ id: "p1", status: "kembali", denda: 0 }),
            })
            const returnRes = await putPeminjaman(returnReq)
            expect(returnRes.status).toBe(200)
        })
    })

    describe("2. Aset KIB Lifecycle (Penyusutan, Mutasi/BA & QR Generator)", () => {
        it("computes straight-line book value accurately for KIB A (non-depreciable), KIB B (5yr), and dihapuskan", () => {
            const tanah = computeAssetDepreciation(
                { kib: "A", jumlah: 1, hargaPerolehan: 500_000_000, tahunPerolehan: 2010 },
                2026
            )
            expect(tanah.isDepreciable).toBe(false)
            expect(tanah.nilaiBukuTotal).toBe(500_000_000)
            expect(tanah.persenTersisa).toBe(100)

            const laptop = computeAssetDepreciation(
                { kib: "B", jumlah: 2, hargaPerolehan: 5_000_000, tahunPerolehan: 2024, umurEkonomis: 5 },
                2026
            )
            // Total 10jt, age 2/5 = 40% depreciated -> 6jt remaining (60%)
            expect(laptop.nilaiPerolehanTotal).toBe(10_000_000)
            expect(laptop.akumulasiPenyusutan).toBe(4_000_000)
            expect(laptop.nilaiBukuTotal).toBe(6_000_000)
            expect(laptop.persenTersisa).toBe(60)

            const removed = computeAssetDepreciation(
                { kib: "B", jumlah: 1, hargaPerolehan: 5_000_000, tahunPerolehan: 2025, statusAset: "dihapuskan" },
                2026
            )
            expect(removed.nilaiBukuTotal).toBe(0)
            expect(removed.persenTersisa).toBe(0)
        })

        it("generates valid ISO square QR matrix and SVG data URL offline", () => {
            const matrix = generateQrMatrix("KIB:B|1.3.2.05|Proyektor Epson|2025|Ruang Kelas 5")
            expect(matrix.length).toBeGreaterThanOrEqual(21)
            expect(matrix.every((row) => row.length === matrix.length)).toBe(true)
            // Top-left 7x7 finder border check
            expect(matrix[0][0]).toBe(1)
            expect(matrix[0][6]).toBe(1)
            expect(matrix[3][3]).toBe(1)

            const dataUrl = generateQrSvgDataUrl("KIB:B|001|Laptop")
            expect(dataUrl.startsWith("data:image/svg+xml;utf8,")).toBe(true)
        })

        it("enforces admin-only + nomorBeritaAcara on PENGHAPUSAN and updates lokasi on MUTASI_LOKASI", async () => {
            // Non-admin PENGHAPUSAN -> 403
            mockGetServerSession.mockResolvedValueOnce({ user: { id: "g1", role: "guru", kelas: 5 } })
            const forbidRes = await postMutasiAset(
                new NextRequest("http://localhost:3000/api/aset/mutasi", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        asetId: "a1",
                        jenis: "PENGHAPUSAN",
                        nomorBeritaAcara: "BA-001/2026",
                    }),
                })
            )
            expect(forbidRes.status).toBe(403)

            // Admin PENGHAPUSAN without nomorBeritaAcara -> 400
            mockGetServerSession.mockResolvedValueOnce({ user: { id: "admin-1", role: "admin" } })
            const badBaRes = await postMutasiAset(
                new NextRequest("http://localhost:3000/api/aset/mutasi", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ asetId: "a1", jenis: "PENGHAPUSAN" }),
                })
            )
            expect(badBaRes.status).toBe(400)

            // Admin MUTASI_LOKASI -> 200
            mockGetServerSession.mockResolvedValueOnce({ user: { id: "admin-1", role: "admin" } })
            mockPrisma.$transaction.mockImplementationOnce(async (cb: (tx: typeof mockPrisma) => Promise<unknown>) => cb(mockPrisma))
            mockPrisma.aset.findUnique.mockResolvedValueOnce({
                id: "a1",
                namaAset: "Proyektor",
                lokasi: "Ruang Guru",
                kondisi: "Baik",
                statusAset: "aktif",
            })
            mockPrisma.mutasiAset.create.mockResolvedValueOnce({ id: "m1", jenis: "MUTASI_LOKASI" })
            mockPrisma.aset.update.mockResolvedValueOnce({ id: "a1", lokasi: "Kelas 5" })

            const okRes = await postMutasiAset(
                new NextRequest("http://localhost:3000/api/aset/mutasi", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        asetId: "a1",
                        jenis: "MUTASI_LOKASI",
                        lokasiBaru: "Kelas 5",
                        tanggal: "2026-10-01",
                    }),
                })
            )
            expect(okRes.status).toBe(201)
        })
    })

    describe("3. Enterprise Infra (Distributed Rate Limit, Restore Overwrite Guard, Health & PWA Manifest)", () => {
        it("uses Postgres atomic bucket when available and gracefully falls back on DB error", async () => {
            const future = new Date(Date.now() + 60_000)
            mockPrisma.$queryRaw.mockResolvedValueOnce([{ count: 6, resetAt: future }])
            const blocked = await rateLimitDistributed("login:test-user", 5, 60_000)
            expect(blocked.success).toBe(false)
            expect(blocked.remaining).toBe(0)

            // Fallback to bounded in-memory cache when DB throws
            mockPrisma.$queryRaw.mockRejectedValueOnce(new Error("DB offline"))
            const fallback = await rateLimitDistributed("fallback:unique-key-1", 3, 60_000)
            expect(fallback.success).toBe(true)
            expect(fallback.remaining).toBe(2)
        })

        it("blocks restore-backup overwrite mode unless exact confirmPhrase 'TIMPA DATA' is provided (400)", async () => {
            mockGetServerSession.mockResolvedValueOnce({ user: { id: "admin-1", role: "admin" } })
            mockPrisma.$queryRaw.mockResolvedValueOnce([{ count: 1, resetAt: new Date(Date.now() + 60_000) }])

            const req = new NextRequest("http://localhost:3000/api/settings/database", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    action: "restore-backup",
                    mode: "overwrite",
                    dryRun: false,
                    confirmPhrase: "SALAH",
                    backupPayload: { version: "3.0", data: { siswa: [] } },
                }),
            })
            const res = await postDatabase(req)
            expect(res.status).toBe(400)
        })

        it("exposes structured health checks and valid PWA manifest metadata", async () => {
            mockPrisma.$queryRaw.mockResolvedValueOnce([{ "?column?": 1 }])
            const healthRes = await getHealth()
            expect(healthRes.status).toBe(200)
            const h = await healthRes.json()
            expect(h.status).toBe("ok")
            expect(h.checks.database).toBe(true)
            expect(typeof h.checks.nextAuthSecretConfigured).toBe("boolean")
            expect(typeof h.version).toBe("string")

            const m = manifest()
            expect(m.short_name).toBe("AdmKelas")
            expect(m.display).toBe("standalone")
            expect(m.start_url).toBe("/dashboard")
            expect(Array.isArray(m.shortcuts) && m.shortcuts.length).toBeGreaterThanOrEqual(3)
        })
    })
})
