import { NextRequest, NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { siswaService } from "@/services/siswaService"
import { hasActiveSession } from "@/lib/security"

export const dynamic = "force-dynamic"

function validateStringIdArray(value: unknown, fieldName: string): { ok: true; ids: string[] } | { ok: false; error: string } {
    if (value === undefined || value === null) {
        return { ok: true, ids: [] }
    }
    if (!Array.isArray(value)) {
        return { ok: false, error: `${fieldName} harus berupa array ID siswa` }
    }
    const ids: string[] = []
    for (const item of value) {
        if (typeof item !== "string" || !item.trim()) {
            return { ok: false, error: `Setiap elemen pada ${fieldName} harus berupa string ID siswa yang valid` }
        }
        ids.push(item.trim())
    }
    return { ok: true, ids }
}

// GET: preview jumlah siswa aktif per kelas, daftar siswa per kelas, & status rollback 24 jam
export async function GET() {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }
        if (!["admin", "kepsek", "pengawas"].includes(session.user.role)) {
            return NextResponse.json({ error: "Forbidden" }, { status: 403 })
        }

        const preview = await siswaService.getKenaikanKelasPreview()
        return NextResponse.json(preview)
    } catch (error) {
        console.error("Error fetching preview:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}

// POST: proses kenaikan kelas v2 atau rollback 24 jam
export async function POST(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }
        if (!["admin", "kepsek", "pengawas"].includes(session.user.role)) {
            return NextResponse.json({ error: "Forbidden" }, { status: 403 })
        }

        if (session.user.role !== "admin") {
            return NextResponse.json({ error: "Hanya admin yang dapat memproses kenaikan kelas" }, { status: 403 })
        }

        const body = await request.json()

        if (body?.action === "rollback") {
            const rollbackResult = await siswaService.rollbackKenaikanKelas(session.user.id)
            return NextResponse.json({
                success: true,
                ...rollbackResult,
            })
        }

        const { tahunAjaranBaru, retainedStudentIds, leftStudentIds } = body || {}

        if (!tahunAjaranBaru) {
            return NextResponse.json({ error: "Tahun ajaran baru harus diisi" }, { status: 400 })
        }

        const retainedCheck = validateStringIdArray(retainedStudentIds, "retainedStudentIds")
        if (!retainedCheck.ok) {
            return NextResponse.json({ error: retainedCheck.error }, { status: 400 })
        }

        const leftCheck = validateStringIdArray(leftStudentIds, "leftStudentIds")
        if (!leftCheck.ok) {
            return NextResponse.json({ error: leftCheck.error }, { status: 400 })
        }

        const retainedSet = new Set(retainedCheck.ids)
        const hasOverlap = leftCheck.ids.some((id) => retainedSet.has(id))
        if (hasOverlap) {
            return NextResponse.json(
                { error: "Siswa yang sama tidak boleh ditandai tinggal kelas sekaligus pindah/keluar." },
                { status: 400 }
            )
        }

        const result = await siswaService.prosesKenaikanKelas(tahunAjaranBaru, session.user?.id, {
            retainedStudentIds: retainedCheck.ids,
            leftStudentIds: leftCheck.ids,
        })

        return NextResponse.json({
            success: true,
            ...result,
        })
    } catch (error) {
        console.error("Error processing kenaikan kelas:", error)
        const message = error instanceof Error ? error.message : "Gagal memproses kenaikan kelas"
        const isConflictError =
            message.includes("Format tahun ajaran") ||
            message.includes("sama dengan tahun ajaran aktif") ||
            message.includes("sudah pernah diproses")
        const isBadRequestError =
            message.includes("tidak boleh ditandai tinggal kelas") ||
            message.includes("Tidak ada riwayat kenaikan kelas")
        return NextResponse.json(
            { error: isConflictError || isBadRequestError ? message : "Gagal memproses kenaikan kelas" },
            { status: isBadRequestError ? 400 : isConflictError ? 409 : 500 }
        )
    }
}
