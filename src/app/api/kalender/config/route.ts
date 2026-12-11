import { NextRequest, NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { kalenderService } from "@/services/kalenderService"
import { hasActiveSession } from "@/lib/security"

export const dynamic = "force-dynamic"

// POST /api/kalender/config - Upsert semester range config (Admin only)
export async function POST(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }
        if (session.user.role !== "admin") {
            return NextResponse.json({ error: "Akses ditolak. Hanya admin yang diizinkan." }, { status: 403 })
        }

        const body = await request.json()
        const {
            tahunAjaran,
            semester1Mulai,
            semester1Selesai,
            semester2Mulai,
            semester2Selesai,
        } = body

        if (!tahunAjaran || !semester1Mulai || !semester1Selesai || !semester2Mulai || !semester2Selesai) {
            return NextResponse.json(
                { error: "Semua tanggal semester (mulai & selesai Semester 1 & 2) wajib diisi" },
                { status: 400 }
            )
        }

        const config = await kalenderService.upsertConfig({
            tahunAjaran,
            semester1Mulai,
            semester1Selesai,
            semester2Mulai,
            semester2Selesai,
        })

        return NextResponse.json(config)
    } catch (error) {
        const message = error instanceof Error ? error.message : ""
        if (message.includes("Tanggal selesai semester")) {
            return NextResponse.json({ error: message }, { status: 400 })
        }
        console.error("Error updating kalender config:", error)
        return NextResponse.json({ error: "Gagal menyimpan konfigurasi semester kalender" }, { status: 500 })
    }
}
