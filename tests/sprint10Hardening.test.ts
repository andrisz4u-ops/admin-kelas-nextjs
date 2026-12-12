import { describe, it, expect, vi, beforeEach } from "vitest"
import { NextRequest } from "next/server"

const { mockGetServerSession, mockPrisma } = vi.hoisted(() => ({
    mockGetServerSession: vi.fn(),
    mockPrisma: {
        user: {
            findUnique: vi.fn(),
        },
        buku: {
            findMany: vi.fn(),
            findUnique: vi.fn(),
            update: vi.fn(),
        },
        peminjamanBuku: {
            groupBy: vi.fn(),
            aggregate: vi.fn(),
            findUnique: vi.fn(),
            create: vi.fn(),
            update: vi.fn(),
        },
        aset: {
            findUnique: vi.fn(),
            update: vi.fn(),
        },
        mutasiAset: {
            create: vi.fn(),
        },
        jurnal: {
            findUnique: vi.fn(),
            create: vi.fn(),
            update: vi.fn(),
            delete: vi.fn(),
        },
        schoolSettings: {
            findFirst: vi.fn(),
            findUnique: vi.fn(),
            upsert: vi.fn(),
        },
        siswa: {
            findMany: vi.fn(),
            update: vi.fn(),
            updateMany: vi.fn(),
        },
        riwayatKelas: {
            findMany: vi.fn(),
            createMany: vi.fn(),
            deleteMany: vi.fn(),
            updateMany: vi.fn(),
            upsert: vi.fn(),
        },
        activityLog: {
            findFirst: vi.fn(),
            findUnique: vi.fn(),
            create: vi.fn(),
            update: vi.fn(),
        },
        $queryRaw: vi.fn(),
        $executeRaw: vi.fn(),
        $transaction: vi.fn(),
    },
}))

vi.mock("next-auth", () => ({
    getServerSession: (...args: unknown[]) => mockGetServerSession(...args),
}))

vi.mock("@/lib/prisma", () => ({
    prisma: mockPrisma,
}))

import {
    authOptions,
    signTokenVersionProof,
    verifyTokenVersionProof,
} from "../src/lib/auth"
import { generateQrMatrix, generateQrSvgDataUrl } from "../src/lib/qrSvg"
import { getClientIp } from "../src/lib/rateLimit"
import { generateRaporDeskripsi } from "../src/lib/gradeCalculation"
import { computeRincianPekanEfektif } from "../src/lib/holidayPresets"
import { GET as getBuku } from "../src/app/api/buku/route"
import { PUT as putBukuById } from "../src/app/api/buku/[id]/route"
import { POST as postMutasiAset } from "../src/app/api/aset/mutasi/route"
import { POST as postJurnal } from "../src/app/api/jurnal/route"
import { PUT as putJurnalById } from "../src/app/api/jurnal/[id]/route"
import { siswaService } from "../src/services/siswaService"

// ---- Independent ISO/IEC 18004 QR Decoder + GF(256) Reed-Solomon Syndrome Verifier ----
const GF_EXP = new Uint8Array(512)
const GF_LOG = new Uint8Array(256)
{
    let x = 1
    for (let i = 0; i < 255; i++) {
        GF_EXP[i] = x
        GF_LOG[x] = i
        x <<= 1
        if (x & 0x100) x ^= 0x11d
    }
    for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255]
}
function gfMul(a: number, b: number): number {
    if (a === 0 || b === 0) return 0
    return GF_EXP[GF_LOG[a] + GF_LOG[b]]
}
function gfPolyEval(poly: number[], x: number): number {
    let y = 0
    for (const c of poly) y = gfMul(y, x) ^ c
    return y
}

const ALIGN_POS: Record<number, number[]> = {
    1: [],
    2: [6, 18],
    3: [6, 22],
    4: [6, 26],
    5: [6, 30],
    6: [6, 34],
}
const EC_CODEWORDS_L: Record<number, number> = {
    1: 7,
    2: 10,
    3: 15,
    4: 20,
    5: 26,
    6: 18, // V6-L has 2 blocks of 18 EC codewords each (total 36 EC)
}
const DATA_CODEWORDS_L: Record<number, number> = {
    1: 19,
    2: 34,
    3: 55,
    4: 80,
    5: 108,
    6: 136,
}

