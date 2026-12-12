import type { NextAuthOptions } from "next-auth"
import CredentialsProvider from "next-auth/providers/credentials"
import crypto from "crypto"
import { prisma } from "./prisma"
import bcrypt from "bcryptjs"
import { rateLimitDistributed, getClientIp } from "./rateLimit"

const TOKEN_VERSION_PROOF_TTL_SEC = 120

function getNextAuthSecret(): string {
    const secret = process.env.NEXTAUTH_SECRET?.trim()
    if (!secret) {
        throw new Error("NEXTAUTH_SECRET environment variable is required")
    }
    return secret
}

export function signTokenVersionProof(userId: string, tokenVersion: number): string {
    const exp = Math.floor(Date.now() / 1000) + TOKEN_VERSION_PROOF_TTL_SEC
    const payload = `${userId}:${tokenVersion}:${exp}`
    const sig = crypto.createHmac("sha256", getNextAuthSecret()).update(payload).digest("hex")
    return `${exp}.${sig}`
}

export function verifyTokenVersionProof(userId: string, tokenVersion: number, proof: unknown): boolean {
    if (typeof proof !== "string" || !userId || !Number.isInteger(tokenVersion)) {
        return false
    }
    const dotIdx = proof.indexOf(".")
    if (dotIdx <= 0) {
        return false
    }
    const expStr = proof.slice(0, dotIdx)
    const sigHex = proof.slice(dotIdx + 1)
    const exp = Number(expStr)
    if (!Number.isInteger(exp) || exp < Math.floor(Date.now() / 1000)) {
        return false
    }
    if (!/^[0-9a-f]{64}$/i.test(sigHex)) {
        return false
    }

    let secret: string
    try {
        secret = getNextAuthSecret()
    } catch {
        return false
    }

    const expectedHex = crypto
        .createHmac("sha256", secret)
        .update(`${userId}:${tokenVersion}:${exp}`)
        .digest("hex")

    const providedBuf = Buffer.from(sigHex, "hex")
    const expectedBuf = Buffer.from(expectedHex, "hex")
    if (providedBuf.length !== expectedBuf.length) {
        return false
    }
    return crypto.timingSafeEqual(providedBuf, expectedBuf)
}

