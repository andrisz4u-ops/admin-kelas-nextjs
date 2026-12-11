import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"

export const dynamic = "force-dynamic"

// GET /api/health - Lightweight readiness & DB connectivity probe (no secrets exposed)
export async function GET() {
    const start = Date.now()
    try {
        await prisma.$queryRaw`SELECT 1`
        const latencyMs = Date.now() - start
        return NextResponse.json({
            status: "ok",
            database: "connected",
            latencyMs,
            timestamp: new Date().toISOString(),
        })
    } catch {
        return NextResponse.json(
            {
                status: "error",
                database: "unreachable",
                latencyMs: Date.now() - start,
                timestamp: new Date().toISOString(),
            },
            { status: 503 }
        )
    }
}
