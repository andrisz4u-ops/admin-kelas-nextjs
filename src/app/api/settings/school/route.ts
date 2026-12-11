import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { getDefaultAcademicYear } from "@/lib/academicYear"
import { validateProfilePhotoUrl, hasActiveSession } from "@/lib/security"

const DEFAULT_SCHOOL_NAME = "SDN 2 Nangerang"
const DEFAULT_ALAMAT = "Kp. Peuntas Rt 08/03 Desa Nangerang Kec. Wanayasa Kab. Purwakarta 41174"
const DEFAULT_KABUPATEN = "Purwakarta"
const DEFAULT_KECAMATAN = "Wanayasa"
const DEFAULT_KKM = 70

export async function GET() {
    try {
        const session = await getServerSession(authOptions)
        const settings = await prisma.schoolSettings.findFirst()
        const defaultYear = getDefaultAcademicYear()

        // Only return PII (kepalaSekolah & nipKepsek) to authenticated users with an active session
        if (!hasActiveSession(session)) {
            return NextResponse.json({
                id: settings?.id || "main",
                namaSekolah: settings?.namaSekolah || DEFAULT_SCHOOL_NAME,
                npsn: settings?.npsn || "",
                alamatSekolah: settings?.alamatSekolah || DEFAULT_ALAMAT,
                kabupaten: settings?.kabupaten || DEFAULT_KABUPATEN,
                kecamatan: settings?.kecamatan || DEFAULT_KECAMATAN,
                logoSekolahUrl: settings?.logoSekolahUrl || "/logo-sekolah.png",
                tahunAjaran: settings?.tahunAjaran || defaultYear,
                semesterAktif: settings?.semesterAktif || 1,
                kkm: settings?.kkm ?? DEFAULT_KKM,
            })
        }

        let kepsekUser: { name: string; nip: string | null } | null = null
        if (!settings?.kepalaSekolah || !settings?.nipKepsek) {
            kepsekUser = await prisma.user.findFirst({
                where: { role: "kepsek" },
                select: { name: true, nip: true }
            })
        }

        return NextResponse.json({
            id: settings?.id || "main",
            namaSekolah: settings?.namaSekolah || DEFAULT_SCHOOL_NAME,
            npsn: settings?.npsn || "",
            alamatSekolah: settings?.alamatSekolah || DEFAULT_ALAMAT,
            kabupaten: settings?.kabupaten || DEFAULT_KABUPATEN,
            kecamatan: settings?.kecamatan || DEFAULT_KECAMATAN,
            kepalaSekolah: settings?.kepalaSekolah || kepsekUser?.name || "",
            nipKepsek: settings?.nipKepsek || kepsekUser?.nip || "",
            logoSekolahUrl: settings?.logoSekolahUrl || "/logo-sekolah.png",
            logoPemdaUrl: settings?.logoPemdaUrl || "",
            tahunAjaran: settings?.tahunAjaran || defaultYear,
            semesterAktif: settings?.semesterAktif || 1,
            kkm: settings?.kkm ?? DEFAULT_KKM,
        })
    } catch (error) {
        console.error("Error:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}

export async function POST(request: Request) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }

        // Hanya admin yang boleh mengubah pengaturan sekolah
        if (session.user.role !== "admin") {
            return NextResponse.json({ error: "Hanya admin yang dapat mengubah pengaturan sekolah." }, { status: 403 })
        }

        const body = await request.json()

        const namaSekolah = typeof body.namaSekolah === "string" ? body.namaSekolah.trim() : ""
        if (!namaSekolah || namaSekolah.length > 150) {
            return NextResponse.json({ error: "Nama sekolah wajib diisi (maks 150 karakter)." }, { status: 400 })
        }

        const tahunAjaran = typeof body.tahunAjaran === "string" ? body.tahunAjaran.trim() : getDefaultAcademicYear()
        if (!/^\d{4}\/\d{4}$/.test(tahunAjaran)) {
            return NextResponse.json({ error: "Format tahun ajaran harus TTTT/TTTT (contoh: 2026/2027)." }, { status: 400 })
        }

        const parsedSemester = body.semesterAktif !== undefined ? parseInt(String(body.semesterAktif), 10) : 1
        if (parsedSemester !== 1 && parsedSemester !== 2) {
            return NextResponse.json({ error: "Semester aktif harus 1 atau 2." }, { status: 400 })
        }

        const parsedKkm = body.kkm !== undefined && body.kkm !== "" ? parseInt(String(body.kkm), 10) : DEFAULT_KKM
        if (!Number.isInteger(parsedKkm) || parsedKkm < 1 || parsedKkm > 100) {
            return NextResponse.json({ error: "KKM harus bilangan bulat antara 1 sampai 100." }, { status: 400 })
        }

        let validatedLogoSekolah: string | null | undefined = undefined
        if (body.logoSekolahUrl !== undefined) {
            const check = validateProfilePhotoUrl(body.logoSekolahUrl)
            if (!check.valid) {
                return NextResponse.json({ error: `Logo sekolah tidak valid: ${check.error}` }, { status: 400 })
            }
            validatedLogoSekolah = check.normalized
        }

        let validatedLogoPemda: string | null | undefined = undefined
        if (body.logoPemdaUrl !== undefined) {
            const check = validateProfilePhotoUrl(body.logoPemdaUrl)
            if (!check.valid) {
                return NextResponse.json({ error: `Logo Pemda tidak valid: ${check.error}` }, { status: 400 })
            }
            validatedLogoPemda = check.normalized
        }

        const npsn = typeof body.npsn === "string" ? body.npsn.trim().slice(0, 30) : null
        const alamatSekolah = typeof body.alamatSekolah === "string" ? body.alamatSekolah.trim().slice(0, 300) : null
        const kabupaten = typeof body.kabupaten === "string" ? body.kabupaten.trim().slice(0, 100) : null
        const kecamatan = typeof body.kecamatan === "string" ? body.kecamatan.trim().slice(0, 100) : null
        const kepalaSekolah = typeof body.kepalaSekolah === "string" ? body.kepalaSekolah.trim().slice(0, 150) : null
        const nipKepsek = typeof body.nipKepsek === "string" ? body.nipKepsek.trim().slice(0, 50) : null

        const payload = {
            namaSekolah,
            npsn: npsn || null,
            alamatSekolah: alamatSekolah || DEFAULT_ALAMAT,
            kabupaten: kabupaten || DEFAULT_KABUPATEN,
            kecamatan: kecamatan || DEFAULT_KECAMATAN,
            kepalaSekolah,
            nipKepsek,
            ...(validatedLogoSekolah !== undefined ? { logoSekolahUrl: validatedLogoSekolah } : {}),
            ...(validatedLogoPemda !== undefined ? { logoPemdaUrl: validatedLogoPemda } : {}),
            tahunAjaran,
            semesterAktif: parsedSemester,
            kkm: parsedKkm,
        }

        const settings = await prisma.schoolSettings.upsert({
            where: { id: "main" },
            update: payload,
            create: { id: "main", ...payload },
        })

        return NextResponse.json(settings)
    } catch (error) {
        console.error("Error:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}
