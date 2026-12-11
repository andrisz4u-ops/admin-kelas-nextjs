import { NextRequest, NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { detectImageMimeFromBuffer, MAX_IMAGE_BYTES, hasActiveSession } from "@/lib/security"

export const dynamic = "force-dynamic"

const SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox",
    "Cache-Control": "private, max-age=3600",
}

export async function GET(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return new NextResponse("Unauthorized", { status: 401 })
        }

        const { searchParams } = new URL(request.url)
        const userId = searchParams.get("userId")

        if (!userId) {
            return new NextResponse("Missing userId parameter", { status: 400 })
        }

        const user = await prisma.user.findUnique({
            where: { id: userId },
            select: { fotoProfilUrl: true },
        })

        const fallbackUrl = new URL("/logo-sekolah.png", request.url)

        if (!user || !user.fotoProfilUrl) {
            return NextResponse.redirect(fallbackUrl)
        }

        const rawUrl = user.fotoProfilUrl.trim()

        // Serve only validated raster base64 images (never HTML or SVG)
        if (rawUrl.startsWith("data:")) {
            const matches = rawUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/i)
            if (matches) {
                const buffer = Buffer.from(matches[2].replace(/\s+/g, ""), "base64")
                if (buffer.length > 0 && buffer.length <= MAX_IMAGE_BYTES) {
                    const detectedMime = detectImageMimeFromBuffer(buffer)
                    if (detectedMime) {
                        return new NextResponse(new Uint8Array(buffer), {
                            status: 200,
                            headers: {
                                "Content-Type": detectedMime,
                                ...SECURITY_HEADERS,
                            },
                        })
                    }
                }
            }
            return NextResponse.redirect(fallbackUrl)
        }

        // Only allow safe static local image paths (never /api/* or external open redirects)
        if (
            rawUrl === "/logo-sekolah.png" ||
            (/^\/uploads\/[A-Za-z0-9._-]+\.(jpg|jpeg|png|webp|gif)$/i.test(rawUrl) && !rawUrl.includes(".."))
        ) {
            return NextResponse.redirect(new URL(rawUrl, request.url))
        }

        return NextResponse.redirect(fallbackUrl)
    } catch (error) {
        console.error("Error serving avatar:", error)
        return new NextResponse("Internal server error", { status: 500 })
    }
}
