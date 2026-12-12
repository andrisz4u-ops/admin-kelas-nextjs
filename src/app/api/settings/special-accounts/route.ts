import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import bcrypt from "bcryptjs"
import crypto from "crypto"
import { validateProfilePhotoUrl, hasActiveSession, isPrismaErrorCode } from "@/lib/security"
import { logActivity, extractRequestIp } from "@/lib/activityLog"

// GET all kepsek and pengawas accounts
export async function GET() {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }
        if (session.user.role !== "admin") {
            return NextResponse.json({ error: "Forbidden" }, { status: 403 })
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
                isActive: true,
                fotoProfilUrl: true
            },
            orderBy: { role: "asc" }
        })

        const sanitizedAccounts = accounts.map((acc) => ({
            ...acc,
            fotoProfilUrl: acc.fotoProfilUrl
                ? acc.fotoProfilUrl.startsWith("data:")
                    ? `/api/avatar?userId=${acc.id}`
                    : acc.fotoProfilUrl
                : null,
        }))

        return NextResponse.json(sanitizedAccounts)
    } catch (error) {
        console.error("Error fetching special accounts:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}

// POST update special accounts (create or update)
export async function POST(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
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

        // Batch-fetch all referenced existing users in a single query (eliminates N+1)
        const targetIds = Array.from(
            new Set(
                accounts
                    .filter(
                        (a: Record<string, unknown>) =>
                            a &&
                            typeof a.id === "string" &&
                            a.id.trim() !== "" &&
                            typeof a.role === "string" &&
                            ["kepsek", "pengawas", "guru_mapel", "guru"].includes(a.role)
                    )
                    .map((a: Record<string, unknown>) => String(a.id))
            )
        )
        const existingTargets =
            targetIds.length > 0
                ? await prisma.user.findMany({
                      where: { id: { in: targetIds } },
                      select: { id: true, role: true, username: true },
                  })
                : []
        const existingById = new Map(existingTargets.map((u) => [u.id, u]))

        for (const account of accounts) {
            const { id, name, username, password, role, mapelDiampu, nip, fotoProfilUrl, isActive } = account

            if (!["kepsek", "pengawas", "guru_mapel", "guru"].includes(role)) {
                continue
            }

            if (password && typeof password === "string" && password.trim() !== "" && password.trim().length < 6) {
                return NextResponse.json(
                    { error: `Password untuk ${name || username || "akun"} minimal harus 6 karakter.` },
                    { status: 400 }
                )
            }

            let validatedPhoto: string | null | undefined = undefined
            if (fotoProfilUrl !== undefined) {
                if (typeof fotoProfilUrl === "string" && /^\/api\/avatar\?userId=[A-Za-z0-9_-]+(&t=\d+)?$/.test(fotoProfilUrl.trim())) {
                    validatedPhoto = undefined
                } else {
                    const photoCheck = validateProfilePhotoUrl(fotoProfilUrl)
                    if (!photoCheck.valid) {
                        return NextResponse.json({ error: photoCheck.error }, { status: 400 })
                    }
                    validatedPhoto = photoCheck.normalized
                }
            }

            if (id) {
                const existingTarget = existingById.get(id)
                if (!existingTarget) {
                    return NextResponse.json({ error: "Akun tidak ditemukan" }, { status: 404 })
                }
                if (existingTarget.role === "admin" || existingTarget.username === "admin") {
                    return NextResponse.json({ error: "Akun admin tidak dapat dimodifikasi melalui endpoint ini" }, { status: 403 })
                }

                const updateData: Record<string, unknown> = {
                    name,
                    username,
                    nip: nip ?? null,
                }
                if (typeof isActive === "boolean" && !["kepsek", "pengawas", "admin"].includes(existingTarget.role)) {
                    updateData.isActive = isActive
                    if (!isActive) {
                        updateData.tokenVersion = { increment: 1 }
                    }
                }
                if (password && password.trim() !== "") {
                    updateData.password = await bcrypt.hash(password.trim(), 10)
                    updateData.tokenVersion = { increment: 1 }
                }
                if (validatedPhoto !== undefined) {
                    updateData.fotoProfilUrl = validatedPhoto
                }
                if (existingTarget.role === "guru_mapel" && mapelDiampu !== undefined) {
                    updateData.mapelDiampu = mapelDiampu
                }
                preparedOps.push({ type: "update", id, data: updateData })
            } else if (username && name) {
                const rawPassword =
                    typeof password === "string" && password.trim() !== ""
                        ? password.trim()
                        : crypto.randomBytes(12).toString("base64url")
                const hashedPassword = await bcrypt.hash(rawPassword, 10)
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

        await logActivity({
            userId: session.user.id,
            action: "UPDATE",
            details: `Memperbarui akun khusus/guru mapel (${preparedOps.length} akun diproses)`,
            metadata: { processed: preparedOps.length },
            ipAddress: extractRequestIp(request.headers),
        })

        return NextResponse.json({ success: true })
    } catch (error) {
        if (isPrismaErrorCode(error, "P2002")) {
            return NextResponse.json({ error: "Username sudah digunakan oleh akun lain." }, { status: 400 })
        }
        console.error("Error updating special accounts:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}

// DELETE soft-deactivate an account (preserves AbsensiGuru, NilaiAuditLog & ActivityLog history)
export async function DELETE(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }
        if (session.user.role !== "admin") {
            return NextResponse.json({ error: "Forbidden" }, { status: 403 })
        }

        const { id } = await request.json()

        if (!id) {
            return NextResponse.json({ error: "ID akun harus disertakan" }, { status: 400 })
        }

        const user = await prisma.user.findUnique({ where: { id } })
        if (!user) {
            return NextResponse.json({ error: "Akun tidak ditemukan" }, { status: 404 })
        }

        if (["admin", "kepsek", "pengawas"].includes(user.role) || user.username === "admin") {
            return NextResponse.json({ error: "Akun admin, kepala sekolah, dan pengawas tidak dapat dinonaktifkan" }, { status: 403 })
        }

        // Soft-deactivate and bump tokenVersion so existing JWTs are revoked while audit & attendance history stays intact
        await prisma.$transaction([
            prisma.user.update({
                where: { id },
                data: {
                    isActive: false,
                    tokenVersion: { increment: 1 },
                },
            }),
            prisma.activityLog.create({
                data: {
                    userId: session.user.id,
                    action: "UPDATE",
                    details: `Menonaktifkan akun ${user.name} (${user.username}) — riwayat absensi & audit tetap dipertahankan.`,
                },
            }),
        ])

        return NextResponse.json({
            success: true,
            message: `Akun ${user.name} berhasil dinonaktifkan (riwayat absensi & audit tetap aman).`,
        })
    } catch (error) {
        console.error("Error deactivating account:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}