export const authOptions: NextAuthOptions = {
    providers: [
        CredentialsProvider({
            name: "credentials",
            credentials: {
                username: { label: "Username", type: "text" },
                password: { label: "Password", type: "password" }
            },
            async authorize(credentials, req) {
                if (!credentials?.username || !credentials?.password) {
                    return null
                }

                // Capture IP address via shared helper
                const ip = req?.headers ? getClientIp(req) : "unknown"

                // Secondary per-IP rate limit to block password spraying across usernames
                const ipLimiter = await rateLimitDistributed(`login-ip:${ip}`, 25, 15 * 60 * 1000)
                if (!ipLimiter.success) {
                    throw new Error("Terlalu banyak percobaan login dari jaringan Anda. Silakan coba lagi dalam beberapa menit.")
                }

                const limiter = await rateLimitDistributed(`login:${ip}:${credentials.username}`, 10, 60 * 1000)
                if (!limiter.success) {
                    throw new Error("Terlalu banyak percobaan login. Silakan coba lagi dalam 1 menit.")
                }

                const user = await prisma.user.findUnique({
                    where: { username: credentials.username }
                })

                if (!user) {
                    return null
                }

                if (user.isActive === false) {
                    throw new Error("Akun Anda telah dinonaktifkan oleh Administrator.")
                }

                const isValid = await bcrypt.compare(credentials.password, user.password)

                if (!isValid) {
                    return null
                }

                return {
                    id: user.id,
                    name: user.name,
                    username: user.username,
                    role: user.role,
                    kelas: user.kelas,
                    fotoProfilUrl: user.fotoProfilUrl,
                    mapelDiampu: user.mapelDiampu,
                    tokenVersion: user.tokenVersion,
                    loginIp: ip
                } as {
                    id: string
                    name: string
                    username: string
                    role: string
                    kelas: number | null
                    fotoProfilUrl: string | null
                    mapelDiampu: string | null
                    tokenVersion: number
                    loginIp: string
                }
            }
        })
    ],
    callbacks: {
        async jwt({ token, user, trigger, session }) {
            if (user) {
                const u = user as typeof user & { tokenVersion?: number }
                token.id = user.id
                token.username = user.username
                token.role = user.role
                token.kelas = user.kelas
                token.fotoProfilUrl = user.fotoProfilUrl?.startsWith("data:")
                    ? `/api/avatar?userId=${user.id}`
                    : user.fotoProfilUrl
                token.mapelDiampu = user.mapelDiampu
                token.tokenVersion = u.tokenVersion ?? 1
                token.lastCheckedAt = Date.now()
            }
            if (trigger === "update" && session) {
                if (session.name) token.name = session.name
                if (session.fotoProfilUrl !== undefined) {
                    if (session.fotoProfilUrl && session.fotoProfilUrl.startsWith("data:")) {
                        token.fotoProfilUrl = `/api/avatar?userId=${token.id}&t=${Date.now()}`
                    } else {
                        token.fotoProfilUrl = session.fotoProfilUrl
                    }
                }
                if (
                    typeof session.tokenVersion === "number" &&
                    token.id &&
                    verifyTokenVersionProof(String(token.id), session.tokenVersion, session.versionProof)
                ) {
                    token.tokenVersion = session.tokenVersion
                }
                // Force immediate DB check on session update
                token.lastCheckedAt = 0
            }
            // Periodically verify active status & tokenVersion (every 60s) to enforce soft-delete & password revocation
            const lastChecked = typeof token.lastCheckedAt === "number" ? token.lastCheckedAt : 0
            if (token.id && Date.now() - lastChecked > 60_000) {
                try {
                    const dbUser = await prisma.user.findUnique({
                        where: { id: String(token.id) },
                        select: { isActive: true, tokenVersion: true, role: true, kelas: true, mapelDiampu: true },
                    })
                    if (!dbUser || !dbUser.isActive || (typeof token.tokenVersion === "number" && dbUser.tokenVersion !== token.tokenVersion)) {
                        return {} as typeof token
                    }
                    token.role = dbUser.role
                    token.kelas = dbUser.kelas
                    token.mapelDiampu = dbUser.mapelDiampu
                    token.lastCheckedAt = Date.now()
                } catch {
                    // Preserve token on transient DB hiccup
                }
            }
            return token
        },
        async session({ session, token }) {
            if (!token?.id) {
                return { ...session, user: undefined } as unknown as typeof session
            }
            if (session.user) {
                session.user.id = token.id as string
                session.user.username = token.username as string
                session.user.role = token.role as string
                session.user.kelas = token.kelas as number | null
                session.user.fotoProfilUrl = token.fotoProfilUrl as string | null
                session.user.mapelDiampu = token.mapelDiampu as string | null
            }
            return session
        }
    },
    pages: {
        signIn: "/login"
    },
    session: {
        strategy: "jwt",
        maxAge: 7 * 24 * 60 * 60, // 7 days
    },
    events: {
        async signIn({ user }) {
            try {
                // Retrieve IP passed from authorize
                const userWithIp = user as { loginIp?: string }
                const ip = userWithIp.loginIp || "unknown"

                await prisma.activityLog.create({
                    data: {
                        userId: user.id,
                        action: "LOGIN",
                        details: `Login sebagai ${user.role}`,
                        ipAddress: ip
                    }
                })
            } catch (error) {
                console.error("Failed to log sign in:", error)
            }
        },
        async signOut({ token }) {
            try {
                if (token && token.sub) {
                    await prisma.activityLog.create({
                        data: {
                            userId: token.sub, // 'sub' is the user ID in JWT
                            action: "LOGOUT",
                            details: "Logout dari sistem",
                        }
                    })
                }
            } catch (error) {
                console.error("Failed to log sign out:", error)
            }
        }
    },
    secret: process.env.NEXTAUTH_SECRET
}
