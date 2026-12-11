import { NextResponse } from "next/server"
import type { Session } from "next-auth"
import { isExclusiveMapel } from "@/lib/mapelConfig"

export const MAX_IMAGE_BYTES = 2 * 1024 * 1024 // 2MB

export type SessionUser = Session["user"]

/**
 * Returns true only when NextAuth returned an active, non-revoked session with a valid user identity.
 * Prevents `{ ...session, user: undefined }` (returned on revoked JWT) from bypassing `!session` checks.
 */
export function hasActiveSession(session: Session | null | undefined): session is Session {
    return Boolean(session && session.user && session.user.id && session.user.role)
}

/**
 * Helpers for mapping Prisma known request errors to clean HTTP status codes.
 */
export function isPrismaErrorCode(error: unknown, code: string): boolean {
    return (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        (error as { code?: unknown }).code === code
    )
}

/**
 * Checks whether a subject name refers to an exclusive guru_mapel subject (PAI / AKPK).
 */
export function isExclusiveSubjectName(mapel: string | null | undefined): boolean {
    if (!mapel) return false
    const trimmed = mapel.trim()
    if (!trimmed) return false
    if (isExclusiveMapel(trimmed)) return true
    const lower = trimmed.toLowerCase()
    return lower === "pai" || lower.includes("pai") || lower.includes("agama islam") || lower === "akpk" || lower.includes("akpk")
}

/**
 * Validate NEXTAUTH_SECRET without ever falling back to a hardcoded secret.
 */
export function getRequiredAuthSecret(): string {
    const secret = process.env.NEXTAUTH_SECRET
    if (!secret || secret.trim().length < 16) {
        throw new Error(
            "NEXTAUTH_SECRET environment variable must be set (minimum 16 characters)."
        )
    }
    return secret
}

/**
 * Returns true for strictly read-only supervision roles.
 */
export function isReadOnlyRole(role?: string | null): boolean {
    return role === "kepsek" || role === "pengawas"
}

/**
 * Returns true if the user has one of the allowed roles.
 */
export function hasRole(role: string | null | undefined, allowed: readonly string[]): boolean {
    if (!role) return false
    return allowed.includes(role)
}

/**
 * Checks whether a guru_mapel is authorized to manage a specific subject (mapel).
 * Empty/null mapelDiampu always returns false (fail-closed).
 */
export function canTeachMapel(
    mapelDiampu: string | null | undefined,
    mapel: string | null | undefined
): boolean {
    if (!mapelDiampu || !mapel) return false
    const allowed = mapelDiampu
        .split(",")
        .map((m) => m.trim().toLowerCase())
        .filter(Boolean)
    if (allowed.length === 0) return false

    const target = mapel.trim().toLowerCase()
    if (!target) return false

    return allowed.some((a) => {
        if (target === a) return true
        const aIsPai = a === "pai" || a.includes("pai") || a.includes("agama islam")
        const targetIsPai = target === "pai" || target.includes("pai") || target.includes("agama islam")
        if (aIsPai && targetIsPai) {
            return true
        }
        const aIsAkpk = a === "akpk" || a.includes("akpk")
        const targetIsAkpk = target === "akpk" || target.includes("akpk")
        if (aIsAkpk && targetIsAkpk) {
            return true
        }
        const aIsPjok = a === "pjok" || a === "penjas" || a.includes("pjok") || a.includes("penjas")
        const targetIsPjok = target === "pjok" || target === "penjas" || target.includes("pjok") || target.includes("penjas")
        if (aIsPjok && targetIsPjok) {
            return true
        }
        return false
    })
}

/**
 * Enforces write access for homeroom-scoped resources (e.g. daily student attendance).
 * Allowed: admin, or guru strictly on their assigned kelas.
 * Denied: kepsek, pengawas, guru_mapel, guru without kelas or mismatched kelas.
 */
export function checkHomeroomWriteAccess(
    user: { role?: string | null; kelas?: number | null } | undefined,
    targetKelas: number
): { allowed: true } | { allowed: false; status: number; error: string } {
    if (!user?.role) {
        return { allowed: false, status: 401, error: "Unauthorized" }
    }
    if (isReadOnlyRole(user.role)) {
        return { allowed: false, status: 403, error: "Role Anda hanya memiliki izin baca (view-only)." }
    }
    if (!Number.isInteger(targetKelas) || targetKelas < 1 || targetKelas > 6) {
        return { allowed: false, status: 400, error: "Kelas harus berupa angka antara 1 sampai 6." }
    }
    if (user.role === "admin") {
        return { allowed: true }
    }
    if (user.role === "guru") {
        if (!user.kelas || user.kelas !== targetKelas) {
            return {
                allowed: false,
                status: 403,
                error: user.kelas
                    ? `Akses ditolak. Sebagai wali kelas ${user.kelas}, Anda tidak berhak mengubah data kelas ${targetKelas}.`
                    : "Akses ditolak. Akun guru Anda tidak memiliki penugasan kelas.",
            }
        }
        return { allowed: true }
    }
    return {
        allowed: false,
        status: 403,
        error: "Akses ditolak. Role Anda tidak berhak mengubah data ini.",
    }
}

