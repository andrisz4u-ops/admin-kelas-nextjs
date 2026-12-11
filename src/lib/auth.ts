import type { NextAuthOptions } from "next-auth"
import CredentialsProvider from "next-auth/providers/credentials"
import { prisma } from "./prisma"
import bcrypt from "bcryptjs"
import { rateLimit } from "./rateLimit"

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

                // Capture IP address
                let ip = "unknown"
                if (req?.headers) {
                    const headers = req.headers as Record<string, string | undefined> & { get?: (key: string) => string | null }
                    ip = headers.get?.("x-forwarded-for") ||
                        headers["x-forwarded-for"] ||
                        headers.get?.("x-real-ip") ||
                        headers["x-real-ip"] ||
                        "unknown"

                    if (ip.includes(",")) {
                        ip = ip.split(",")[0].trim()
                    }
                }

                const limiter = rateLimit(`login:${ip}:${credentials.username}`, { intervalMs: 60 * 1000, maxRequests: 10 })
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
                if (typeof session.tokenVersion === "number") {
                    token.tokenVersion = session.tokenVersion
                }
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
