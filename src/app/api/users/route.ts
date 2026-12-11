import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { hasActiveSession } from "@/lib/security"

export const dynamic = 'force-dynamic'

// GET users by role
export async function GET(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }
        if (!["admin", "kepsek", "pengawas"].includes(session.user.role)) {
            return NextResponse.json({ error: "Forbidden" }, { status: 403 })
        }

        const isAdmin = session.user.role === "admin"
        const { searchParams } = new URL(request.url)
        const roleParam = searchParams.get("role") || "guru"
        const roles = roleParam.split(",").map(r => r.trim())

        const users = await prisma.user.findMany({
            where: {
                role: { in: roles, not: "admin" },
                isActive: true,
            },
            select: {
                id: true,
                name: true,
                ...(isAdmin ? { username: true } : {}),
                role: true,
                kelas: true,
                mapelDiampu: true,
            },
            orderBy: { name: "asc" }
        })

        return NextResponse.json(users)
    } catch (error) {
        console.error("Error fetching users:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}
