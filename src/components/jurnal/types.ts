import { getWIBDateString } from "@/lib/dateUtils"

export interface Jurnal {
    id: string
    tanggal: string
    jamKe: string
    mapel: string
    materi: string
    metode?: string | null
    catatan?: string | null
    siswaAbsen?: string | null
    kategori?: string | null
    jmlSakit?: number | null
    jmlIzin?: number | null
    jmlAlpha?: number | null
    jmlHadir?: number | null
    jmlTdkHadir?: number | null
    paraf?: string | null
    kelas: number
}

export interface SchoolSettings {
    namaSekolah: string
    alamatSekolah?: string | null
    kabupaten?: string | null
    kecamatan?: string | null
    kepalaSekolah: string | null
    nipKepsek: string | null
    tahunAjaran: string
    semesterAktif?: number
}

export interface WaliKelasInfo {
    kelas: number
    nama: string
    nip: string | null
}

export interface JadwalPelajaranItem {
    id: string
    kelas: number
    hari: string
    jamKe: number
    waktu: string
    mapel: string
    guru: string | null
}

export interface GroupedScheduleSlot {
    jamKeDisplay: string
    waktuDisplay: string
    mapel: string
    guru: string | null
    kategori: "KBM" | "AGENDA"
    jamKeStart: number
    jamKeEnd: number
    kelas?: number
}

export const MONTH_NAMES = [
    "Januari", "Februari", "Maret", "April", "Mei", "Juni",
    "Juli", "Agustus", "September", "Oktober", "November", "Desember"
]

export const DAY_NAMES_ID = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"]

export const toRoman = (num: number) => {
    const roman = ["", "I", "II", "III", "IV", "V", "VI"]
    return roman[num] || String(num)
}

export const getKelasWord = (num: number) => {
    const words = ["", "Satu", "Dua", "Tiga", "Empat", "Lima", "Enam"]
    return words[num] || String(num)
}

export function getItemYMD(dStr: string): string {
    if (!dStr) return ""
    try {
        const directPart = String(dStr).split("T")[0]
        if (/^\d{4}-\d{2}-\d{2}$/.test(directPart)) {
            return directPart
        }
        const d = new Date(dStr)
        const y = d.getFullYear()
        const m = String(d.getMonth() + 1).padStart(2, "0")
        const day = String(d.getDate()).padStart(2, "0")
        return `${y}-${m}-${day}`
    } catch {
        return dStr.split("T")[0] || ""
    }
}

export function getTodayYMD(): string {
    try {
        return getWIBDateString()
    } catch {
        const d = new Date()
        const y = d.getFullYear()
        const m = String(d.getMonth() + 1).padStart(2, "0")
        const day = String(d.getDate()).padStart(2, "0")
        return `${y}-${m}-${day}`
    }
}

export function formatDateShort(dateStr: string): string {
    try {
        const ymd = getItemYMD(dateStr)
        const parts = ymd.split("-").map(Number)
        if (parts.length !== 3 || parts.some(Number.isNaN)) return dateStr
        const d = new Date(parts[0], parts[1] - 1, parts[2])
        const day = DAY_NAMES_ID[d.getDay()]
        const dateNum = d.toLocaleDateString("id-ID", {
            day: "2-digit",
            month: "2-digit",
            year: "numeric",
        })
        return `${day}, ${dateNum}`
    } catch {
        return dateStr
    }
}

export function formatDateFull(dateStr: string): string {
    try {
        const [y, m, d] = dateStr.split("-").map(Number)
        const dt = new Date(y, m - 1, d)
        const day = DAY_NAMES_ID[dt.getDay()]
        const formatted = dt.toLocaleDateString("id-ID", {
            day: "numeric",
            month: "long",
            year: "numeric"
        })
        return `${day}, ${formatted}`
    } catch {
        return dateStr
    }
}

export function parseJamKeOrder(jamKe: string): number {
    if (!jamKe) return 9999
    const str = jamKe.toLowerCase().trim()

    const timeMatch = str.match(/^(\d{1,2})[.:](\d{2})/)
    if (timeMatch) {
        const h = parseInt(timeMatch[1], 10)
        const m = parseInt(timeMatch[2], 10)
        return h * 100 + m
    }

    if (str.includes("literasi") || str.includes("pembiasaan")) return 625
    if (str.includes("upacara") || str.includes("senam")) return 700

    const periodMatch = str.match(/^(\d+)/)
    if (periodMatch) {
        return 1000 + parseInt(periodMatch[1], 10) * 10
    }

    return 9999
}

export function groupScheduleForDay(
    scheduleList: JadwalPelajaranItem[],
    dayName: string,
    targetKelas?: number
): GroupedScheduleSlot[] {
    const dayItems = scheduleList
        .filter(s => {
            const matchDay = s.hari.toLowerCase() === dayName.toLowerCase()
            const matchKelas = targetKelas ? s.kelas === targetKelas : true
            return matchDay && matchKelas
        })
        .sort((a, b) => a.jamKe - b.jamKe)

    if (dayItems.length === 0) return []

    const grouped: GroupedScheduleSlot[] = []
    let current: GroupedScheduleSlot | null = null

    for (const item of dayItems) {
        const isAgenda =
            item.jamKe === 0 ||
            item.mapel.toLowerCase().includes("upacara") ||
            item.mapel.toLowerCase().includes("senam") ||
            item.mapel.toLowerCase().includes("literasi") ||
            item.mapel.toLowerCase().includes("kaulinan") ||
            item.mapel.toLowerCase().includes("nyucikeun")
        const itemKategori: "KBM" | "AGENDA" = isAgenda ? "AGENDA" : "KBM"

        if (
            current &&
            current.mapel === item.mapel &&
            current.kategori === itemKategori &&
            current.kelas === item.kelas &&
            item.jamKe === current.jamKeEnd + 1
        ) {
            current.jamKeEnd = item.jamKe
            current.jamKeDisplay = `${current.jamKeStart}-${item.jamKe}`
            const endWaktu = item.waktu.split("-")[1]?.trim() || item.waktu
            current.waktuDisplay = `${current.waktuDisplay.split("-")[0].trim()} - ${endWaktu}`
        } else {
            if (current) grouped.push(current)
            current = {
                jamKeStart: item.jamKe,
                jamKeEnd: item.jamKe,
                jamKeDisplay: item.jamKe === 0 ? "06.25 - 07.00" : `${item.jamKe}`,
                waktuDisplay: item.waktu,
                mapel: item.mapel,
                guru: item.guru,
                kategori: itemKategori,
                kelas: item.kelas,
            }
        }
    }
    if (current) grouped.push(current)
    return grouped
}
