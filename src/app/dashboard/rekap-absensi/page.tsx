"use client"

import { useState, useEffect, useCallback, useMemo, useRef } from "react"
import { useSession } from "next-auth/react"
import toast from "react-hot-toast"
import { RekapSiswa, RekapMeta } from "@/components/rekap-absensi/types"
import { exportRekapToExcel } from "@/components/rekap-absensi/exportExcel"
import { RekapFilterBar } from "@/components/rekap-absensi/RekapFilterBar"
import { RekapTable } from "@/components/rekap-absensi/RekapTable"
import { RekapInfoCard } from "@/components/rekap-absensi/RekapInfoCard"
import { useSchoolSettings } from "@/components/SchoolSettingsProvider"
import { buildAttendanceWarningWaUrl } from "@/lib/whatsapp"
import { getWIBDateParts } from "@/lib/dateUtils"
import {
    PageHeader,
    StatCard,
    StatCardSkeleton,
    StatusBadge,
} from "@/components/ui"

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
    const [loading, setLoading] = useState(true)
    const wibNow = useMemo(() => getWIBDateParts(), [])
    const [kelas, setKelas] = useState(userKelas || 1)
    const [type, setType] = useState<"month" | "semester">("month")
    const [month, setMonth] = useState(wibNow.month)
    const [year, setYear] = useState(wibNow.year)
    const [tahunAjaran, setTahunAjaran] = useState(schoolSettings.tahunAjaran || "2026/2027")
    const [semester, setSemester] = useState(1)
    const initializedSettingsRef = useRef(false)

    useEffect(() => {
        if (initializedSettingsRef.current) return
        initializedSettingsRef.current = true
        fetch("/api/settings/school")
            .then((res) => (res.ok ? res.json() : null))
            .then((data) => {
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

    const fetchData = useCallback(
        async (signal?: AbortSignal) => {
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
                const res = await fetch(`/api/rekap/absensi?${params}`, {
                    cache: "no-store",
                    signal,
                })
                if (signal?.aborted) return
                if (!res.ok) {
                    const err = await res.json().catch(() => null)
                    setRecap([])
                    setMeta(null)
                    toast.error(err?.error || "Gagal memuat data rekap")
                    return
                }
                const data = await res.json()
                if (signal?.aborted) return
                setRecap(Array.isArray(data.recap) ? data.recap : [])
                setMeta(data.meta || null)
            } catch (err) {
                if (err instanceof DOMException && err.name === "AbortError") return
                toast.error("Gagal memuat data rekap")
            } finally {
                if (!signal?.aborted) setLoading(false)
            }
        },
        [kelas, type, month, year, semester, tahunAjaran]
    )

    useEffect(() => {
        const controller = new AbortController()
        fetchData(controller.signal)
        return () => controller.abort()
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

    const atRiskStudents = useMemo(
        () =>
            recap.filter(
                (s) => s.alpha >= 3 || (s.totalRecorded >= 3 && s.percentage < 80)
            ),
        [recap]
    )

    const avgAttendance = useMemo(() => {
        if (recap.length === 0) return 0
        const total = recap.reduce((sum, s) => sum + s.percentage, 0)
        return Math.round((total / recap.length) * 10) / 10
    }, [recap])

    return (
        <div className="space-y-6">
            <PageHeader
                eyebrow="Laporan Presensi"
                title={`Rekapitulasi Kehadiran Kelas ${kelas}`}
                description={`Berdasarkan Kalender Pendidikan Kab. ${schoolSettings.kabupaten || "Purwakarta"} • Tahun Ajaran ${tahunAjaran}`}
                actions={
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
                }
            />

            {/* KPI Summary */}
            {loading ? (
                <StatCardSkeleton count={4} />
            ) : (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                    <StatCard
                        label="Total Siswa"
                        value={recap.length}
                        hint={`Kelas ${kelas}`}
                        tone="brand"
                        icon={
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
                            </svg>
                        }
                    />
                    <StatCard
                        label="Rata-rata Kehadiran"
                        value={`${avgAttendance}%`}
                        hint="Target minimal 80%"
                        tone={avgAttendance >= 90 ? "success" : avgAttendance >= 80 ? "warning" : "danger"}
                        icon={
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                            </svg>
                        }
                    />
                    <StatCard
                        label="Hari Efektif"
                        value={meta?.totalSchoolDays ?? 0}
                        hint={meta?.holidaysInPeriod?.length ? `${meta.holidaysInPeriod.length} hari libur` : "Tanpa libur khusus"}
                        tone="info"
                        icon={
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                            </svg>
                        }
                    />
                    <StatCard
                        label="Perlu Perhatian"
                        value={atRiskStudents.length}
                        hint="Alpha ≥ 3 atau hadir < 80%"
                        tone={atRiskStudents.length > 0 ? "danger" : "success"}
                        icon={
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
                            </svg>
                        }
                    />
                </div>
            )}

            {/* Period Info Card */}
            {meta && <RekapInfoCard meta={meta} />}

            {/* Early Warning Kehadiran + Tombol WhatsApp Orang Tua */}
            {!loading && atRiskStudents.length > 0 && (
                <section className="rounded-[14px] border border-rose-200 bg-rose-50/60 p-4 sm:p-5 space-y-3.5 shadow-[var(--shadow-card)]">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="flex items-start gap-3">
                            <div className="w-9 h-9 rounded-[10px] bg-rose-100 border border-rose-200 text-rose-700 flex items-center justify-center shrink-0">
                                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
                                </svg>
                            </div>
                            <div>
                                <div className="flex flex-wrap items-center gap-2">
                                    <h2 className="font-display text-sm font-bold text-rose-950">
                                        Peringatan Dini Kehadiran
                                    </h2>
                                    <StatusBadge tone="danger" size="xs" dot>
                                        {atRiskStudents.length} siswa
                                    </StatusBadge>
                                </div>
                                <p className="text-xs text-rose-800/90 mt-0.5">
                                    Siswa dengan Alpha ≥ 3 hari atau persentase kehadiran di bawah 80% pada periode ini
                                </p>
                            </div>
                        </div>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                        {atRiskStudents.map((s) => {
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
                                <div
                                    key={s.id}
                                    className="flex items-center justify-between gap-3 p-3 bg-white rounded-[10px] border border-rose-200/80 shadow-2xs"
                                >
                                    <div className="min-w-0">
                                        <p className="text-sm font-semibold text-[var(--ink-primary)] truncate">
                                            {s.nama}
                                        </p>
                                        <p className="text-xs text-rose-700 font-mono tabular-nums mt-0.5">
                                            Hadir {s.percentage}% • A:{s.alpha} • S:{s.sakit} • I:{s.izin}
                                        </p>
                                    </div>
                                    {waUrl ? (
                                        <a
                                            href={waUrl}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 bg-teal-700 text-white rounded-[8px] text-xs font-semibold hover:bg-teal-800 transition-colors"
                                            title={`Hubungi orang tua ${s.nama} via WhatsApp`}
                                        >
                                            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                                <path strokeLinecap="round" strokeLinejoin="round" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
                                            </svg>
                                            WA Ortu
                                        </a>
                                    ) : (
                                        <StatusBadge tone="neutral" size="xs">
                                            No. HP kosong
                                        </StatusBadge>
                                    )}
                                </div>
                            )
                        })}
                    </div>
                </section>
            )}

            {/* Table */}
            <RekapTable recap={recap} loading={loading} />
        </div>
    )
}
