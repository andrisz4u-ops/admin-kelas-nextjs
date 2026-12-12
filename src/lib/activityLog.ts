import { prisma } from "@/lib/prisma"

export interface LogActivityInput {
    userId?: string | null
    action: string
    details: string
    metadata?: Record<string, unknown> | null
    ipAddress?: string | null
}

/**
 * Best-effort audit log writer. Never throws so business transactions are never disrupted.
 */
export async function logActivity(input: LogActivityInput): Promise<void> {
    if (!input.userId) return
    try {
        await prisma.activityLog.create({
            data: {
                userId: input.userId,
                action: input.action,
                details: input.details.slice(0, 500),
                metadata: input.metadata ? JSON.stringify(input.metadata) : null,
                ipAddress: input.ipAddress || null,
            },
        })
    } catch (err) {
        console.error("[ActivityLog] failed to write:", err)
    }
}

export function extractRequestIp(headers: Headers): string | null {
    const forwarded = headers.get("x-forwarded-for")
    if (forwarded) {
        return forwarded.split(",")[0]?.trim() || null
    }
    return headers.get("x-real-ip") || null
}
