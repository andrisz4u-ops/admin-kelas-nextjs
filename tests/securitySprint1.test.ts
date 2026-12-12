import fs from "node:fs"
import path from "node:path"
import { describe, it, expect } from "vitest"
import {
    canTeachMapel,
    checkHomeroomWriteAccess,
    checkAcademicWriteAccess,
    detectImageMimeFromBuffer,
    validateProfilePhotoUrl,
    sanitizeFilename,
    parseIndonesianNumber,
} from "@/lib/security"

// Valid minimal 1x1 PNG bytes
const VALID_PNG_BASE64 =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="

describe("Sprint 1 Security & Data Integrity Guards", () => {
    describe("RBAC Helpers (IDOR & Read-Only Enforcement)", () => {
        it("blocks pengawas and kepsek from homeroom and academic writes", () => {
            expect(checkHomeroomWriteAccess({ role: "pengawas", kelas: null }, 5)).toMatchObject({
                allowed: false,
                status: 403,
            })
            expect(checkHomeroomWriteAccess({ role: "kepsek", kelas: null }, 5)).toMatchObject({
                allowed: false,
                status: 403,
            })
            expect(checkAcademicWriteAccess({ role: "pengawas", kelas: null }, 5, "Matematika")).toMatchObject({
                allowed: false,
                status: 403,
            })
        })

        it("enforces strict class isolation for homeroom guru (including null kelas)", () => {
            expect(checkHomeroomWriteAccess({ role: "guru", kelas: 5 }, 5)).toEqual({ allowed: true })
            expect(checkHomeroomWriteAccess({ role: "guru", kelas: 5 }, 1)).toMatchObject({
                allowed: false,
                status: 403,
            })
            expect(checkHomeroomWriteAccess({ role: "guru", kelas: null }, 1)).toMatchObject({
                allowed: false,
                status: 403,
            })
            expect(checkHomeroomWriteAccess({ role: "guru_mapel", kelas: null }, 5)).toMatchObject({
                allowed: false,
                status: 403,
            })
        })

        it("enforces mapelDiampu strictly for guru_mapel and blocks null/empty bypass", () => {
            expect(canTeachMapel(null, "PAI")).toBe(false)
            expect(canTeachMapel("", "PAI")).toBe(false)
            expect(canTeachMapel("PAI", "PAI & BP")).toBe(true)
            expect(canTeachMapel("PAI", "PAIBP")).toBe(true)
            expect(canTeachMapel("PAI", "Matematika")).toBe(false)
            expect(canTeachMapel("AKPK", "AKPK")).toBe(true)
            expect(canTeachMapel("AKPK", "PAI")).toBe(false)

            expect(
                checkAcademicWriteAccess({ role: "guru_mapel", kelas: null, mapelDiampu: null }, 5, "Matematika")
            ).toMatchObject({ allowed: false, status: 403 })
            expect(
                checkAcademicWriteAccess({ role: "guru_mapel", kelas: null, mapelDiampu: "PAI" }, 3, "PAI")
            ).toEqual({ allowed: true })
            expect(
                checkAcademicWriteAccess({ role: "guru_mapel", kelas: null, mapelDiampu: "PAI" }, 3, "Matematika")
            ).toMatchObject({ allowed: false, status: 403 })
        })
    })

    describe("Avatar XSS, Magic Bytes & Open Redirect Prevention", () => {
        it("rejects HTML, SVG, external URLs, and internal API redirects", () => {
            const htmlPayload = `data:text/html;base64,${Buffer.from("<script>alert(1)</script>").toString("base64")}`
            const svgPayload = `data:image/svg+xml;base64,${Buffer.from("<svg onload=alert(1)>").toString("base64")}`
            const fakeJpeg = `data:image/jpeg;base64,${Buffer.from("<script>alert(1)</script>").toString("base64")}`

            expect(validateProfilePhotoUrl(htmlPayload).valid).toBe(false)
            expect(validateProfilePhotoUrl(svgPayload).valid).toBe(false)
            expect(validateProfilePhotoUrl(fakeJpeg).valid).toBe(false)
            expect(validateProfilePhotoUrl("https://evil.example.com/phish").valid).toBe(false)
            expect(validateProfilePhotoUrl("/api/force-seed").valid).toBe(false)
            expect(validateProfilePhotoUrl("//evil.example.com/x.png").valid).toBe(false)
            expect(validateProfilePhotoUrl("/uploads/../.env").valid).toBe(false)
        })

        it("accepts genuine raster PNG data URLs and safe local image paths", () => {
            const validPng = `data:image/png;base64,${VALID_PNG_BASE64}`
            const result = validateProfilePhotoUrl(validPng)
            expect(result.valid).toBe(true)
            expect(detectImageMimeFromBuffer(Buffer.from(VALID_PNG_BASE64, "base64"))).toBe("image/png")

            expect(validateProfilePhotoUrl("/logo-sekolah.png")).toEqual({
                valid: true,
                normalized: "/logo-sekolah.png",
            })
            expect(validateProfilePhotoUrl("/uploads/1769313158401_lutfi.jpg")).toEqual({
                valid: true,
                normalized: "/uploads/1769313158401_lutfi.jpg",
            })
            expect(validateProfilePhotoUrl(null)).toEqual({ valid: true, normalized: null })
        })
    })

    describe("Filename Sanitization & Indonesian Rupiah Parser", () => {
        it("sanitizes Content-Disposition filenames against header injection", () => {
            expect(sanitizeFilename('2026-10-01"\r\nX-Injected: yes')).not.toMatch(/[\r\n"]/)
            expect(sanitizeFilename("../../../etc/passwd")).not.toContain("..")
        })

        it("accurately parses Indonesian Rupiah formats without turning 1.500.000 into 1.5", () => {
            expect(parseIndonesianNumber("1.500.000")).toBe(1500000)
            expect(parseIndonesianNumber("Rp 1.500.000")).toBe(1500000)
            expect(parseIndonesianNumber("Rp. 1.500.000,-")).toBe(1500000)
            expect(parseIndonesianNumber("1.500.000,50")).toBe(1500000.5)
            expect(parseIndonesianNumber("250.000")).toBe(250000)
            expect(parseIndonesianNumber("1,500,000")).toBe(1500000)
            expect(parseIndonesianNumber("1,500,000.25")).toBe(1500000.25)
            expect(parseIndonesianNumber("1500.5")).toBe(1500.5)
            expect(parseIndonesianNumber(3750000)).toBe(3750000)
            expect(parseIndonesianNumber({ formula: "A1*B1", result: 2500000 })).toBe(2500000)
            expect(parseIndonesianNumber({ richText: [{ text: "Rp 850.000" }] })).toBe(850000)
            expect(parseIndonesianNumber("")).toBeNull()
        })
    })

    describe("Removed Dangerous Endpoints & Legacy Prisma Scripts", () => {
        it("ensures legacy dead API routes and hardcoded-credential prisma scripts are removed", () => {
            const root = process.cwd()
            const removedPaths = [
                "src/app/api/force-seed/route.ts",
                "src/app/api/fix-duplicates/route.ts",
                "src/app/api/upload/route.ts",
                "prisma/add-kepsek.ts",
                "prisma/reset-admin.js",
                "prisma/check-admin.js",
                "prisma/check-users.js",
                "prisma/cleanup-absensi.ts",
            ]
            for (const rel of removedPaths) {
                expect(fs.existsSync(path.join(root, rel))).toBe(false)
            }
        })
    })
})
