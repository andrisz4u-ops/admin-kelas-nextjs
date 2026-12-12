import { NextRequest, NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { nilaiService } from "@/services/nilaiService"
import { canTeachMapel, hasActiveSession } from "@/lib/security"

export const dynamic = "force-dynamic"

// GET /api/nilai/history - Query audit trail of grade changes
export async function GET(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }

        const { searchParams } = new URL(request.url)
        const siswaId = searchParams.get("siswaId") || undefined
        const rawKelas = searchParams.get("kelas") ? parseInt(searchParams.get("kelas")!, 10) : undefined
        const tahunAjaran = searchParams.get("tahunAjaran") || undefined
        const mapel = searchParams.get("mapel") || undefined
        const rawLimit = searchParams.get("limit") ? parseInt(searchParams.get("limit")!, 10) : 50
        const limit = Number.isNaN(rawLimit) ? 50 : Math.min(Math.max(rawLimit, 1), 200)

        let kelas = rawKelas && !Number.isNaN(rawKelas) ? rawKelas : undefined
        if (kelas !== undefined && (kelas < 1 || kelas > 6)) {
            return NextResponse.json({ error: "Kelas harus berupa angka 1-6" }, { status: 400 })
        }

        // Homeroom guru hanya dapat melihat log audit kelasnya sendiri
        if (session.user.role === "guru") {
            if (!session.user.kelas) {
                return NextResponse.json({ error: "Akses ditolak: Akun guru Anda belum memiliki penugasan kelas." }, { status: 403 })
            }
            if (kelas !== undefined && kelas !== session.user.kelas) {
                return NextResponse.json({ error: "Akses ditolak: Anda hanya dapat melihat riwayat nilai kelas Anda sendiri." }, { status: 403 })
            }
            kelas = session.user.kelas
        }

        // Guru mapel hanya dapat melihat riwayat nilai untuk mata pelajaran yang diampunya
        if (session.user.role === "guru_mapel") {
            if (mapel && !canTeachMapel(session.user.mapelDiampu, mapel)) {
                return NextResponse.json(
                    { error: `Akses ditolak: Anda tidak berhak melihat riwayat nilai mata pelajaran '${mapel}'.` },
                    { status: 403 }
                )
            }
            if (!session.user.mapelDiampu || !session.user.mapelDiampu.trim()) {
                return NextResponse.json([])
            }
        }

        const logs = await nilaiService.getAuditLogs({
            siswaId,
            kelas,
            tahunAjaran,
            mapel,
            limit: session.user.role === "guru_mapel" && !mapel ? Math.min(200, limit * 3) : limit,
        })

        const filteredLogs =
            session.user.role === "guru_mapel"
                ? logs.filter((l) => canTeachMapel(session.user.mapelDiampu, l.mapel)).slice(0, limit)
                : logs

        return NextResponse.json(filteredLogs)
    } catch (error) {
        console.error("Error fetching nilai audit logs:", error)
        return NextResponse.json({ error: "Gagal memuat log audit nilai" }, { status: 500 })
    }
}
