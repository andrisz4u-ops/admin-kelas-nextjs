// Kurikulum Merdeka & K13 Grade Weighting, KKTP Lookup, and Automatic Rapor Description Generator

export interface GradeWeights {
    bobotFormatif: number // UH1, UH2, UH3, SLM1..SLM4 (default 60%)
    bobotSts: number      // UTS / STS (default 20%)
    bobotSas: number      // UAS / SAS / SAT (default 20%)
}

export const DEFAULT_GRADE_WEIGHTS: GradeWeights = {
    bobotFormatif: 60,
    bobotSts: 20,
    bobotSas: 20,
}

export const JENIS_NILAI_KURMER_LABELS: Record<string, string> = {
    UH1: "UH 1 / SLM 1",
    UH2: "UH 2 / SLM 2",
    UH3: "UH 3 / SLM 3",
    UTS: "UTS / STS",
    UAS: "UAS / SAS",
}

export function normalizeGradeWeights(raw?: Partial<GradeWeights> | null): GradeWeights {
    const f = typeof raw?.bobotFormatif === "number" && Number.isFinite(raw.bobotFormatif) && raw.bobotFormatif >= 0 ? raw.bobotFormatif : DEFAULT_GRADE_WEIGHTS.bobotFormatif
    const t = typeof raw?.bobotSts === "number" && Number.isFinite(raw.bobotSts) && raw.bobotSts >= 0 ? raw.bobotSts : DEFAULT_GRADE_WEIGHTS.bobotSts
    const a = typeof raw?.bobotSas === "number" && Number.isFinite(raw.bobotSas) && raw.bobotSas >= 0 ? raw.bobotSas : DEFAULT_GRADE_WEIGHTS.bobotSas
    if (f + t + a <= 0) return DEFAULT_GRADE_WEIGHTS
    return { bobotFormatif: f, bobotSts: t, bobotSas: a }
}

export function classifyJenisNilai(jenisNilai: string): "formatif" | "sts" | "sas" {
    const upper = jenisNilai.trim().toUpperCase()
    if (upper === "UTS" || upper === "STS" || upper === "PTS") return "sts"
    if (upper === "UAS" || upper === "SAS" || upper === "PAS" || upper === "SAT") return "sas"
    return "formatif"
}

/**
 * Computes weighted subject final score according to Kurikulum Merdeka weights.
 * Automatically re-normalizes across available buckets (e.g. if only Formatif + STS exist before SAS,
 * computes weighted average using 60/(60+20) and 20/(60+20) so partial-semester grades remain accurate).
 * When all entries are in a single bucket (e.g. only UH1), equals exact arithmetic mean.
 */
export function computeWeightedSubjectAverage(
    entries: Array<{ jenisNilai: string; nilai: number }>,
    weights?: Partial<GradeWeights> | null
): number | null {
    if (!entries || entries.length === 0) return null
    const w = normalizeGradeWeights(weights)

    const buckets = {
        formatif: [] as number[],
        sts: [] as number[],
        sas: [] as number[],
    }

    for (const entry of entries) {
        if (typeof entry.nilai !== "number" || !Number.isFinite(entry.nilai)) continue
        const bucket = classifyJenisNilai(entry.jenisNilai)
        buckets[bucket].push(entry.nilai)
    }

    const activeBuckets: Array<{ avg: number; weight: number }> = []
    if (buckets.formatif.length > 0 && w.bobotFormatif > 0) {
        activeBuckets.push({
            avg: buckets.formatif.reduce((a, b) => a + b, 0) / buckets.formatif.length,
            weight: w.bobotFormatif,
        })
    }
    if (buckets.sts.length > 0 && w.bobotSts > 0) {
        activeBuckets.push({
            avg: buckets.sts.reduce((a, b) => a + b, 0) / buckets.sts.length,
            weight: w.bobotSts,
        })
    }
    if (buckets.sas.length > 0 && w.bobotSas > 0) {
        activeBuckets.push({
            avg: buckets.sas.reduce((a, b) => a + b, 0) / buckets.sas.length,
            weight: w.bobotSas,
        })
    }

    if (activeBuckets.length === 0) {
        const all = [...buckets.formatif, ...buckets.sts, ...buckets.sas]
        if (all.length === 0) return null
        return all.reduce((a, b) => a + b, 0) / all.length
    }

    const totalWeight = activeBuckets.reduce((acc, b) => acc + b.weight, 0)
    return activeBuckets.reduce((acc, b) => acc + b.avg * (b.weight / totalWeight), 0)
}

/**
 * Generates an Indonesian Kurikulum Merdeka Rapor descriptive narrative for a student's subject grade
 * using configured Tujuan Pembelajaran (TP) when available, or clean subject-level competency phrasing.
 */
export function generateRaporDeskripsi(params: {
    namaSiswa: string
    mapelDisplay: string
    nilaiAkhir: number | null
    kkm: number
    tpList?: Array<{ kode: string; deskripsi: string }>
}): string {
    const { mapelDisplay, nilaiAkhir, kkm, tpList = [] } = params
    if (nilaiAkhir === null || !Number.isFinite(nilaiAkhir)) return "-"

    const firstTp = tpList[0]?.deskripsi?.trim()
    const secondTp = tpList[1]?.deskripsi?.trim() || firstTp

    const lowerFirst = firstTp ? firstTp.charAt(0).toLowerCase() + firstTp.slice(1) : `materi inti ${mapelDisplay}`
    const lowerSecond = secondTp ? secondTp.charAt(0).toLowerCase() + secondTp.slice(1) : `penerapan konsep ${mapelDisplay}`

    if (nilaiAkhir >= 90) {
        return `Menunjukkan penguasaan yang sangat baik dalam ${lowerFirst}${secondTp && secondTp !== firstTp ? ` serta ${lowerSecond}` : ""}.`
    }
    if (nilaiAkhir >= 80) {
        return `Menunjukkan penguasaan yang baik dalam ${lowerFirst}. Terus pertahankan ketelitian pada ${lowerSecond}.`
    }
    if (nilaiAkhir >= kkm) {
        return `Cukup memahami ${lowerFirst}, namun masih perlu penguatan dalam ${lowerSecond}.`
    }
    return `Perlu bimbingan lebih lanjut dalam ${lowerFirst}${secondTp && secondTp !== firstTp ? ` dan ${lowerSecond}` : ""} agar mencapai KKTP (${kkm}).`
}
