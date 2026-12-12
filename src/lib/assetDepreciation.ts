// Straight-line depreciation (Penyusutan Garis Lurus) per Indonesian BMD / Permendagri KIB standards
import { getWIBDateParts } from "@/lib/dateUtils"

export const DEFAULT_UMUR_EKONOMIS_BY_KIB: Record<string, number | null> = {
    A: null, // Tanah tidak mengalami penyusutan
    B: 5,    // Peralatan dan Mesin (5 tahun)
    C: 20,   // Gedung dan Bangunan (20 tahun)
    D: 10,   // Jalan, Irigasi, dan Jaringan (10 tahun)
    E: 5,    // Aset Tetap Lainnya (5 tahun)
}

export interface AssetDepreciationResult {
    nilaiPerolehanTotal: number
    umurEkonomis: number | null
    usiaTahun: number
    penyusutanPerTahun: number
    akumulasiPenyusutan: number
    nilaiBukuTotal: number
    nilaiBukuPerUnit: number
    persenTersisa: number
    isDepreciable: boolean
}

export function computeAssetDepreciation(
    aset: {
        kib: string
        jumlah: number
        hargaPerolehan: number
        tahunPerolehan: number
        umurEkonomis?: number | null
        statusAset?: string | null
    },
    referenceYear = getWIBDateParts().year
): AssetDepreciationResult {
    const qty = Math.max(0, Number(aset.jumlah) || 0)
    const unitPrice = Math.max(0, Number(aset.hargaPerolehan) || 0)
    const nilaiPerolehanTotal = Math.round(qty * unitPrice)

    const kibKey = (aset.kib || "B").trim().toUpperCase()
    const defaultLife = kibKey in DEFAULT_UMUR_EKONOMIS_BY_KIB ? DEFAULT_UMUR_EKONOMIS_BY_KIB[kibKey] : 5
    const umurEkonomis =
        typeof aset.umurEkonomis === "number" && aset.umurEkonomis > 0
            ? Math.round(aset.umurEkonomis)
            : defaultLife

    const usiaTahun = Math.max(0, referenceYear - (Number(aset.tahunPerolehan) || referenceYear))

    if (aset.statusAset === "dihapuskan") {
        return {
            nilaiPerolehanTotal,
            umurEkonomis,
            usiaTahun,
            penyusutanPerTahun: 0,
            akumulasiPenyusutan: nilaiPerolehanTotal,
            nilaiBukuTotal: 0,
            nilaiBukuPerUnit: 0,
            persenTersisa: 0,
            isDepreciable: umurEkonomis !== null,
        }
    }

    // KIB A (Tanah) does not depreciate
    if (umurEkonomis === null || umurEkonomis <= 0) {
        return {
            nilaiPerolehanTotal,
            umurEkonomis: null,
            usiaTahun,
            penyusutanPerTahun: 0,
            akumulasiPenyusutan: 0,
            nilaiBukuTotal: nilaiPerolehanTotal,
            nilaiBukuPerUnit: unitPrice,
            persenTersisa: 100,
            isDepreciable: false,
        }
    }

    const penyusutanPerTahun = nilaiPerolehanTotal / umurEkonomis
    const effectiveAge = Math.min(usiaTahun, umurEkonomis)
    const akumulasiPenyusutan = Math.min(nilaiPerolehanTotal, Math.round(penyusutanPerTahun * effectiveAge))
    const nilaiBukuTotal = Math.max(0, nilaiPerolehanTotal - akumulasiPenyusutan)
    const nilaiBukuPerUnit = qty > 0 ? Math.round(nilaiBukuTotal / qty) : 0
    const persenTersisa = nilaiPerolehanTotal > 0 ? Math.round((nilaiBukuTotal / nilaiPerolehanTotal) * 100) : 0

    return {
        nilaiPerolehanTotal,
        umurEkonomis,
        usiaTahun,
        penyusutanPerTahun: Math.round(penyusutanPerTahun),
        akumulasiPenyusutan,
        nilaiBukuTotal,
        nilaiBukuPerUnit,
        persenTersisa,
        isDepreciable: true,
    }
}