function buildFunctionMask(version: number, size: number): boolean[][] {
    const isFunc = Array.from({ length: size }, () => Array<boolean>(size).fill(false))
    const markRect = (r0: number, c0: number, h: number, w: number) => {
        for (let r = r0; r < r0 + h; r++) {
            for (let c = c0; c < c0 + w; c++) {
                if (r >= 0 && r < size && c >= 0 && c < size) isFunc[r][c] = true
            }
        }
    }
    // 3 finders + separators
    markRect(0, 0, 9, 9)
    markRect(0, size - 8, 9, 8)
    markRect(size - 8, 0, 8, 9)
    // Timing patterns
    for (let i = 0; i < size; i++) {
        isFunc[6][i] = true
        isFunc[i][6] = true
    }
    // Alignment patterns
    const pos = ALIGN_POS[version] || []
    for (const r of pos) {
        for (const c of pos) {
            if ((r === 6 && c === 6) || (r === 6 && c === size - 7) || (r === size - 7 && c === 6)) continue
            markRect(r - 2, c - 2, 5, 5)
        }
    }
    return isFunc
}

function maskBit(mask: number, r: number, c: number): boolean {
    switch (mask) {
        case 0: return (r + c) % 2 === 0
        case 1: return r % 2 === 0
        case 2: return c % 3 === 0
        case 3: return (r + c) % 3 === 0
        case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0
        case 5: return ((r * c) % 2) + ((r * c) % 3) === 0
        case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0
        case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0
        default: return false
    }
}

