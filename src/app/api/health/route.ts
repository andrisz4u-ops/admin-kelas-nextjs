import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"

export const dynamic = "force-dynamic"

// GET /api/health - Lightweight readiness & DB connectivity probe (no secrets exposed)
export async function GET() {
    const start = Date.now()
    const version = process.env.npm_package_version || "0.1.0"
    const environment = process.env.NODE_ENV || "development"
    const nextAuthSecretConfigured = Boolean(process.env.NEXTAUTH_SECRET)
    const databaseUrlConfigured = Boolean(process.env.DATABASE_URL)

    try {
        await prisma.$queryRaw`SELECT 1`
        const latencyMs = Date.now() - start
        return NextResponse.json({
            status: "ok",
            database: "connected",
            latencyMs,
            version,
            environment,
            checks: {
                database: true,
                nextAuthSecretConfigured,
                databaseUrlConfigured,
            },
            timestamp: new Date().toISOString(),
        })
    } catch {
        return NextResponse.json(
            {
                status: "degraded",
                database: "disconnected",
                latencyMs: Date.now() - start,
                version,
                environment,
                checks: {
                    database: false,
                    nextAuthSecretConfigured,
                    databaseUrlConfigured,
                },
                timestamp: new Date().toISOString(),
            },
            { status: 503 }
        )
    }
}
