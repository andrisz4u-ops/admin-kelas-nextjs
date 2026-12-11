import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import bcrypt from "bcryptjs"
import { validateProfilePhotoUrl } from "@/lib/security"

export async function GET() {
    try {
        const session = await getServerSession(authOptions)
        if (!session) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }

        const isAdmin = session.user.role === "admin"

        const waliKelas = await prisma.waliKelas.findMany({
            orderBy: { kelas: "asc" },
        })

        const users = await prisma.user.findMany({
            where: { role: "guru" },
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
        if (!session) {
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
            let validatedPhoto: string | null | undefined = undefined
            if (data.fotoProfilUrl !== undefined) {
                const photoCheck = validateProfilePhotoUrl(data.fotoProfilUrl)
                if (!photoCheck.valid) {
                    return NextResponse.json({ error: photoCheck.error }, { status: 400 })
                }
                validatedPhoto = photoCheck.normalized
            }

            const updatePayload: Record<string, unknown> = {
                username: data.username,
                name: data.nama,
                nip: data.nip || null,
            }

            let createPasswordHash: string
            if (data.password && data.password.trim() !== "") {
                const hashedPassword = await bcrypt.hash(data.password.trim(), 10)
                updatePayload.password = hashedPassword
                createPasswordHash = hashedPassword
            } else {
                createPasswordHash = await bcrypt.hash("guru123", 10)
            }

            if (validatedPhoto !== undefined) {
                updatePayload.fotoProfilUrl = validatedPhoto
            }

            preparedWali.push({
                kelas: data.kelas,
                nama: data.nama,
                nip: data.nip || null,
                username: data.username,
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
                    where: { kelas: item.kelas, role: "guru" }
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

        return NextResponse.json({ message: "Saved" })
    } catch (error) {
        console.error("Error:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}
