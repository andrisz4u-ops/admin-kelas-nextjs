import type { MetadataRoute } from "next"

export default function manifest(): MetadataRoute.Manifest {
    return {
        name: "Administrasi Sekolah — SDN 2 Nangerang",
        short_name: "AdmKelas",
        description: "Sistem Administrasi Wali Kelas, Presensi, Penilaian, Jurnal Mengajar, Perpustakaan & Aset Sekolah",
        start_url: "/dashboard",
        display: "standalone",
        background_color: "#f4f6f9",
        theme_color: "#1b4965",
        lang: "id",
        icons: [
            {
                src: "/logo-sekolah.png",
                sizes: "192x192",
                type: "image/png",
            },
            {
                src: "/logo-sekolah.png",
                sizes: "512x512",
                type: "image/png",
                purpose: "maskable",
            },
        ],
        shortcuts: [
            {
                name: "Presensi Harian",
                short_name: "Absensi",
                description: "Catat kehadiran harian siswa",
                url: "/dashboard/absensi",
            },
            {
                name: "Jurnal Mengajar",
                short_name: "Jurnal",
                description: "Catat jurnal pembelajaran harian",
                url: "/dashboard/jurnal",
            },
            {
                name: "Input Nilai",
                short_name: "Nilai",
                description: "Kelola nilai formatif, STS, dan SAS",
                url: "/dashboard/nilai",
            },
        ],
    }
}
