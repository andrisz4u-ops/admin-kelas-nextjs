import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import bcrypt from "bcryptjs"
import crypto from "crypto"
import { validateProfilePhotoUrl, hasActiveSession, isPrismaErrorCode } from "@/lib/security"
import { logActivity, extractRequestIp } from "@/lib/activityLog"

export async function GET() {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }

        const isAdmin = session.user.role === "admin"

        const waliKelas = await prisma.waliKelas.findMany({
            orderBy: { kelas: "asc" },
        })

        const users = await prisma.user.findMany({
            where: { role: "guru", isActive: true },
            select: {
                id: true,
                username: true,
                kelas: true,
                fotoProfilUrl: true
            }
        })

        // Combine data — expose username only to admin, never dump raw multi-MB base64 strings
        const combined = [1, 2, 3, 4, 5, 6].map(k => {
            const info = waliKelas.find(w => w.kelas === k)
            const user = users.find(u => u.kelas === k)
            const avatarUrl = user?.fotoProfilUrl
                ? user.fotoProfilUrl.startsWith("data:")
                    ? `/api/avatar?userId=${user.id}`
                    : user.fotoProfilUrl
                : ""

            return {
                kelas: k,
                nama: info?.nama || "",
                nip: info?.nip || "",
                ...(isAdmin ? { username: user?.username || `guru${k}` } : {}),
                fotoProfilUrl: avatarUrl
            }
        })

        return NextResponse.json(combined)
    } catch (error) {
        console.error("Error:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}

export async function POST(request: Request) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }
        if (session.user.role !== "admin") {
            return NextResponse.json({ error: "Forbidden" }, { status: 403 })
        }

        const { waliKelasData } = await request.json()
        if (!Array.isArray(waliKelasData)) {
            return NextResponse.json({ error: "Payload waliKelasData harus berupa array" }, { status: 400 })
        }

        // Pre-validate & pre-hash passwords outside the DB transaction
        const preparedWali: Array<{
            kelas: number
            nama: string
            nip: string | null
            username: string
            updatePayload: Record<string, unknown>
            createPasswordHash: string
            validatedPhoto: string | null | undefined
        }> = []

        for (const data of waliKelasData) {
            const parsedKelas = parseInt(String(data?.kelas), 10)
            if (Number.isNaN(parsedKelas) || parsedKelas < 1 || parsedKelas > 6) {
                return NextResponse.json({ error: "Kelas wali kelas harus antara 1 sampai 6" }, { status: 400 })
            }
            const cleanNama = typeof data?.nama === "string" ? data.nama.trim() : ""
            const cleanUsername = typeof data?.username === "string" ? data.username.trim() : `guru${parsedKelas}`
            if (!cleanUsername) {
                return NextResponse.json({ error: `Username wali kelas ${parsedKelas} tidak boleh kosong` }, { status: 400 })
            }

            let validatedPhoto: string | null | undefined = undefined
            if (data.fotoProfilUrl !== undefined) {
                // Treat server-generated avatar reference returned by GET as unchanged
                if (typeof data.fotoProfilUrl === "string" && /^\/api\/avatar\?userId=[A-Za-z0-9_-]+(&t=\d+)?$/.test(data.fotoProfilUrl.trim())) {
                    validatedPhoto = undefined
                } else {
                    const photoCheck = validateProfilePhotoUrl(data.fotoProfilUrl)
                    if (!photoCheck.valid) {
                        return NextResponse.json({ error: photoCheck.error }, { status: 400 })
                    }
                    validatedPhoto = photoCheck.normalized
                }
            }

            const updatePayload: Record<string, unknown> = {
                username: cleanUsername,
                name: cleanNama,
                nip: data.nip ? String(data.nip).trim() : null,
            }

            let createPasswordHash: string
            if (data.password && typeof data.password === "string" && data.password.trim() !== "") {
                if (data.password.trim().length < 6) {
                    return NextResponse.json(
                        { error: `Password untuk wali kelas ${parsedKelas} minimal harus 6 karakter.` },
                        { status: 400 }
                    )
                }
                const hashedPassword = await bcrypt.hash(data.password.trim(), 10)
                updatePayload.password = hashedPassword
                updatePayload.tokenVersion = { increment: 1 }
                createPasswordHash = hashedPassword
            } else {
                const generatedPassword = crypto.randomBytes(12).toString("base64url")
                createPasswordHash = await bcrypt.hash(generatedPassword, 10)
            }

            if (validatedPhoto !== undefined) {
                updatePayload.fotoProfilUrl = validatedPhoto
            }

            preparedWali.push({
                kelas: parsedKelas,
                nama: cleanNama,
                nip: data.nip ? String(data.nip).trim() : null,
                username: cleanUsername,
                updatePayload,
                createPasswordHash,
                validatedPhoto,
            })
        }

        await prisma.$transaction(async (tx) => {
            for (const item of preparedWali) {
                await tx.waliKelas.upsert({
                    where: { kelas: item.kelas },
                    update: { nama: item.nama, nip: item.nip },
                    create: { kelas: item.kelas, nama: item.nama, nip: item.nip },
                })

                const existingUser = await tx.user.findFirst({
                    where: { kelas: item.kelas, role: "guru", isActive: true }
                })

                if (existingUser) {
                    await tx.user.update({
                        where: { id: existingUser.id },
                        data: item.updatePayload
                    })
                } else {
                    await tx.user.create({
                        data: {
                            username: item.username,
                            password: item.createPasswordHash,
                            name: item.nama,
                            nip: item.nip,
                            role: "guru",
                            kelas: item.kelas,
                            fotoProfilUrl: item.validatedPhoto ?? null
                        }
                    })
                }
            }
        })

        await logActivity({
            userId: session.user.id,
            action: "UPDATE",
            details: `Memperbarui data wali kelas (${preparedWali.length} kelas)`,
            metadata: { classes: preparedWali.map((w) => w.kelas) },
            ipAddress: extractRequestIp(request.headers),
        })

        return NextResponse.json({ message: "Saved" })
    } catch (error) {
        if (isPrismaErrorCode(error, "P2002")) {
            return NextResponse.json({ error: "Username sudah digunakan oleh akun lain." }, { status: 400 })
        }
        console.error("Error:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}
