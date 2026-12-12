import { NextRequest, NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { siswaService } from "@/services/siswaService"
import { hasActiveSession } from "@/lib/security"
import { logActivity, extractRequestIp } from "@/lib/activityLog"

function stripStudentPii<T extends { alamat?: string | null; namaOrtu?: string | null; noHp?: string | null }>(student: T) {
    const { alamat: _alamat, namaOrtu: _namaOrtu, noHp: _noHp, ...safe } = student
    void _alamat
    void _namaOrtu
    void _noHp
    return safe
}

// GET all students for a class
export async function GET(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }

        const { searchParams } = new URL(request.url)
        const kelasParam = searchParams.get("kelas")
        const statusParam = searchParams.get("status") || "aktif" // default: hanya aktif
        const tahunLulusParam = searchParams.get("tahunLulus") || undefined
        const tahunAjaranParam = searchParams.get("tahunAjaran")?.trim() || undefined
        const search = searchParams.get("search") || undefined
        const rawPage = searchParams.get("page") ? parseInt(searchParams.get("page")!, 10) : undefined
        const rawLimit = searchParams.get("limit") ? parseInt(searchParams.get("limit")!, 10) : undefined
        const page = rawPage && !Number.isNaN(rawPage) && rawPage >= 1 ? rawPage : undefined
        const limit = rawLimit && !Number.isNaN(rawLimit) && rawLimit >= 1 ? Math.min(rawLimit, 200) : undefined

        if (tahunAjaranParam && !/^\d{4}\/\d{4}$/.test(tahunAjaranParam)) {
            return NextResponse.json({ error: "Format tahunAjaran harus YYYY/YYYY" }, { status: 400 })
        }

        let requestedKelas = kelasParam ? parseInt(kelasParam, 10) : undefined
        if (requestedKelas !== undefined && (Number.isNaN(requestedKelas) || requestedKelas < 1 || requestedKelas > 6)) {
            return NextResponse.json({ error: "Parameter kelas harus berupa angka 1-6" }, { status: 400 })
        }

        // Isolasi PII lintas kelas: wali kelas biasa hanya bisa melihat kelasnya sendiri (kecuali direktori alumni)
        if (session.user.role === "guru" && statusParam !== "alumni") {
            if (!session.user.kelas) {
                return NextResponse.json(
                    { error: "Akses ditolak: Akun guru Anda belum memiliki penugasan kelas." },
                    { status: 403 }
                )
            }
            if (requestedKelas !== undefined && requestedKelas !== session.user.kelas) {
                return NextResponse.json(
                    { error: "Akses ditolak: Anda hanya dapat melihat data siswa kelas Anda sendiri." },
                    { status: 403 }
                )
            }
            requestedKelas = session.user.kelas
        }

        // Non-admin cannot list soft-archived "nonaktif" students (including via status=all)
        const effectiveStatus =
            session.user.role !== "admin" && (statusParam === "nonaktif" || statusParam === "all")
                ? "aktif"
                : statusParam

        const siswa = await siswaService.getSiswaList({
            kelas: requestedKelas,
            status: effectiveStatus,
            tahunLulus: tahunLulusParam,
            tahunAjaran: tahunAjaranParam,
            search,
            page,
            limit,
        })

        if (session.user.role === "guru_mapel") {
            if (Array.isArray(siswa)) {
                return NextResponse.json(siswa.map(stripStudentPii))
            }
            return NextResponse.json({
                ...siswa,
                data: siswa.data.map(stripStudentPii),
            })
        }

        return NextResponse.json(siswa)
    } catch (error) {
        console.error("Error fetching siswa:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}

// POST create new student
export async function POST(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }

        if (session.user.role !== "admin") {
            return NextResponse.json({ error: "Hanya admin yang dapat menambah siswa" }, { status: 403 })
        }

        const body = await request.json()
        const { nis, nama, jenisKelamin, kelas, alamat, namaOrtu, noHp } = body

        if (!nis || !nama) {
            return NextResponse.json({ error: "NIS dan Nama wajib diisi" }, { status: 400 })
        }

        const parsedKelas = kelas !== undefined && kelas !== null && String(kelas) !== "" ? parseInt(String(kelas), 10) : 1
        if (Number.isNaN(parsedKelas) || parsedKelas < 1 || parsedKelas > 6) {
            return NextResponse.json({ error: "Kelas harus berupa angka 1-6" }, { status: 400 })
        }

        const siswa = await siswaService.createSiswa({
            nis,
            nama,
            jenisKelamin,
            kelas: parsedKelas,
            alamat,
            namaOrtu,
            noHp,
        })

        await logActivity({
            userId: session.user.id,
            action: "CREATE",
            details: `Menambahkan siswa baru: ${siswa.nama} (NIS: ${siswa.nis}, Kelas ${siswa.kelas})`,
            metadata: { siswaId: siswa.id, nis: siswa.nis, kelas: siswa.kelas },
            ipAddress: extractRequestIp(request.headers),
        })

        return NextResponse.json(siswa, { status: 201 })
    } catch (error: unknown) {
        console.error("Error creating siswa:", error)
        const message = error instanceof Error ? error.message : ""
        if (message === "NIS sudah terdaftar" || message.includes("Kelas harus berupa") || message.includes("wajib diisi")) {
            return NextResponse.json({ error: message }, { status: 400 })
        }
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}
