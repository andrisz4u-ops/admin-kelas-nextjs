import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { MAPEL_CONFIG } from "@/lib/mapelConfig"
import { hasActiveSession } from "@/lib/security"

// GET mapel configuration for a class (or all classes 1-6 when ?kelas is omitted)
export async function GET(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }

        const { searchParams } = new URL(request.url)
        const kelasParam = searchParams.get("kelas")

        if (!kelasParam) {
            const allCustomNames = await prisma.mapelKelas.findMany()
            const grouped: Record<number, Array<{ code: string; name: string; isCustom: boolean }>> = {}

            for (let k = 1; k <= 6; k++) {
                const defaultMapel = MAPEL_CONFIG.filter((m) => m.classes.includes(k))
                const classCustoms = allCustomNames.filter((c) => c.kelas === k)
                grouped[k] = defaultMapel.map((m) => {
                    const custom = classCustoms.find((c) => c.mapelCode === m.name)
                    return {
                        code: m.name,
                        name: custom?.namaMapel || m.name,
                        isCustom: !!custom,
                    }
                })
            }

            return NextResponse.json(grouped)
        }

        const kelas = parseInt(kelasParam, 10)
        if (Number.isNaN(kelas) || kelas < 1 || kelas > 6) {
            return NextResponse.json({ error: "Kelas harus berupa angka 1-6" }, { status: 400 })
        }

        // Get default mapel for this class
        const defaultMapel = MAPEL_CONFIG.filter(m => m.classes.includes(kelas))

        // Get custom names from database
        const customNames = await prisma.mapelKelas.findMany({
            where: { kelas },
        })

        // Merge: use custom name if exists, otherwise use default
        const result = defaultMapel.map(m => {
            const custom = customNames.find(c => c.mapelCode === m.name)
            return {
                code: m.name,
                name: custom?.namaMapel || m.name,
                isCustom: !!custom,
            }
        })

        return NextResponse.json(result)
    } catch (error) {
        console.error("Error fetching mapel config:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}

// POST update mapel names for a class (admin only)
export async function POST(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }
        if (session.user.role !== "admin") {
            return NextResponse.json({ error: "Forbidden" }, { status: 403 })
        }

        const { kelas, mapelList } = await request.json()
        const kelasNum = parseInt(String(kelas), 10)

        if (Number.isNaN(kelasNum) || kelasNum < 1 || kelasNum > 6 || !Array.isArray(mapelList)) {
            return NextResponse.json({ error: "Invalid data" }, { status: 400 })
        }

        const sanitizedList: Array<{ code: string; name: string }> = []
        for (const item of mapelList) {
            const code = typeof item?.code === "string" ? item.code.trim() : ""
            const name = typeof item?.name === "string" ? item.name.trim() : ""
            if (!code || !name || name.length > 100) {
                return NextResponse.json({ error: "Setiap item mapel wajib memiliki code dan name yang valid" }, { status: 400 })
            }
            sanitizedList.push({ code, name })
        }

        // Execute atomically in a single transaction
        await prisma.$transaction(
            sanitizedList.map(({ code, name }) => {
                if (name === code) {
                    return prisma.mapelKelas.deleteMany({
                        where: { kelas: kelasNum, mapelCode: code }
                    })
                }
                return prisma.mapelKelas.upsert({
                    where: {
                        kelas_mapelCode: { kelas: kelasNum, mapelCode: code }
                    },
                    update: { namaMapel: name },
                    create: {
                        kelas: kelasNum,
                        mapelCode: code,
                        namaMapel: name,
                    }
                })
            })
        )

        return NextResponse.json({ success: true })
    } catch (error) {
        console.error("Error updating mapel config:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}
