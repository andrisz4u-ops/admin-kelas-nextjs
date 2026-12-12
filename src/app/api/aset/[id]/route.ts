import { NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { hasActiveSession, isPrismaErrorCode } from "@/lib/security"
import { parseToUTCMidnight } from "@/lib/dateUtils"
import { logActivity, extractRequestIp } from "@/lib/activityLog"
import { computeAssetDepreciation } from "@/lib/assetDepreciation"

const VALID_KIB = new Set(["A", "B", "C", "D", "E"])
const VALID_KONDISI = new Set(["Baik", "Rusak Ringan", "Rusak Berat"])
const VALID_STATUS_ASET = new Set(["aktif", "dihapuskan"])

function parseOptionalUmurEkonomis(raw: unknown): { valid: boolean; value: number | null } {
    if (raw === undefined || raw === null || String(raw).trim() === "") {
        return { valid: true, value: null }
    }
    const str = String(raw).trim()
    if (!/^\d+$/.test(str)) {
        return { valid: false, value: null }
    }
    const parsed = parseInt(str, 10)
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100) {
        return { valid: false, value: null }
    }
    return { valid: true, value: parsed }
}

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
            namaAset, kodeBarang, nomorRegister, kib, kategori, jumlah, kondisi, lokasi,
            tahunPerolehan, sumberDana, hargaPerolehan,
            nilaiPerUnit, umurEkonomis, statusAset, buktiKepemilikan, tanggalBeli, keterangan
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

        let cleanStatusAset: string | undefined = undefined
        if (statusAset !== undefined && statusAset !== null && String(statusAset).trim() !== "") {
            const candidate = String(statusAset).trim().toLowerCase()
            if (!VALID_STATUS_ASET.has(candidate)) {
                return NextResponse.json({ error: "Status aset harus aktif atau dihapuskan" }, { status: 400 })
            }
            cleanStatusAset = candidate
        }

        const umurCheck = parseOptionalUmurEkonomis(umurEkonomis)
        if (!umurCheck.valid) {
            return NextResponse.json({ error: "Umur ekonomis harus bilangan bulat antara 1 sampai 100 tahun" }, { status: 400 })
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
                kodeBarang: kodeBarang !== undefined ? (kodeBarang && String(kodeBarang).trim() !== "" ? String(kodeBarang).trim().slice(0, 100) : null) : undefined,
                nomorRegister: nomorRegister !== undefined ? (nomorRegister && String(nomorRegister).trim() !== "" ? String(nomorRegister).trim().slice(0, 100) : null) : undefined,
                kib: cleanKib,
                kategori: String(kategori).trim(),
                jumlah: parsedJumlah,
                kondisi: cleanKondisi,
                lokasi: lokasi ? String(lokasi).trim() : null,
                tahunPerolehan: parsedTahun,
                sumberDana: String(sumberDana).trim(),
                hargaPerolehan: parsedHarga,
                nilaiPerUnit: parsedNilaiPerUnit,
                umurEkonomis: umurEkonomis !== undefined ? umurCheck.value : undefined,
                ...(cleanStatusAset ? { statusAset: cleanStatusAset } : {}),
                buktiKepemilikan: buktiKepemilikan ? String(buktiKepemilikan).trim() : null,
                tanggalBeli: parsedTanggalBeli,
                keterangan: keterangan ? String(keterangan).trim() : null
            }
        })

        await logActivity({
            userId: session.user.id,
            action: "UPDATE",
            details: `Memperbarui aset: ${aset.namaAset} (KIB ${aset.kib})`,
            metadata: { asetId: aset.id, kib: aset.kib, kodeBarang: aset.kodeBarang, statusAset: aset.statusAset },
            ipAddress: extractRequestIp(request.headers),
        })

        return NextResponse.json({ ...aset, depreciation: computeAssetDepreciation(aset) })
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
        const deletedAset = await prisma.aset.delete({ where: { id } })

        await logActivity({
            userId: session.user.id,
            action: "DELETE",
            details: `Menghapus aset: ${deletedAset?.namaAset || id}`,
            metadata: { asetId: id, kib: deletedAset?.kib },
            ipAddress: extractRequestIp(request.headers),
        })

        return NextResponse.json({ success: true })
    } catch (error) {
        if (isPrismaErrorCode(error, "P2025")) {
            return NextResponse.json({ error: "Aset tidak ditemukan" }, { status: 404 })
        }
        console.error("Error deleting aset:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}
