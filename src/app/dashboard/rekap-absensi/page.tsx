"use client"

import { useState, useEffect, useCallback } from "react"
import { useSession } from "next-auth/react"
import toast from "react-hot-toast"
import { RekapSiswa, RekapMeta } from "@/components/rekap-absensi/types"
import { exportRekapToExcel } from "@/components/rekap-absensi/exportExcel"
import { RekapFilterBar } from "@/components/rekap-absensi/RekapFilterBar"
import { RekapTable } from "@/components/rekap-absensi/RekapTable"
import { RekapInfoCard } from "@/components/rekap-absensi/RekapInfoCard"
import { useSchoolSettings } from "@/components/SchoolSettingsProvider"
import { buildAttendanceWarningWaUrl } from "@/lib/whatsapp"

export default function RekapAbsensiPage() {
    const { data: session } = useSession()
    const { settings: schoolSettings } = useSchoolSettings()
    const isAdmin = session?.user?.role === "admin"
    const isPengawas = session?.user?.role === "pengawas"
    const isKepsek = session?.user?.role === "kepsek"
    const isGuruMapel = session?.user?.role === "guru_mapel"
    const canSelectKelas = isAdmin || isPengawas || isKepsek || isGuruMapel
    const userKelas = session?.user?.kelas

    const [recap, setRecap] = useState<RekapSiswa[]>([])
    const [meta, setMeta] = useState<RekapMeta | null>(null)
    const [loading, setLoading] = useState(false)
    const [kelas, setKelas] = useState(userKelas || 1)
    const [type, setType] = useState<"month" | "semester">("month")
    const [month, setMonth] = useState(new Date().getMonth())
    const [year, setYear] = useState(new Date().getFullYear())
    const [tahunAjaran, setTahunAjaran] = useState("2026/2027")
    const [semester, setSemester] = useState(1)

    useEffect(() => {
        fetch("/api/settings/school")
            .then(res => res.json())
            .then(data => {
                if (data?.tahunAjaran) setTahunAjaran(data.tahunAjaran)
                if (data?.semesterAktif) setSemester(Number(data.semesterAktif))
            })
            .catch(() => {})
    }, [])

    useEffect(() => {
        if (!canSelectKelas && userKelas) {
            setKelas(userKelas)
            return
        }
        if (typeof window !== "undefined") {
            const params = new URLSearchParams(window.location.search)
            const qKelas = params.get("kelas")
            if (qKelas && [1, 2, 3, 4, 5, 6].includes(Number(qKelas))) {
                setKelas(Number(qKelas))
                return
            }
        }
    }, [canSelectKelas, userKelas])

    const fetchData = useCallback(async () => {
        try {
            setLoading(true)
            const params = new URLSearchParams({
                kelas: kelas.toString(),
                type,
                month: month.toString(),
                year: year.toString(),
                semester: semester.toString(),
                tahunAjaran,
            })
            const res = await fetch(`/api/rekap/absensi?${params}`, { cache: "no-store" })
            const data = await res.json()
            setRecap(data.recap || [])
            setMeta(data.meta || null)
        } catch {
            toast.error("Gagal memuat data rekap")
        } finally {
            setLoading(false)
        }
    }, [kelas, type, month, year, semester, tahunAjaran])

    useEffect(() => {
        fetchData()
    }, [fetchData])

    const handleExport = () => {
        exportRekapToExcel({
            recap,
            meta,
            type,
            month,
            year,
            semester,
            kelas,
        })
    }

    return (
        <div className="space-y-6">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-bold tracking-tight text-[var(--foreground)]">Rekapitulasi Kehadiran</h1>
                    <p className="text-sm text-[var(--accents-5)] mt-1">
                        Berdasarkan Kalender Pendidikan Kab. {schoolSettings.kabupaten || "Purwakarta"} (Tahun Ajaran {tahunAjaran})
                    </p>
                </div>
                <RekapFilterBar
                    kelas={kelas}
                    setKelas={setKelas}
                    canSelectKelas={canSelectKelas}
                    type={type}
                    setType={setType}
                    month={month}
                    setMonth={setMonth}
                    year={year}
                    setYear={setYear}
                    semester={semester}
                    setSemester={setSemester}
                    tahunAjaran={tahunAjaran}
                    setTahunAjaran={setTahunAjaran}
                    onExport={handleExport}
                />
            </div>

            {/* Info Card */}
            {meta && <RekapInfoCard meta={meta} />}

            {/* Early Warning Kehadiran + Tombol WhatsApp Orang Tua */}
            {!loading && (() => {
                const atRisk = recap.filter(
                    (s) => s.alpha >= 3 || (s.totalRecorded >= 3 && s.percentage < 80)
                )
                if (atRisk.length === 0) return null
                return (
                    <div className="turbo-card p-4 bg-red-50/70 border border-red-200 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                            <div>
                                <h2 className="text-sm font-bold text-red-900">
                                    ⚠️ Peringatan Dini Kehadiran ({atRisk.length} siswa perlu perhatian)
                                </h2>
                                <p className="text-xs text-red-700">
                                    Siswa dengan Alpha ≥ 3 hari atau persentase kehadiran di bawah 80% pada periode ini
                                </p>
                            </div>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                            {atRisk.map((s) => {
                                const waUrl = buildAttendanceWarningWaUrl({
                                    phone: s.noHp,
                                    namaSiswa: s.nama,
                                    namaOrtu: s.namaOrtu,
                                    kelas,
                                    alpha: s.alpha,
                                    sakit: s.sakit,
                                    izin: s.izin,
                                    percentage: s.percentage,
                                    namaSekolah: schoolSettings.namaSekolah,
                                })
                                return (
                                    <div key={s.id} className="flex items-center justify-between gap-2 p-2.5 bg-white rounded-lg border border-red-200 text-xs">
                                        <div className="min-w-0">
                                            <p className="font-semibold text-gray-900 truncate">{s.nama}</p>
                                            <p className="text-red-700">
                                                Hadir {s.percentage}% • Alpha {s.alpha} • Sakit {s.sakit} • Izin {s.izin}
                                            </p>
                                        </div>
                                        {waUrl ? (
                                            <a
                                                href={waUrl}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="shrink-0 px-2.5 py-1.5 bg-emerald-600 text-white rounded-md font-semibold hover:bg-emerald-700 transition-colors"
                                                title={`Hubungi orang tua ${s.nama} via WhatsApp`}
                                            >
                                                💬 WA Ortu
                                            </a>
                                        ) : (
                                            <span className="shrink-0 text-[11px] text-gray-400">No. HP kosong</span>
                                        )}
                                    </div>
                                )
                            })}
                        </div>
                    </div>
                )
            })()}

            {/* Table */}
            <RekapTable recap={recap} loading={loading} />
        </div>
    )
}
