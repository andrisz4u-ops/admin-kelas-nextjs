import { NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { rateLimit } from "@/lib/rateLimit"
import { detectImageMimeFromBuffer, MAX_IMAGE_BYTES, hasActiveSession } from "@/lib/security"

export const dynamic = "force-dynamic"

export async function POST(request: Request) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }

        const limiter = rateLimit(`upload:${session.user.id}`, {
            intervalMs: 60 * 1000,
            maxRequests: 15,
        })
        if (!limiter.success) {
            return NextResponse.json(
                { error: "Terlalu banyak permintaan upload. Coba lagi dalam 1 menit." },
                { status: 429 }
            )
        }

        const formData = await request.formData()
        const file = formData.get("file")

        if (!file || !(file instanceof File)) {
            return NextResponse.json({ error: "File tidak ditemukan." }, { status: 400 })
        }

        if (file.size === 0 || file.size > MAX_IMAGE_BYTES) {
            return NextResponse.json(
                { error: "Ukuran file tidak valid (maksimal 2MB)." },
                { status: 400 }
            )
        }

        const buffer = Buffer.from(await file.arrayBuffer())
        if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) {
            return NextResponse.json(
                { error: "Ukuran file terlalu besar (maksimal 2MB)." },
                { status: 400 }
            )
        }

        // Verify actual file signature (magic bytes), ignoring untrusted client file.type
        const detectedMime = detectImageMimeFromBuffer(buffer)
        if (!detectedMime) {
            return NextResponse.json(
                { error: "Tipe file tidak didukung. Hanya gambar valid (JPG, PNG, WEBP, GIF) yang diizinkan." },
                { status: 400 }
            )
        }

        const base64Data = buffer.toString("base64")
        const dataUrl = `data:${detectedMime};base64,${base64Data}`

        return NextResponse.json({
            message: "Success",
            url: dataUrl,
        })
    } catch (error) {
        console.error("Error occurred in upload:", error)
        return NextResponse.json({ error: "Gagal mengunggah berkas." }, { status: 500 })
    }
}