/**
 * Enforces write access for class + subject resources (nilai, jurnal, jadwal).
 * Allowed:
 * - admin: any class & mapel
 * - guru: strictly their assigned kelas (must have non-null kelas)
 * - guru_mapel: any class 1-6, strictly for mapel they are assigned to teach
 */
export function checkAcademicWriteAccess(
    user: { role?: string | null; kelas?: number | null; mapelDiampu?: string | null } | undefined,
    targetKelas: number,
    mapel?: string | null,
    options?: { allowExclusiveForHomeroom?: boolean }
): { allowed: true } | { allowed: false; status: number; error: string } {
    if (!user?.role) {
        return { allowed: false, status: 401, error: "Unauthorized" }
    }
    if (isReadOnlyRole(user.role)) {
        return { allowed: false, status: 403, error: "Role Anda hanya memiliki izin baca (view-only)." }
    }
    if (!Number.isInteger(targetKelas) || targetKelas < 1 || targetKelas > 6) {
        return { allowed: false, status: 400, error: "Kelas harus berupa angka antara 1 sampai 6." }
    }
    if (user.role === "admin") {
        return { allowed: true }
    }
    if (user.role === "guru") {
        if (!user.kelas || user.kelas !== targetKelas) {
            return {
                allowed: false,
                status: 403,
                error: user.kelas
                    ? `Akses ditolak. Sebagai wali kelas ${user.kelas}, Anda tidak berhak mengubah data kelas ${targetKelas}.`
                    : "Akses ditolak. Akun guru Anda tidak memiliki penugasan kelas.",
            }
        }
        if (!options?.allowExclusiveForHomeroom && mapel && isExclusiveSubjectName(mapel)) {
            return {
                allowed: false,
                status: 403,
                error: `Akses ditolak. Mata pelajaran '${mapel}' dikelola secara eksklusif oleh Guru Mapel atau Admin.`,
            }
        }
        return { allowed: true }
    }
    if (user.role === "guru_mapel") {
        if (!mapel || !canTeachMapel(user.mapelDiampu, mapel)) {
            return {
                allowed: false,
                status: 403,
                error: `Akses ditolak. Anda tidak berhak mengelola mata pelajaran '${mapel || "-"}'.`,
            }
        }
        return { allowed: true }
    }
    return { allowed: false, status: 403, error: "Akses ditolak." }
}

export function forbiddenResponse(message = "Forbidden") {
    return NextResponse.json({ error: message }, { status: 403 })
}

/**
 * Detects actual raster image MIME type by inspecting magic bytes.
 * Rejects SVG, HTML, XML, and arbitrary binary files.
 */
export function detectImageMimeFromBuffer(buffer: Buffer): string | null {
    if (!buffer || buffer.length < 12) return null

    // JPEG: FF D8 FF
    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
        return "image/jpeg"
    }

    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
        buffer[0] === 0x89 &&
        buffer[1] === 0x50 &&
        buffer[2] === 0x4e &&
        buffer[3] === 0x47 &&
        buffer[4] === 0x0d &&
        buffer[5] === 0x0a &&
        buffer[6] === 0x1a &&
        buffer[7] === 0x0a
    ) {
        return "image/png"
    }

    // GIF: GIF87a or GIF89a
    if (
        buffer[0] === 0x47 &&
        buffer[1] === 0x49 &&
        buffer[2] === 0x46 &&
        buffer[3] === 0x38 &&
        (buffer[4] === 0x37 || buffer[4] === 0x39) &&
        buffer[5] === 0x61
    ) {
        return "image/gif"
    }

    // WebP: RIFF....WEBP
    if (
        buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
        buffer.subarray(8, 12).toString("ascii") === "WEBP"
    ) {
        return "image/webp"
    }

    return null
}

/**
 * Validates and normalizes fotoProfilUrl before storing in DB or serving.
 * Prevents Stored XSS (data:text/html, data:image/svg+xml) and Open Redirects.
 */
export function validateProfilePhotoUrl(
    value: unknown
): { valid: true; normalized: string | null } | { valid: false; error: string } {
    if (value === null || value === "") {
        return { valid: true, normalized: null }
    }
    if (typeof value !== "string") {
        return { valid: false, error: "Format URL foto profil tidak valid." }
    }

    const trimmed = value.trim()
    if (trimmed === "") {
        return { valid: true, normalized: null }
    }

    // Allow safe static local assets only (no /api/*, no //, no path traversal)
    if (trimmed === "/logo-sekolah.png") {
        return { valid: true, normalized: trimmed }
    }
    if (/^\/uploads\/[A-Za-z0-9._-]+\.(jpg|jpeg|png|webp|gif)$/i.test(trimmed) && !trimmed.includes("..")) {
        return { valid: true, normalized: trimmed }
    }

    // Validate base64 raster image data URL
    const match = trimmed.match(/^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/i)
    if (!match) {
        return {
            valid: false,
            error: "Foto profil harus berupa gambar JPG, PNG, WEBP, atau GIF yang valid.",
        }
    }

    const cleanBase64 = match[2].replace(/\s+/g, "")
    const buffer = Buffer.from(cleanBase64, "base64")
    if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) {
        return { valid: false, error: "Ukuran gambar maksimal 2MB." }
    }

    const detectedMime = detectImageMimeFromBuffer(buffer)
    if (!detectedMime) {
        return {
            valid: false,
            error: "Isi file tidak valid sebagai gambar JPG, PNG, WEBP, atau GIF.",
        }
    }

    return { valid: true, normalized: `data:${detectedMime};base64,${cleanBase64}` }
}

