import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import bcrypt from "bcryptjs"
import { validateProfilePhotoUrl } from "@/lib/security"

// GET all kepsek and pengawas accounts
export async function GET() {
    try {
        const session = await getServerSession(authOptions)
        if (!session || session.user.role !== "admin") {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }

        const accounts = await prisma.user.findMany({
            where: {
                OR: [
                    { role: { in: ["kepsek", "pengawas", "guru_mapel"] } },
                    { role: "guru", kelas: null } // Include guru without class (Staff/Penjaga)
                ]
            },
            select: {
                id: true,
                name: true,
                username: true,
                role: true,
                mapelDiampu: true,
                nip: true,
                fotoProfilUrl: true
            },
            orderBy: { role: "asc" }
        })

        return NextResponse.json(accounts)
    } catch (error) {
        console.error("Error fetching special accounts:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}

// POST update special accounts (create or update)
export async function POST(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        if (!session) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }
        if (session.user.role !== "admin") {
            return NextResponse.json({ error: "Forbidden" }, { status: 403 })
        }

        const { accounts } = await request.json()
        if (!Array.isArray(accounts)) {
            return NextResponse.json({ error: "Payload accounts harus berupa array" }, { status: 400 })
        }

        // Pre-validate & pre-hash passwords outside the DB transaction
        const preparedOps: Array<
            | { type: "update"; id: string; data: Record<string, unknown> }
            | {
                  type: "create"
                  data: {
                      name: string
                      username: string
                      password: string
                      role: string
                      nip: string | null
                      fotoProfilUrl: string | null
                      mapelDiampu?: string
                  }
              }
        > = []

        for (const account of accounts) {
            const { id, name, username, password, role, mapelDiampu, nip, fotoProfilUrl } = account

            if (!["kepsek", "pengawas", "guru_mapel", "guru"].includes(role)) {
                continue
            }

            let validatedPhoto: string | null | undefined = undefined
            if (fotoProfilUrl !== undefined) {
                const photoCheck = validateProfilePhotoUrl(fotoProfilUrl)
                if (!photoCheck.valid) {
                    return NextResponse.json({ error: photoCheck.error }, { status: 400 })
                }
                validatedPhoto = photoCheck.normalized
            }

            if (id) {
                const existingTarget = await prisma.user.findUnique({
                    where: { id },
                    select: { id: true, role: true, username: true }
                })
                if (!existingTarget) {
                    return NextResponse.json({ error: "Akun tidak ditemukan" }, { status: 404 })
                }
                if (existingTarget.role === "admin" || existingTarget.username === "admin") {
                    return NextResponse.json({ error: "Akun admin tidak dapat dimodifikasi melalui endpoint ini" }, { status: 403 })
                }

                const updateData: Record<string, unknown> = {
                    name,
                    username,
                    nip
                }
                if (password && password.trim() !== "") {
                    updateData.password = await bcrypt.hash(password.trim(), 10)
                }
                if (validatedPhoto !== undefined) {
                    updateData.fotoProfilUrl = validatedPhoto
                }
                if (role === "guru_mapel" && mapelDiampu !== undefined) {
                    updateData.mapelDiampu = mapelDiampu
                }
                preparedOps.push({ type: "update", id, data: updateData })
            } else if (username && name) {
                const hashedPassword = await bcrypt.hash((password && password.trim()) || "password123", 10)
                preparedOps.push({
                    type: "create",
                    data: {
                        name,
                        username,
                        password: hashedPassword,
                        role,
                        nip: nip || null,
                        fotoProfilUrl: validatedPhoto ?? null,
                        mapelDiampu: role === "guru_mapel" ? mapelDiampu : undefined
                    }
                })
            }
        }

        await prisma.$transaction(async (tx) => {
            for (const op of preparedOps) {
                if (op.type === "update") {
                    await tx.user.update({ where: { id: op.id }, data: op.data })
                } else {
                    await tx.user.create({ data: op.data })
                }
            }
        })

        return NextResponse.json({ success: true })
    } catch (error) {
        console.error("Error updating special accounts:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}

// DELETE permanently remove an account
export async function DELETE(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        if (!session || session.user.role !== "admin") {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }

        const { id } = await request.json()

        if (!id) {
            return NextResponse.json({ error: "ID akun harus disertakan" }, { status: 400 })
        }

        // Fetch the user to validate
        const user = await prisma.user.findUnique({ where: { id } })
        if (!user) {
            return NextResponse.json({ error: "Akun tidak ditemukan" }, { status: 404 })
        }

        // Protect admin account
        if (user.username === "admin" || user.role === "admin") {
            return NextResponse.json({ error: "Akun admin tidak dapat dihapus" }, { status: 403 })
        }

        // Delete the user (cascade will handle activity logs)
        await prisma.user.delete({ where: { id } })

        return NextResponse.json({ success: true, message: `Akun ${user.name} berhasil dihapus` })
    } catch (error) {
        console.error("Error deleting account:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}
