import { NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { hasActiveSession, isPrismaErrorCode } from "@/lib/security"
import { parseToUTCMidnight } from "@/lib/dateUtils"

const VALID_KIB = new Set(["A", "B", "C", "D", "E"])
const VALID_KONDISI = new Set(["Baik", "Rusak Ringan", "Rusak Berat"])

// PUT - Update aset (admin only)
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }

        if (session.user.role !== "admin") {
            return NextResponse.json({ error: "Forbidden" }, { status: 403 })
        }

        const { id } = await params
        const body = await request.json()
        const {
            namaAset, kib, kategori, jumlah, kondisi, lokasi,
            tahunPerolehan, sumberDana, hargaPerolehan,
            nilaiPerUnit, buktiKepemilikan, tanggalBeli, keterangan
        } = body

        if (!namaAset || !kib || !kategori || !kondisi || tahunPerolehan === undefined || !sumberDana || hargaPerolehan === undefined) {
            return NextResponse.json({ error: "Field wajib aset harus diisi" }, { status: 400 })
        }

        const cleanKib = String(kib).trim().toUpperCase()
        if (!VALID_KIB.has(cleanKib)) {
            return NextResponse.json({ error: "KIB harus A, B, C, D, atau E" }, { status: 400 })
        }
        const cleanKondisi = String(kondisi).trim()
        if (!VALID_KONDISI.has(cleanKondisi)) {
            return NextResponse.json({ error: "Kondisi harus Baik, Rusak Ringan, atau Rusak Berat" }, { status: 400 })
        }

        const parsedJumlah = jumlah !== undefined && jumlah !== null && String(jumlah) !== "" ? parseInt(String(jumlah), 10) : 1
        const parsedTahun = parseInt(String(tahunPerolehan), 10)
        const parsedHarga = parseFloat(String(hargaPerolehan))
        const hasNilaiPerUnit = nilaiPerUnit !== undefined && nilaiPerUnit !== null && String(nilaiPerUnit).trim() !== ""
        const parsedNilaiPerUnit = hasNilaiPerUnit ? parseFloat(String(nilaiPerUnit)) : null

        if (Number.isNaN(parsedJumlah) || parsedJumlah < 1) {
            return NextResponse.json({ error: "Jumlah aset minimal 1" }, { status: 400 })
        }
        if (Number.isNaN(parsedTahun) || parsedTahun < 1900 || parsedTahun > 2100) {
            return NextResponse.json({ error: "Tahun perolehan tidak valid" }, { status: 400 })
        }
        if (!Number.isFinite(parsedHarga) || parsedHarga < 0) {
            return NextResponse.json({ error: "Harga perolehan harus berupa angka >= 0" }, { status: 400 })
        }
        if (hasNilaiPerUnit && (parsedNilaiPerUnit === null || !Number.isFinite(parsedNilaiPerUnit) || parsedNilaiPerUnit < 0)) {
            return NextResponse.json({ error: "Nilai per unit harus berupa angka >= 0" }, { status: 400 })
        }

        let parsedTanggalBeli: Date | null = null
        if (tanggalBeli) {
            const dt = parseToUTCMidnight(String(tanggalBeli))
            if (Number.isNaN(dt.getTime())) {
                return NextResponse.json({ error: "Format tanggal beli tidak valid" }, { status: 400 })
            }
            parsedTanggalBeli = dt
        }

        const aset = await prisma.aset.update({
            where: { id },
            data: {
                namaAset: String(namaAset).trim(),
                kib: cleanKib,
                kategori: String(kategori).trim(),
                jumlah: parsedJumlah,
                kondisi: cleanKondisi,
                lokasi: lokasi ? String(lokasi).trim() : null,
                tahunPerolehan: parsedTahun,
                sumberDana: String(sumberDana).trim(),
                hargaPerolehan: parsedHarga,
                nilaiPerUnit: parsedNilaiPerUnit,
                buktiKepemilikan: buktiKepemilikan ? String(buktiKepemilikan).trim() : null,
                tanggalBeli: parsedTanggalBeli,
                keterangan: keterangan ? String(keterangan).trim() : null
            }
        })

        return NextResponse.json(aset)
    } catch (error) {
        if (isPrismaErrorCode(error, "P2025")) {
            return NextResponse.json({ error: "Aset tidak ditemukan" }, { status: 404 })
        }
        console.error("Error updating aset:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}

// DELETE - Delete aset (admin only)
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }

        if (session.user.role !== "admin") {
            return NextResponse.json({ error: "Forbidden" }, { status: 403 })
        }

        const { id } = await params
        await prisma.aset.delete({ where: { id } })

        return NextResponse.json({ success: true })
    } catch (error) {
        if (isPrismaErrorCode(error, "P2025")) {
            return NextResponse.json({ error: "Aset tidak ditemukan" }, { status: 404 })
        }
        console.error("Error deleting aset:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}
