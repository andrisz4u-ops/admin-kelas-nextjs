export interface SchoolSettings {
    namaSekolah: string
    npsn?: string
    alamatSekolah?: string
    kabupaten?: string
    kecamatan?: string
    kepalaSekolah: string
    nipKepsek: string
    logoSekolahUrl?: string
    logoPemdaUrl?: string
    tahunAjaran: string
    semesterAktif: number
    kkm?: number
    bobotFormatif?: number
    bobotSts?: number
    bobotSas?: number
}

export interface MyAccount {
    name: string
    username: string
    currentPassword: string
    newPassword: string
    confirmPassword: string
    fotoProfilUrl?: string
    role?: string
    nip?: string | null
    kelas?: number | null
    mapelDiampu?: string | null
}

export interface DbInfo {
    counts: {
        siswa: number
        absensi: number
        nilai: number
        jurnal: number
        buku: number
        aset: number
        user: number
    }
}

export interface KenaikanStudentBrief {
    id: string
    nis: string
    nama: string
    kelas: number
}

export interface KenaikanRollbackInfo {
    available: boolean
    logId?: string
    executedAt?: string
    fromYear?: string
    toYear?: string
    expiresAt?: string
}

export interface KenaikanPreview {
    perKelas: Record<number, number>
    tahunAjaranSekarang: string
    tahunAjaranBaru: string
    studentsByKelas?: Record<number, KenaikanStudentBrief[]>
    rollback?: KenaikanRollbackInfo
}
