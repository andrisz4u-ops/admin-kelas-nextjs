import { NextRequest, NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { absensiService } from "@/services/absensiService"
import { getWIBDateParts } from "@/lib/dateUtils"
import { hasActiveSession } from "@/lib/security"

export const dynamic = "force-dynamic"

// GET rekap absensi
export async function GET(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }

        const { searchParams } = new URL(request.url)
        const wibNow = getWIBDateParts()
        const kelas = parseInt(searchParams.get("kelas") || String(session.user.kelas || 5), 10)
        const type = searchParams.get("type") || "month" // "month" or "semester"
        const monthParam = searchParams.get("month")
        const yearParam = searchParams.get("year")
        const month = monthParam !== null ? parseInt(monthParam, 10) : wibNow.month
        const year = yearParam !== null ? parseInt(yearParam, 10) : wibNow.year
        const semester = parseInt(searchParams.get("semester") || "1", 10)
        const tahunAjaranParam = searchParams.get("tahunAjaran")

        if (Number.isNaN(kelas) || kelas < 1 || kelas > 6) {
            return NextResponse.json({ error: "Kelas tidak valid" }, { status: 400 })
        }
        if (session.user.role === "guru" && (!session.user.kelas || kelas !== session.user.kelas)) {
            return NextResponse.json(
                { error: "Akses ditolak: Anda hanya dapat melihat rekap absensi kelas Anda sendiri." },
                { status: 403 }
            )
        }
        if (semester !== 1 && semester !== 2) {
            return NextResponse.json({ error: "Semester harus 1 atau 2" }, { status: 400 })
        }
        if (Number.isNaN(month) || month < 0 || month > 11 || Number.isNaN(year) || year < 2000 || year > 2100) {
            return NextResponse.json({ error: "Bulan atau tahun tidak valid" }, { status: 400 })
        }

        const result = await absensiService.getRekapAbsensi({
            kelas,
            type,
            month,
            year,
            semester,
            tahunAjaranParam,
        })

        return NextResponse.json(result)
    } catch (error) {
        console.error("Error generating rekap absensi:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}