/**
 * Sanitizes filenames used in Content-Disposition headers to prevent header injection.
 */
export function sanitizeFilename(name: string, fallback = "export"): string {
    const cleaned = name
        .replace(/[\r\n"\\/:*?<>|]+/g, "_")
        .replace(/[^A-Za-z0-9._-]/g, "_")
        .replace(/_+/g, "_")
        .replace(/^[._-]+|[._-]+$/g, "")
        .slice(0, 120)
    return cleaned || fallback
}

/**
 * Sanitizes string values written to Excel cells to neutralize spreadsheet formula injection.
 */
export function sanitizeExcelCell(val: string | null | undefined): string {
    if (!val) return ""
    const str = String(val)
    if (/^[=+\-@\t\r]/.test(str)) {
        return `'${str}`
    }
    return str
}

/**
 * Extracts plain text from an ExcelJS cell value (handling richText, formula, hyperlink, primitives).
 */
export function extractExcelCellText(val: unknown): string {
    if (val === null || val === undefined) return ""
    if (typeof val === "string" || typeof val === "number" || typeof val === "boolean") {
        return String(val).trim()
    }
    if (val instanceof Date) {
        return val.toISOString().split("T")[0]
    }
    if (typeof val === "object") {
        const obj = val as Record<string, unknown>
        if ("result" in obj && obj.result !== undefined && obj.result !== null) {
            return extractExcelCellText(obj.result)
        }
        if (Array.isArray(obj.richText)) {
            return obj.richText
                .map((part) => (part && typeof part === "object" && "text" in part ? String((part as { text: unknown }).text) : ""))
                .join("")
                .trim()
        }
        if ("text" in obj && typeof obj.text === "string") {
            return obj.text.trim()
        }
    }
    return ""
}

/**
 * Safely parses Indonesian Rupiah and international number strings (e.g., "Rp 1.500.000", "1.500.000,50", "1,500,000.25", 1500000).
 */
export function parseIndonesianNumber(val: unknown): number | null {
    if (val === null || val === undefined || val === "") return null
    if (typeof val === "number") {
        return Number.isFinite(val) ? val : null
    }
    if (typeof val === "object") {
        const obj = val as Record<string, unknown>
        if ("result" in obj) {
            return parseIndonesianNumber(obj.result)
        }
        return parseIndonesianNumber(extractExcelCellText(val))
    }

    // Strip currency prefix/suffix and whitespace (e.g. "Rp.", "IDR", ",-", spaces)
    let str = String(val)
        .trim()
        .replace(/^rp\.?\s*/i, "")
        .replace(/^idr\.?\s*/i, "")
        .replace(/,-$/, "")
        .replace(/\s+/g, "")

    if (!str) return null

    // Keep only digits, sign, dots, commas
    str = str.replace(/[^0-9.,-]/g, "")
    if (!str || str === "-" || str === "." || str === ",") return null

    const hasDot = str.includes(".")
    const hasComma = str.includes(",")

    if (hasDot && hasComma) {
        // Whichever appears last is the decimal separator
        if (str.lastIndexOf(",") > str.lastIndexOf(".")) {
            // Indonesian format: 1.500.000,50
            str = str.replace(/\./g, "").replace(",", ".")
        } else {
            // US format: 1,500,000.50
            str = str.replace(/,/g, "")
        }
    } else if (hasDot) {
        const dotParts = str.split(".")
        // Multiple dots (1.500.000) or single dot with exact 3 trailing digits (250.000) -> thousands separator
        if (dotParts.length > 2 || (dotParts.length === 2 && dotParts[1].length === 3 && dotParts[0].replace("-", "").length <= 3)) {
            str = str.replace(/\./g, "")
        }
        // Otherwise treat single dot as decimal point (e.g. 1500.5 or 12.75)
    } else if (hasComma) {
        const commaParts = str.split(",")
        // Multiple commas (1,500,000) or single comma with exact 3 trailing digits (250,000) -> thousands separator
        if (commaParts.length > 2 || (commaParts.length === 2 && commaParts[1].length === 3 && commaParts[0].replace("-", "").length <= 3)) {
            str = str.replace(/,/g, "")
        } else {
            // Indonesian decimal comma (e.g. 1500,5)
            str = str.replace(",", ".")
        }
    }

    const parsed = Number(str)
    return Number.isFinite(parsed) ? parsed : null
}
