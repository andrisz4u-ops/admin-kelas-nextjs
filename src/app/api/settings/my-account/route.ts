import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { getServerSession } from "next-auth"
import { authOptions, signTokenVersionProof } from "@/lib/auth"
import bcrypt from "bcryptjs"
import { validateProfilePhotoUrl, hasActiveSession } from "@/lib/security"
import { rateLimitDistributed } from "@/lib/rateLimit"
import { logActivity, extractRequestIp } from "@/lib/activityLog"

export const dynamic = 'force-dynamic'

// GET current user's account info
export async function GET() {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }

        const user = await prisma.user.findUnique({
            where: { id: session.user.id },
            select: {
                id: true,
                name: true,
                username: true,
                role: true,
                nip: true,
                kelas: true,
                mapelDiampu: true,
                fotoProfilUrl: true
            }
        })

        if (!user) {
            return NextResponse.json({ error: "User not found" }, { status: 404 })
        }

        return NextResponse.json(user)
    } catch (error) {
        console.error("Error fetching my account:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}

// POST update current user's account (password, name, etc.)
export async function POST(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }

        // Rate limit account/password updates per user (10 attempts per 5 minutes)
        const rl = await rateLimitDistributed(`my-account:${session.user.id}`, 10, 5 * 60 * 1000)
        if (!rl.success) {
            return NextResponse.json(
                { error: "Terlalu banyak percobaan pembaruan akun. Coba lagi beberapa menit lagi." },
                { status: 429 }
            )
        }

        const { name, username, currentPassword, newPassword, fotoProfilUrl } = await request.json()

        // Prepare update data
        const updateData: Record<string, unknown> = {}

        // Update name if provided
        if (name && name.trim() !== "") {
            updateData.name = name.trim()
        }

        // Update username if provided (admin only can change their own username)
        if (username && username.trim() !== "" && session.user.role === "admin") {
            // Check if username is already taken by another user
            const existingUser = await prisma.user.findFirst({
                where: {
                    username: username.trim(),
                    id: { not: session.user.id }
                }
            })
            if (existingUser) {
                return NextResponse.json({ error: "Username sudah digunakan" }, { status: 400 })
            }
            updateData.username = username.trim()
        }

        // Update password if provided
        if (newPassword && newPassword.trim() !== "") {
            if (newPassword.trim().length < 6) {
                return NextResponse.json({ error: "Password baru minimal harus 6 karakter (tanpa spasi kosong)" }, { status: 400 })
            }

            // Verify current password first
            if (!currentPassword) {
                return NextResponse.json({ error: "Password lama diperlukan untuk mengubah password" }, { status: 400 })
            }

            const user = await prisma.user.findUnique({
                where: { id: session.user.id },
                select: { password: true }
            })

            if (!user) {
                return NextResponse.json({ error: "User not found" }, { status: 404 })
            }

            const isValidPassword = await bcrypt.compare(currentPassword, user.password)
            if (!isValidPassword) {
                return NextResponse.json({ error: "Password lama tidak sesuai" }, { status: 400 })
            }

            // Hash new password and bump tokenVersion to invalidate old device sessions
            updateData.password = await bcrypt.hash(newPassword.trim(), 10)
            updateData.tokenVersion = { increment: 1 }
        }

        // Update profile photo if provided (allow validated raster image data URL, safe static path, or null)
        if (fotoProfilUrl !== undefined) {
            const photoValidation = validateProfilePhotoUrl(fotoProfilUrl)
            if (!photoValidation.valid) {
                return NextResponse.json({ error: photoValidation.error }, { status: 400 })
            }
            updateData.fotoProfilUrl = photoValidation.normalized
        }

        // Only update if there's something to update
        if (Object.keys(updateData).length === 0) {
            return NextResponse.json({ error: "Tidak ada data yang diubah" }, { status: 400 })
        }

        const updatedUser = await prisma.user.update({
            where: { id: session.user.id },
            data: updateData,
            select: {
                id: true,
                name: true,
                username: true,
                role: true,
                nip: true,
                kelas: true,
                mapelDiampu: true,
                fotoProfilUrl: true,
                tokenVersion: true,
            }
        })

        const passwordChanged = Boolean(updateData.password)
        const versionProof = passwordChanged
            ? signTokenVersionProof(session.user.id, updatedUser.tokenVersion)
            : undefined

        await logActivity({
            userId: session.user.id,
            action: "UPDATE",
            details: `Memperbarui profil akun sendiri (${updatedUser.username})${passwordChanged ? " termasuk penggantian password" : ""}`,
            metadata: { fields: Object.keys(updateData).filter((k) => k !== "password") },
            ipAddress: extractRequestIp(request.headers),
        })

        return NextResponse.json({
            success: true,
            message: "Akun berhasil diperbarui",
            user: updatedUser,
            ...(passwordChanged
                ? { tokenVersion: updatedUser.tokenVersion, versionProof }
                : {}),
        })
    } catch (error) {
        console.error("Error updating my account:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}
