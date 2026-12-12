import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { Prisma } from "@prisma/client"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { hasActiveSession } from "@/lib/security"
import { logActivity, extractRequestIp } from "@/lib/activityLog"

// GET activity logs
export async function GET(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }
        if (session.user.role !== "admin") {
            return NextResponse.json({ error: "Forbidden" }, { status: 403 })
        }

        const searchParams = request.nextUrl.searchParams
        const rawLimit = parseInt(searchParams.get("limit") || "50", 10)
        const rawPage = parseInt(searchParams.get("page") || "1", 10)
        const limit = Number.isNaN(rawLimit) ? 50 : Math.min(100, Math.max(1, rawLimit))
        const page = Number.isNaN(rawPage) ? 1 : Math.max(1, rawPage)
        const userId = searchParams.get("userId")
        const action = searchParams.get("action")
        const search = searchParams.get("search") || searchParams.get("q")

        const where: Prisma.ActivityLogWhereInput = {}
        if (userId) where.userId = userId
        if (action) {
            if (action === "RESET") {
                where.action = { startsWith: "RESET" }
            } else if (action === "IMPORT") {
                where.action = { startsWith: "IMPORT" }
            } else if (action === "EXPORT") {
                where.action = { startsWith: "EXPORT" }
            } else if (action === "BACKUP") {
                where.action = { in: ["BACKUP", "EXPORT_BACKUP", "IMPORT_BACKUP", "RESTORE_BACKUP"] }
            } else {
                where.action = action
            }
        }
        if (search) {
            where.OR = [
                { details: { contains: search, mode: "insensitive" } },
                { ipAddress: { contains: search, mode: "insensitive" } },
                { user: { name: { contains: search, mode: "insensitive" } } },
                { user: { username: { contains: search, mode: "insensitive" } } },
            ]
        }

        const [logs, total] = await Promise.all([
            prisma.activityLog.findMany({
                where,
                orderBy: { createdAt: "desc" },
                take: limit,
                skip: (page - 1) * limit,
                include: {
                    user: {
                        select: {
                            name: true,
                            username: true,
                            role: true
                        }
                    }
                }
            }),
            prisma.activityLog.count({ where })
        ])

        return NextResponse.json({
            logs,
            pagination: {
                total,
                page,
                limit,
                totalPages: Math.ceil(total / limit)
            }
        })
    } catch (error) {
        console.error("Error fetching activity logs:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}

// POST - Create new activity log entry (admin only)
export async function POST(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }
        if (session.user.role !== "admin") {
            return NextResponse.json({ error: "Forbidden" }, { status: 403 })
        }

        const { action, details, metadata } = await request.json()
        if (typeof action !== "string" || !/^[A-Z0-9_]{2,40}$/.test(action.trim())) {
            return NextResponse.json({ error: "Format action tidak valid" }, { status: 400 })
        }

        const safeDetails = typeof details === "string" ? details.slice(0, 500) : ""
        const safeMetadata = metadata ? JSON.stringify(metadata).slice(0, 2000) : null

        const log = await prisma.activityLog.create({
            data: {
                userId: session.user.id,
                action: action.trim(),
                details: safeDetails,
                metadata: safeMetadata,
                ipAddress: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown"
            }
        })

        return NextResponse.json(log)
    } catch (error) {
        console.error("Error creating activity log:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}

// DELETE - Clear old logs (admin only)
export async function DELETE(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }
        if (session.user.role !== "admin") {
            return NextResponse.json({ error: "Forbidden" }, { status: 403 })
        }

        const searchParams = request.nextUrl.searchParams
        const daysOld = parseInt(searchParams.get("daysOld") || "30", 10)
        if (Number.isNaN(daysOld) || daysOld < 1) {
            return NextResponse.json({ error: "Parameter daysOld minimal 1 hari" }, { status: 400 })
        }

        const cutoffDate = new Date()
        cutoffDate.setDate(cutoffDate.getDate() - daysOld)

        const deleted = await prisma.activityLog.deleteMany({
            where: {
                createdAt: {
                    lt: cutoffDate
                }
            }
        })

        await logActivity({
            userId: session.user.id,
            action: "CLEAR_LOGS",
            details: `Membersihkan ${deleted.count} log aktivitas yang lebih lama dari ${daysOld} hari`,
            metadata: { daysOld, deletedCount: deleted.count },
            ipAddress: extractRequestIp(request.headers),
        })

        return NextResponse.json({
            success: true,
            message: `${deleted.count} log entries older than ${daysOld} days deleted`
        })
    } catch (error) {
        console.error("Error deleting activity logs:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}
