// Subject (Mapel) Configuration
// Centralized configuration for all subjects with class availability

export interface MapelConfig {
    name: string
    classes: number[] // which classes (1-6) have this subject
    exclusive?: boolean // If true, only guru_mapel with this subject can access
}

export const MAPEL_CONFIG: MapelConfig[] = [
    { name: "Bahasa Indonesia", classes: [1, 2, 3, 4, 5, 6] },
    { name: "Matematika", classes: [1, 2, 3, 4, 5, 6] },
    { name: "IPAs", classes: [1, 2, 3, 4, 5, 6] },  // Merged IPA + IPS
    { name: "Pendidikan Pancasila", classes: [1, 2, 3, 4, 5, 6] }, // Renamed from PKn
    { name: "Penjas", classes: [1, 2, 3, 4, 5, 6] },
    { name: "SBdP", classes: [1, 2, 3, 4, 5, 6] },
    { name: "Bahasa Sunda", classes: [1, 2, 3, 4, 5, 6] },
    { name: "TdBA", classes: [1, 2, 3, 4, 5, 6] },
    { name: "B.Inggris", classes: [1, 2, 3, 4, 5, 6] },
    { name: "Koding & KA", classes: [5, 6] },  // Merged Koding + KA for grades 5-6
    // Exclusive subjects - only for guru_mapel
    { name: "AKPK", classes: [1, 2, 3, 4, 5, 6], exclusive: true },
    { name: "PAI", classes: [1, 2, 3, 4, 5, 6], exclusive: true },
]

// Check if a subject is exclusive (guru_mapel only)
export function isExclusiveMapel(mapelName: string): boolean {
    const mapel = MAPEL_CONFIG.find(m => m.name === mapelName)
    return mapel?.exclusive === true
}

// Get list of subjects for a specific class (for regular guru - excludes exclusive)
export function getMapelByKelas(kelas: number): string[] {
    return MAPEL_CONFIG
        .filter(m => m.classes.includes(kelas) && !m.exclusive)
        .map(m => m.name)
}

// Get ALL subjects for a specific class including exclusive subjects (PAI, AKPK)
export function getAllMapelByKelas(kelas: number): string[] {
    return MAPEL_CONFIG
        .filter(m => m.classes.includes(kelas))
        .map(m => m.name)
}

// Get subjects for guru_mapel based on their assigned subjects
export function getMapelForGuruMapel(mapelDiampu: string): string[] {
    return mapelDiampu.split(",").map(m => m.trim()).filter(m => m)
}

// Get all unique subjects across all classes (including exclusive)
export function getAllMapel(): string[] {
    return MAPEL_CONFIG.map(m => m.name)
}

// Get subjects based on user role and assignment
export function getMapelByUser(kelas: number, role: string, mapelDiampu?: string | null): string[] {
    if (role === "guru_mapel" && mapelDiampu) {
        return getMapelForGuruMapel(mapelDiampu)
    }
    // Regular guru or admin - exclude exclusive subjects
    return getMapelByKelas(kelas)
}

// Official distinct short codes for compact ledger headers & chart axes (avoids "Bahas.." collisions)
export const MAPEL_SHORT_LABELS: Record<string, string> = {
    "Bahasa Indonesia": "BIN",
    "Matematika": "MTK",
    "IPAs": "IPAS",
    "IPAS": "IPAS",
    "Pendidikan Pancasila": "PPKN",
    "Penjas": "PJOK",
    "PJOK": "PJOK",
    "SBdP": "SBDP",
    "Bahasa Sunda": "BSUN",
    "TdBA": "TDBA",
    "B.Inggris": "BING",
    "Bahasa Inggris": "BING",
    "Koding & KA": "KKA",
    "AKPK": "AKPK",
    "PAI": "PAI",
    "Pendidikan Agama Islam": "PAI",
}

export function getMapelShortLabel(mapelCode: string, customDisplayName?: string): string {
    if (MAPEL_SHORT_LABELS[mapelCode]) return MAPEL_SHORT_LABELS[mapelCode]
    const label = (customDisplayName || mapelCode).trim()
    if (MAPEL_SHORT_LABELS[label]) return MAPEL_SHORT_LABELS[label]
    if (label.length <= 5) return label.toUpperCase()
    const words = label.split(/[\s./&-]+/).filter(Boolean)
    if (words.length >= 2) {
        return words.map((w) => w[0]).join("").slice(0, 4).toUpperCase()
    }
    return label.slice(0, 4).toUpperCase()
}
