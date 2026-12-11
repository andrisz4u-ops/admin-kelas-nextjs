/**
 * Utilities for formatting Indonesian parent phone numbers into wa.me links
 * and building respectful school-to-parent communication templates.
 */

export function formatIndonesianPhoneForWa(rawPhone?: string | null): string | null {
    if (!rawPhone) return null
    const digits = String(rawPhone).replace(/\D/g, "")
    if (digits.length < 9 || digits.length > 15) return null
    if (digits.startsWith("0")) {
        return `62${digits.slice(1)}`
    }
    if (digits.startsWith("62")) {
        return digits
    }
    if (digits.startsWith("8")) {
        return `62${digits}`
    }
    return digits
}

export function buildParentWaUrl(phone: string | null | undefined, message: string): string | null {
    const normalized = formatIndonesianPhoneForWa(phone)
    if (!normalized) return null
    return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`
}

export function buildAttendanceWarningWaUrl(params: {
    phone?: string | null
    namaSiswa: string
    namaOrtu?: string | null
    kelas: number
    alpha: number
    sakit: number
    izin: number
    percentage: number
    namaSekolah: string
}): string | null {
    const sapaan = params.namaOrtu ? `Yth. Bapak/Ibu ${params.namaOrtu}` : "Yth. Bapak/Ibu Orang Tua/Wali"
    const msg =
        `${sapaan}, orang tua dari *${params.namaSiswa}* (Kelas ${params.kelas} ${params.namaSekolah}).\n\n` +
        `Kami menginformasikan rekap kehadiran ananda pada periode berjalan:\n` +
        `- Kehadiran: ${params.percentage}%\n` +
        `- Sakit: ${params.sakit} hari | Izin: ${params.izin} hari | Tanpa Keterangan (Alpha): ${params.alpha} hari\n\n` +
        `Mohon konfirmasi dan kerja sama Bapak/Ibu untuk mendampingi kehadiran ananda di sekolah. Terima kasih.`
    return buildParentWaUrl(params.phone, msg)
}