function decodeQrMatrixStrict(matrix: number[][]): { text: string; mask: number; maxSyndrome: number } {
    const size = matrix.length
    const version = (size - 17) / 4
    // Read format info copy 1 (row 8, col 0..5, 7, 8 and row 7..0, col 8)
    const fmtCoords: [number, number][] = [
        [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
        [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8],
    ]
    let fmtBits = 0
    for (const [r, c] of fmtCoords) {
        fmtBits = (fmtBits << 1) | (matrix[r][c] & 1)
    }
    const unmaskedFmt = fmtBits ^ 0x5412
    const data5 = (unmaskedFmt >>> 10) & 0x1f
    const ecLevelBits = (data5 >>> 3) & 0x3 // 01 = Level L
    const mask = data5 & 0x7
    expect(ecLevelBits).toBe(0b01)

    const isFunc = buildFunctionMask(version, size)
    const bits: number[] = []
    let upward = true
    for (let right = size - 1; right >= 1; right -= 2) {
        if (right === 6) right = 5
        for (let vert = 0; vert < size; vert++) {
            const r = upward ? size - 1 - vert : vert
            for (let j = 0; j < 2; j++) {
                const c = right - j
                if (isFunc[r][c]) continue
                const raw = matrix[r][c] & 1
                bits.push(maskBit(mask, r, c) ? raw ^ 1 : raw)
            }
        }
        upward = !upward
    }

    const totalCw = Math.floor(bits.length / 8)
    const codewords: number[] = []
    for (let i = 0; i < totalCw; i++) {
        let b = 0
        for (let k = 0; k < 8; k++) b = (b << 1) | bits[i * 8 + k]
        codewords.push(b)
    }

    // Verify Reed-Solomon syndromes === 0 for every block
    const dataCwCount = DATA_CODEWORDS_L[version]
    const ecPerBlock = EC_CODEWORDS_L[version]
    let maxSyndrome = 0
    let dataBytes: number[] = []

    if (version <= 5) {
        const block = codewords.slice(0, dataCwCount + ecPerBlock)
        for (let i = 0; i < ecPerBlock; i++) {
            const syn = gfPolyEval(block, GF_EXP[i])
            if (syn > maxSyndrome) maxSyndrome = syn
        }
        dataBytes = block.slice(0, dataCwCount)
    } else {
        // V6-L: 2 interleaved blocks of 68 data + 18 EC
        const b0Data: number[] = []
        const b1Data: number[] = []
        for (let i = 0; i < 68; i++) {
            b0Data.push(codewords[i * 2])
            b1Data.push(codewords[i * 2 + 1])
        }
        const b0Ec: number[] = []
        const b1Ec: number[] = []
        for (let i = 0; i < 18; i++) {
            b0Ec.push(codewords[136 + i * 2])
            b1Ec.push(codewords[136 + i * 2 + 1])
        }
        for (const blk of [[...b0Data, ...b0Ec], [...b1Data, ...b1Ec]]) {
            for (let i = 0; i < 18; i++) {
                const syn = gfPolyEval(blk, GF_EXP[i])
                if (syn > maxSyndrome) maxSyndrome = syn
            }
        }
        dataBytes = [...b0Data, ...b1Data]
    }

    // Decode Byte Mode (0100) + 8-bit length + UTF-8 payload
    const bitStr = dataBytes.map((b) => b.toString(2).padStart(8, "0")).join("")
    const mode = parseInt(bitStr.slice(0, 4), 2)
    expect(mode).toBe(0b0100)
    const len = parseInt(bitStr.slice(4, 12), 2)
    const out = new Uint8Array(len)
    for (let i = 0; i < len; i++) {
        out[i] = parseInt(bitStr.slice(12 + i * 8, 20 + i * 8), 2)
    }
    return { text: new TextDecoder().decode(out), mask, maxSyndrome }
}

describe("Sprint 10 — Security, QR Spec, Domain & Data Integrity Hardening", () => {
    beforeEach(() => {
        vi.resetAllMocks()
        process.env.NEXTAUTH_SECRET = "test-secret-sprint10-32bytes-minimum-key"
        mockPrisma.activityLog.create.mockResolvedValue({ id: "log-1" })
    })

    describe("C1. HMAC Proof for tokenVersion Session Update", () => {
        it("accepts genuine HMAC proof and rejects forged or mismatched proofs", () => {
            const proof = signTokenVersionProof("user-1", 2)
            expect(verifyTokenVersionProof("user-1", 2, proof)).toBe(true)
            expect(verifyTokenVersionProof("user-1", 3, proof)).toBe(false)
            expect(verifyTokenVersionProof("user-2", 2, proof)).toBe(false)
            expect(verifyTokenVersionProof("user-1", 2, "forged.signature")).toBe(false)
            expect(verifyTokenVersionProof("user-1", 2, undefined)).toBe(false)
        })

        it("blocks stolen JWT from overwriting tokenVersion without versionProof in jwt callback", async () => {
            const jwtCb = authOptions.callbacks?.jwt
            expect(jwtCb).toBeDefined()

            // Attacker sends trigger="update" with { tokenVersion: 2 } but NO valid versionProof
            mockPrisma.user.findUnique.mockResolvedValueOnce({
                isActive: true,
                tokenVersion: 2, // Victim changed password in DB!
                role: "guru",
                kelas: 5,
                mapelDiampu: null,
            })

            const resultForged = await jwtCb!({
                token: { id: "user-1", tokenVersion: 1, lastCheckedAt: Date.now() },
                trigger: "update",
                session: { tokenVersion: 2 },
            } as never)
            // Stolen session MUST be invalidated ({})
            expect((resultForged as { id?: string }).id).toBeUndefined()

            // Legitimate user with HMAC proof stays logged in
            const validProof = signTokenVersionProof("user-1", 2)
            mockPrisma.user.findUnique.mockResolvedValueOnce({
                isActive: true,
                tokenVersion: 2,
                role: "guru",
                kelas: 5,
                mapelDiampu: null,
            })

            const resultValid = await jwtCb!({
                token: { id: "user-1", tokenVersion: 1, lastCheckedAt: Date.now() },
                trigger: "update",
                session: { tokenVersion: 2, versionProof: validProof },
            } as never)
            expect((resultValid as { id?: string; tokenVersion?: number }).id).toBe("user-1")
            expect((resultValid as { tokenVersion?: number }).tokenVersion).toBe(2)
        })
    })

    describe("C2. ISO/IEC 18004 QR Decoder & Zero-Syndrome ECC Verification", () => {
        const testPayloads = [
            "KIB:B|001|Laptop", // Version 1 (<=17 bytes)
            "KIB:B|1.3.2.05|Proyektor Epson|2025|Ruang Kelas 5", // Version 3
            "SDN 2 Nangerang — Inventaris Perpustakaan & Kelas 6 (2026/2027) #0042", // Version 4+ UTF-8 em-dash
        ]

        for (const payload of testPayloads) {
            it(`encodes and strictly decodes "${payload.slice(0, 28)}..." with 0 RS syndrome errors`, () => {
                const matrix = generateQrMatrix(payload)
                const decoded = decodeQrMatrixStrict(matrix)
                expect(decoded.maxSyndrome).toBe(0)
                expect(decoded.text).toBe(payload)
            })
        }

        it("uses ISO-standard quietZone = 4 by default in SVG viewBox", () => {
            const payload = "KIB:B|001|Laptop"
            const matrix = generateQrMatrix(payload)
            const svg = decodeURIComponent(generateQrSvgDataUrl(payload))
            const expectedTotal = matrix.length + 8 // 4 modules on each side
            expect(svg).toContain(`viewBox="0 0 ${expectedTotal} ${expectedTotal}"`)
        })
    })

    describe("H1 & L2. Perpustakaan Stock Accounting for Hilang & jumlahCopy Floor", () => {
        it("counts both dipinjam and hilang as unavailable stock in GET /api/buku", async () => {
            mockGetServerSession.mockResolvedValueOnce({ user: { id: "admin-1", role: "admin" } })
            mockPrisma.buku.findMany.mockResolvedValueOnce([
                { id: "b1", judul: "Matematika", jumlahCopy: 3 },
            ])
            mockPrisma.peminjamanBuku.groupBy.mockResolvedValueOnce([
                { bukuId: "b1", status: "dipinjam", _sum: { jumlah: 1 } },
                { bukuId: "b1", status: "hilang", _sum: { jumlah: 2 } },
            ])

            const res = await getBuku(new NextRequest("http://localhost:3000/api/buku"))
            expect(res.status).toBe(200)
            const body = await res.json()
            expect(body[0].sedangDipinjam).toBe(1)
            expect(body[0].hilang).toBe(2)
            expect(body[0].tersedia).toBe(0)
        })

        it("rejects reducing jumlahCopy below active dipinjam + hilang count (409)", async () => {
            mockGetServerSession.mockResolvedValueOnce({ user: { id: "admin-1", role: "admin" } })
            mockPrisma.buku.findUnique.mockResolvedValueOnce({ id: "b1", judul: "Matematika", jumlahCopy: 5 })
            mockPrisma.peminjamanBuku.aggregate.mockResolvedValueOnce({ _sum: { jumlah: 4 } })

            const req = new NextRequest("http://localhost:3000/api/buku/b1", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ judul: "Matematika", penulis: "Kemendikbud", kategori: "Pelajaran", jumlahCopy: 2 }),
            })
            const res = await putBukuById(req, { params: Promise.resolve({ id: "b1" }) })
            expect(res.status).toBe(409)
        })
    })

    describe("H3. Rollback Kenaikan Kelas Restores fromYear RiwayatKelas", () => {
        it("deletes toYear and newly created fromYear RiwayatKelas entries on rollback", async () => {
            const metaJson = JSON.stringify({
                fromYear: "2025/2026",
                toYear: "2026/2027",
                previousSemesterAktif: 2,
                rolledBack: false,
                fromYearCreatedIds: ["s1", "s2"],
                fromYearPriorRows: [],
                snapshot: [
                    { id: "s1", kelas: 5, status: "aktif", tahunLulus: null },
                    { id: "s2", kelas: 6, status: "aktif", tahunLulus: null },
                ],
            })
            const promoLog = {
                id: "promo-log-1",
                createdAt: new Date(),
                metadata: metaJson,
            }
            mockPrisma.activityLog.findFirst.mockResolvedValueOnce(promoLog)
            mockPrisma.activityLog.findUnique.mockResolvedValueOnce(promoLog)
            mockPrisma.$transaction.mockImplementationOnce(async (cb: (tx: typeof mockPrisma) => Promise<unknown>) => cb(mockPrisma))
            mockPrisma.siswa.updateMany.mockResolvedValue({ count: 1 })
            mockPrisma.riwayatKelas.deleteMany.mockResolvedValue({ count: 2 })
            mockPrisma.schoolSettings.upsert.mockResolvedValue({})
            mockPrisma.activityLog.update.mockResolvedValue({})

            const result = await siswaService.rollbackKenaikanKelas("admin-1")
            expect(result.restoredCount).toBe(2)
            expect(mockPrisma.riwayatKelas.deleteMany).toHaveBeenCalledWith({
                where: { tahunAjaran: "2026/2027", siswaId: { in: ["s1", "s2"] } },
            })
            expect(mockPrisma.riwayatKelas.deleteMany).toHaveBeenCalledWith({
                where: { tahunAjaran: "2025/2026", siswaId: { in: ["s1", "s2"] } },
            })
        })
    })

    describe("H5. Trusted Client IP Extraction", () => {
        it("prefers platform headers and chooses rightmost IP from X-Forwarded-For", () => {
            const reqSpoofed = new Request("http://localhost:3000/api/test", {
                headers: { "x-forwarded-for": "1.2.3.4, 203.0.113.9" },
            })
            expect(getClientIp(reqSpoofed)).toBe("203.0.113.9")

            const reqVercel = new Request("http://localhost:3000/api/test", {
                headers: {
                    "x-forwarded-for": "1.2.3.4",
                    "x-vercel-forwarded-for": "198.51.100.42",
                },
            })
            expect(getClientIp(reqVercel)).toBe("198.51.100.42")
        })
    })

    describe("H6 & M11. Jurnal Paraf Protection & Invalid Date Rejection", () => {
        it("forces paraf to empty string when guru creates a journal and rejects invalid date", async () => {
            mockGetServerSession.mockResolvedValueOnce({ user: { id: "g5", role: "guru", kelas: 5 } })
            mockPrisma.schoolSettings.findFirst.mockResolvedValueOnce({ tahunAjaran: "2026/2027", semester: 1 })
            mockPrisma.jurnal.create.mockImplementationOnce(async ({ data }: { data: Record<string, unknown> }) => ({
                id: "j-1",
                ...data,
            }))

            const req = new NextRequest("http://localhost:3000/api/jurnal", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    kelas: 5,
                    tanggal: "2026-10-05",
                    jamKe: "1-2",
                    mapel: "Matematika",
                    materi: "Pecahan",
                    paraf: "✓ Disetujui Kepsek",
                }),
            })
            const res = await postJurnal(req)
            expect(res.status).toBe(201)
            const saved = await res.json()
            expect(saved.paraf).toBe("")

            // PUT by guru cannot forge paraf either
            mockGetServerSession.mockResolvedValueOnce({ user: { id: "g5", role: "guru", kelas: 5 } })
            mockPrisma.jurnal.findUnique.mockResolvedValueOnce({
                id: "j-1",
                kelas: 5,
                tanggal: new Date("2026-10-05T00:00:00Z"),
                jamKe: "1-2",
                mapel: "Matematika",
                materi: "Pecahan",
                paraf: "",
            })
            mockPrisma.jurnal.update.mockImplementationOnce(async ({ data }: { data: Record<string, unknown> }) => ({
                id: "j-1",
                ...data,
            }))

            const putReq = new NextRequest("http://localhost:3000/api/jurnal/j-1", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ materi: "Pecahan Lanjut", paraf: "✓" }),
            })
            const putRes = await putJurnalById(putReq, { params: Promise.resolve({ id: "j-1" }) })
            expect(putRes.status).toBe(200)
            const putCallData = mockPrisma.jurnal.update.mock.calls[0][0].data
            expect(putCallData.paraf).toBeUndefined()

            // Invalid date -> 400
            mockGetServerSession.mockResolvedValueOnce({ user: { id: "g5", role: "guru", kelas: 5 } })
            const badDateReq = new NextRequest("http://localhost:3000/api/jurnal", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ kelas: 5, tanggal: "not-a-date", jamKe: "1-2", mapel: "Matematika", materi: "X" }),
            })
            const badDateRes = await postJurnal(badDateReq)
            expect(badDateRes.status).toBe(400)
        })
    })

    describe("M3 & M4. Rapor Narrative KKTP > 80 & Per-Week RPE Calculation", () => {
        it("generates remedial narrative when nilaiAkhir < kkm even if nilaiAkhir >= 80", () => {
            const desc = generateRaporDeskripsi({
                namaSiswa: "Budi",
                mapelDisplay: "Matematika",
                nilaiAkhir: 82,
                kkm: 85,
                tpList: [{ kode: "TP1", deskripsi: "Operasi hitung bilangan" }],
            })
            expect(desc).toContain("Perlu bimbingan")
            expect(desc).toContain("KKTP (85)")
        })

        it("evaluates non-effective weeks per actual calendar week rather than monthly floor(holidays/3)", () => {
            // October 2026: 3 isolated single-day holidays in 3 separate weeks -> 0 non-effective weeks
            const scattered = computeRincianPekanEfektif(
                "2026-10-01",
                "2026-10-31",
                new Set(["2026-10-05", "2026-10-14", "2026-10-23"])
            )
            expect(scattered[0].nonEffectiveWeeks).toBe(0)

            // 1 week with 4 consecutive holiday weekdays -> 1 non-effective week
            const clustered = computeRincianPekanEfektif(
                "2026-10-01",
                "2026-10-31",
                new Set(["2026-10-12", "2026-10-13", "2026-10-14", "2026-10-15"])
            )
            expect(clustered[0].nonEffectiveWeeks).toBe(1)
        })
    })

    describe("M7. Aset Mutasi Guards (Disposed Assets & Class Scope)", () => {
        it("rejects mutating an already dihapuskan asset (409) and blocks guru on other room (403)", async () => {
            mockGetServerSession.mockResolvedValueOnce({ user: { id: "admin-1", role: "admin" } })
            mockPrisma.$transaction.mockImplementationOnce(async (cb: (tx: typeof mockPrisma) => Promise<unknown>) => cb(mockPrisma))
            mockPrisma.aset.findUnique.mockResolvedValueOnce({
                id: "a1",
                nama: "Meja",
                lokasi: "Ruang Kelas 5",
                kondisi: "Rusak Berat",
                statusAset: "dihapuskan",
            })
            const disposedRes = await postMutasiAset(
                new NextRequest("http://localhost:3000/api/aset/mutasi", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ asetId: "a1", jenis: "MUTASI_LOKASI", lokasiBaru: "Gudang" }),
                })
            )
            expect(disposedRes.status).toBe(409)

            mockGetServerSession.mockResolvedValueOnce({ user: { id: "g5", role: "guru", kelas: 5 } })
            mockPrisma.$transaction.mockImplementationOnce(async (cb: (tx: typeof mockPrisma) => Promise<unknown>) => cb(mockPrisma))
            mockPrisma.aset.findUnique.mockResolvedValueOnce({
                id: "a2",
                nama: "Proyektor",
                lokasi: "Ruang Kelas 2",
                kondisi: "Baik",
                statusAset: "aktif",
            })
            const crossRoomRes = await postMutasiAset(
                new NextRequest("http://localhost:3000/api/aset/mutasi", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ asetId: "a2", jenis: "UBAH_KONDISI", kondisiBaru: "Rusak Ringan" }),
                })
            )
            expect(crossRoomRes.status).toBe(403)
        })
    })
})
