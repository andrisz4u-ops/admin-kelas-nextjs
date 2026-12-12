"use client"

import { useState, useEffect, useCallback } from "react"
import { getDefaultAcademicYear } from "@/lib/academicYear"
import { useSession } from "next-auth/react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import toast from "react-hot-toast"
import { useSchoolSettings } from "@/components/SchoolSettingsProvider"
import {
    PageHeader,
    StatCard,
    SectionCard,
    StatusBadge,
    EmptyState,
    StatCardSkeleton,
    CardGridSkeleton,
    Button,
} from "@/components/ui"

interface ClassSummary {
    kelas: number
    totalSiswa: number
    hadir: number
    sakit: number
    izin: number
    alpha: number
    jurnalBulanIni: number
    rataRataNilai: number
}

interface Overview {
    totalStudents: number
    totalHadir: number
    totalTidakHadir: number
    totalJurnal: number
    date: string
    isHoliday?: boolean
    holidayReason?: string | null
}

export default function PrincipalDashboard() {
    const { data: session, status } = useSession()
    const { settings: schoolSettings } = useSchoolSettings()
    const router = useRouter()
    const isKepsek = session?.user?.role === "kepsek"
    const isAdmin = session?.user?.role === "admin"
    const isPengawas = session?.user?.role === "pengawas"
    const canAccess = isKepsek || isAdmin || isPengawas

    const [overview, setOverview] = useState<Overview | null>(null)
    const [classSummary, setClassSummary] = useState<ClassSummary[]>([])
    const [loading, setLoading] = useState(true)
    const [refreshing, setRefreshing] = useState(false)

    const fetchData = useCallback(async (isRefresh = false) => {
        if (isRefresh) setRefreshing(true)
        else setLoading(true)
        try {
            const overviewRes = await fetch("/api/principal/overview", { cache: "no-store" })
            if (overviewRes.ok) {
                const data = await overviewRes.json()
                const mergedOverview: Overview | null = data.overview
                    ? {
                          ...data.overview,
                          isHoliday: data.isHoliday ?? data.overview.isHoliday ?? false,
                          holidayReason: data.holidayReason ?? data.overview.holidayReason ?? null,
                      }
                    : null
                setOverview(mergedOverview)
                setClassSummary(Array.isArray(data.classSummary) ? data.classSummary : [])
            } else {
                toast.error("Gagal memuat data monitoring sekolah")
            }
        } catch {
            toast.error("Gagal terhubung saat memuat data")
        } finally {
            setLoading(false)
            setRefreshing(false)
        }
    }, [])

    useEffect(() => {
        if (status === "loading") return
        if (!canAccess) {
            router.push("/dashboard")
            return
        }
        fetchData(false)
    }, [status, canAccess, router, fetchData])

    if (status === "loading") {
        return (
            <div className="space-y-6">
                <StatCardSkeleton count={4} />
                <CardGridSkeleton count={6} />
            </div>
        )
    }
    if (!canAccess) return null

    const kkm = schoolSettings.kkm || 70

    const formatDate = (dateStr: string) => {
        return new Date(dateStr).toLocaleDateString("id-ID", {
            weekday: "long",
            day: "numeric",
            month: "long",
            year: "numeric",
            timeZone: "UTC",
        })
    }

    const totalAttendanceRate =
        overview && overview.totalStudents > 0 && overview.totalHadir + overview.totalTidakHadir > 0
            ? Math.min(100, Math.round((overview.totalHadir / overview.totalStudents) * 100))
            : null

    const isHoliday = Boolean(overview?.isHoliday)
    const holidayReason = overview?.holidayReason || null

    const unmarkedClasses = isHoliday
        ? []
        : classSummary.filter(
              (c) => c.totalSiswa > 0 && c.hadir + c.sakit + c.izin + c.alpha === 0
          )
    const belowKkmClasses = classSummary.filter(
        (c) => c.rataRataNilai > 0 && c.rataRataNilai < kkm
    )
    const hasWarnings = unmarkedClasses.length > 0 || belowKkmClasses.length > 0

    return (
        <div className="space-y-6">
            {/* Executive Header */}
            <PageHeader
                eyebrow={isPengawas ? "Supervisi & Pemantauan" : "Monitoring Eksekutif"}
                title={isPengawas ? "Dashboard Pengawas Sekolah" : "Dashboard Kepala Sekolah"}
                description={
                    isPengawas
                        ? `Supervisi dan pemantauan akademik seluruh kelas • ${schoolSettings.namaSekolah}`
                        : `${schoolSettings.namaSekolah} • Tahun Ajaran ${schoolSettings.tahunAjaran || getDefaultAcademicYear()} • KKM ${kkm}`
                }
                badge={
                    <StatusBadge tone={isPengawas ? "purple" : "brand"} dot size="xs">
                        {isPengawas ? "Pengawas" : isAdmin ? "Akses Admin" : "Kepala Sekolah"}
                    </StatusBadge>
                }
                actions={
                    <div className="flex flex-wrap items-center gap-2">
                        {overview && (
                            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-[var(--border-subtle)] text-xs font-semibold text-[var(--ink-secondary)] shadow-2xs">
                                <svg className="w-3.5 h-3.5 text-[var(--brand-primary)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                                </svg>
                                {formatDate(overview.date)}
                            </span>
                        )}
                        <Button
                            variant="outline"
                            size="sm"
                            loading={refreshing}
                            onClick={() => fetchData(true)}
                            icon={
                                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                                </svg>
                            }
                        >
                            Segarkan
                        </Button>
                    </div>
                }
            />

            {loading ? (
                <div className="space-y-6">
                    <StatCardSkeleton count={4} />
                    <CardGridSkeleton count={6} />
                </div>
            ) : (
                <>
                    {/* Overview KPI Cards */}
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                        <StatCard
                            label="Total Siswa"
                            value={overview?.totalStudents || 0}
                            hint={`Tersebar di ${classSummary.length} kelas`}
                            tone="brand"
                            href="/dashboard/siswa"
                            icon={
                                <svg className="w-[18px] h-[18px]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
                                </svg>
                            }
                        />
                        <StatCard
                            label="Hadir Hari Ini"
                            value={overview?.totalHadir || 0}
                            hint={totalAttendanceRate !== null ? `${totalAttendanceRate}% dari total siswa` : "Menunggu pencatatan kelas"}
                            tone="success"
                            href="/dashboard/rekap-absensi"
                            badge={
                                totalAttendanceRate !== null ? (
                                    <StatusBadge tone={totalAttendanceRate >= 90 ? "success" : totalAttendanceRate >= 75 ? "warning" : "danger"} size="xs">
                                        {totalAttendanceRate}%
                                    </StatusBadge>
                                ) : undefined
                            }
                            icon={
                                <svg className="w-[18px] h-[18px]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                                </svg>
                            }
                        />
                        <StatCard
                            label="Tidak Hadir"
                            value={overview?.totalTidakHadir || 0}
                            hint="Akumulasi sakit, izin, alpha"
                            tone={(overview?.totalTidakHadir || 0) > 0 ? "danger" : "neutral"}
                            href="/dashboard/rekap-absensi"
                            icon={
                                <svg className="w-[18px] h-[18px]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
                                </svg>
                            }
                        />
                        <StatCard
                            label="Jurnal Bulan Ini"
                            value={overview?.totalJurnal || 0}
                            hint="Catatan pembelajaran kelas"
                            tone="purple"
                            href="/dashboard/jurnal"
                            icon={
                                <svg className="w-[18px] h-[18px]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.746 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
                                </svg>
                            }
                        />
                    </div>

                    {/* Holiday Informational Banner */}
                    {isHoliday && (
                        <div
                            role="status"
                            className="rounded-[14px] border border-sky-200/90 bg-sky-50/80 px-4 py-3.5 flex items-start gap-3 text-sm text-sky-900"
                        >
                            <span className="w-7 h-7 rounded-lg bg-sky-600 text-white flex items-center justify-center shrink-0 mt-0.5">
                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                                </svg>
                            </span>
                            <div className="min-w-0">
                                <p className="font-semibold text-xs sm:text-sm">
                                    Hari Libur / Akhir Pekan — tidak ada jadwal presensi KBM hari ini
                                </p>
                                {holidayReason && (
                                    <p className="text-xs text-sky-800/90 mt-0.5">
                                        Keterangan: {holidayReason}
                                    </p>
                                )}
                            </div>
                        </div>
                    )}

                    {/* Early Warning Supervisi */}
                    {hasWarnings ? (
                        <section
                            aria-labelledby="early-warning-heading"
                            className="rounded-[14px] border border-amber-300/90 bg-amber-50/75 shadow-[var(--shadow-card)] overflow-hidden"
                        >
                            <div className="px-5 py-3.5 border-b border-amber-200/80 bg-amber-100/50 flex items-center justify-between gap-3">
                                <div className="flex items-center gap-2.5">
                                    <span className="w-7 h-7 rounded-lg bg-amber-600 text-white flex items-center justify-center shrink-0">
                                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
                                        </svg>
                                    </span>
                                    <div>
                                        <h2 id="early-warning-heading" className="font-display text-sm font-bold text-amber-950">
                                            Peringatan Supervisi Hari Ini
                                        </h2>
                                        <p className="text-xs text-amber-800/90">
                                            Klik kelas di bawah untuk menindaklanjuti secara langsung.
                                        </p>
                                    </div>
                                </div>
                                <StatusBadge tone="warning" size="xs">
                                    {unmarkedClasses.length + belowKkmClasses.length} perhatian
                                </StatusBadge>
                            </div>
                            <div className="p-4 sm:p-5 grid grid-cols-1 md:grid-cols-2 gap-4">
                                {unmarkedClasses.length > 0 && (
                                    <div className="rounded-xl bg-white border border-amber-200 p-3.5 space-y-2.5">
                                        <p className="text-xs font-bold text-amber-900 uppercase tracking-wide">
                                            Belum Isi Presensi Hari Ini ({unmarkedClasses.length} kelas)
                                        </p>
                                        <div className="flex flex-wrap gap-1.5">
                                            {unmarkedClasses.map((c) => (
                                                <Link
                                                    key={c.kelas}
                                                    href={`/dashboard/absensi?kelas=${c.kelas}`}
                                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-xs font-semibold text-amber-900 transition-colors"
                                                >
                                                    Kelas {c.kelas}
                                                </Link>
                                            ))}
                                        </div>
                                    </div>
                                )}
                                {belowKkmClasses.length > 0 && (
                                    <div className="rounded-xl bg-white border border-rose-200 p-3.5 space-y-2.5">
                                        <p className="text-xs font-bold text-rose-800 uppercase tracking-wide">
                                            Rata-rata Nilai &lt; KKM {kkm} ({belowKkmClasses.length} kelas)
                                        </p>
                                        <div className="flex flex-wrap gap-1.5">
                                            {belowKkmClasses.map((c) => (
                                                <Link
                                                    key={c.kelas}
                                                    href={`/dashboard/rekap-nilai?kelas=${c.kelas}`}
                                                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-xs font-semibold text-rose-800 font-mono tabular-nums transition-colors"
                                                >
                                                    <span>Kelas {c.kelas}</span>
                                                    <span className="font-bold">({c.rataRataNilai})</span>
                                                </Link>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>
                        </section>
                    ) : !isHoliday && classSummary.length > 0 ? (
                        <div className="rounded-[14px] border border-teal-200/90 bg-teal-50/70 px-4 py-3 flex items-center gap-3 text-sm text-teal-900">
                            <span className="w-6 h-6 rounded-full bg-teal-600 text-white flex items-center justify-center shrink-0">
                                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                                </svg>
                            </span>
                            <p className="font-medium text-xs sm:text-sm">
                                Seluruh kelas telah mengisi presensi hari ini dan capaian nilai berada di atas KKM {kkm}.
                            </p>
                        </div>
                    ) : null}

                    {/* Per Class Summary Cards */}
                    <section aria-labelledby="class-summary-heading">
                        <div className="flex items-center justify-between mb-3.5">
                            <div>
                                <h2 id="class-summary-heading" className="font-display text-base font-bold text-[var(--ink-primary)]">
                                    Monitoring Per Kelas
                                </h2>
                                <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                                    Status presensi harian, jurnal pembelajaran, dan rata-rata nilai tiap rombel.
                                </p>
                            </div>
                        </div>

                        {classSummary.length === 0 ? (
                            <SectionCard>
                                <EmptyState
                                    title="Belum ada data kelas"
                                    description="Data monitoring kelas akan tampil otomatis setelah data siswa dan presensi tersedia."
                                />
                            </SectionCard>
                        ) : (
                            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                                {classSummary.map((cls) => (
                                    <ClassCard key={cls.kelas} data={cls} kkm={kkm} isHoliday={isHoliday} />
                                ))}
                            </div>
                        )}
                    </section>

                    {/* Side-by-side Attendance & Grade Comparison Charts */}
                    {classSummary.length > 0 && (
                        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                            <SectionCard
                                title="Perbandingan Kehadiran Hari Ini"
                                description="Persentase siswa hadir terhadap total siswa per kelas."
                                footer={
                                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
                                        <span className="inline-flex items-center gap-2">
                                            <span className="w-2.5 h-2.5 rounded-sm bg-teal-600" />
                                            Kehadiran &ge; 90%
                                        </span>
                                        <span className="inline-flex items-center gap-2">
                                            <span className="w-2.5 h-2.5 rounded-sm bg-amber-500" />
                                            75% – 89%
                                        </span>
                                        <span className="inline-flex items-center gap-2">
                                            <span className="w-2.5 h-2.5 rounded-sm bg-rose-500" />
                                            &lt; 75% / Belum diisi
                                        </span>
                                    </div>
                                }
                            >
                                <div className="flex items-end gap-3 sm:gap-4 h-52 pt-4">
                                    {classSummary.map((cls) => {
                                        const total = cls.hadir + cls.sakit + cls.izin + cls.alpha
                                        const percentage =
                                            total > 0 && cls.totalSiswa > 0
                                                ? Math.min(100, Math.round((cls.hadir / cls.totalSiswa) * 100))
                                                : 0
                                        const barColor =
                                            total === 0
                                                ? "bg-slate-300"
                                                : percentage >= 90
                                                    ? "bg-teal-600"
                                                    : percentage >= 75
                                                        ? "bg-amber-500"
                                                        : "bg-rose-500"

                                        return (
                                            <div key={cls.kelas} className="flex-1 flex flex-col items-center gap-2 min-w-0">
                                                <span className="text-xs font-bold font-mono tabular-nums text-[var(--ink-primary)]">
                                                    {total > 0 ? `${percentage}%` : "—"}
                                                </span>
                                                <div
                                                    className="w-full max-w-[44px] bg-slate-100 border border-[var(--border-subtle)] rounded-t-lg relative overflow-hidden"
                                                    style={{ height: "136px" }}
                                                    title={`Kelas ${cls.kelas}: ${cls.hadir}/${cls.totalSiswa} hadir (${percentage}%)`}
                                                >
                                                    <div
                                                        className={`absolute bottom-0 inset-x-0 rounded-t-md transition-all duration-300 ${barColor}`}
                                                        style={{ height: `${percentage}%` }}
                                                    />
                                                </div>
                                                <span className="text-xs font-medium text-[var(--ink-muted)] truncate">
                                                    Kls {cls.kelas}
                                                </span>
                                            </div>
                                        )
                                    })}
                                </div>
                            </SectionCard>

                            <SectionCard
                                title="Rata-rata Nilai Per Kelas"
                                description={`Perbandingan capaian akademik kelas terhadap batas KKM ${kkm}.`}
                                footer={
                                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
                                        <span className="inline-flex items-center gap-2">
                                            <span className="w-2.5 h-2.5 rounded-sm bg-[var(--brand-primary)]" />
                                            Tuntas (&ge; KKM {kkm})
                                        </span>
                                        <span className="inline-flex items-center gap-2">
                                            <span className="w-2.5 h-2.5 rounded-sm bg-rose-500" />
                                            Di bawah KKM
                                        </span>
                                        <span className="inline-flex items-center gap-1.5 font-mono">
                                            <span className="w-4 border-t-2 border-dashed border-amber-500" />
                                            Batas KKM
                                        </span>
                                    </div>
                                }
                            >
                                <div className="pt-4">
                                    {/* Top Value Row */}
                                    <div className="flex items-center gap-3 sm:gap-4 mb-2">
                                        {classSummary.map((cls) => (
                                            <span
                                                key={cls.kelas}
                                                className="flex-1 text-center text-xs font-bold font-mono tabular-nums text-[var(--ink-primary)] min-w-0"
                                            >
                                                {cls.rataRataNilai || "—"}
                                            </span>
                                        ))}
                                    </div>

                                    {/* Exact 136px Plot-Area Wrapper */}
                                    <div className="relative h-[136px] flex items-end gap-3 sm:gap-4">
                                        {/* KKM Reference Line */}
                                        <div
                                            className="absolute left-0 right-0 border-t-2 border-dashed border-amber-500/80 pointer-events-none z-10"
                                            style={{ bottom: `${Math.min(kkm, 100)}%` }}
                                            aria-hidden="true"
                                        >
                                            <span className="absolute right-0 -top-4 px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-amber-50 text-amber-800 border border-amber-200">
                                                KKM {kkm}
                                            </span>
                                        </div>

                                        {classSummary.map((cls) => {
                                            const score = Math.min(cls.rataRataNilai, 100)
                                            const barColor =
                                                cls.rataRataNilai === 0
                                                    ? "bg-slate-300"
                                                    : cls.rataRataNilai >= kkm
                                                        ? "bg-[var(--brand-primary)]"
                                                        : "bg-rose-500"

                                            return (
                                                <div key={cls.kelas} className="flex-1 h-full flex items-end justify-center min-w-0">
                                                    <div
                                                        className="w-full max-w-[44px] h-full bg-slate-100 border border-[var(--border-subtle)] rounded-t-lg relative overflow-hidden"
                                                        title={`Kelas ${cls.kelas}: Rata-rata ${cls.rataRataNilai || "-"}`}
                                                    >
                                                        <div
                                                            className={`absolute bottom-0 inset-x-0 rounded-t-md transition-all duration-300 ${barColor}`}
                                                            style={{ height: `${score}%` }}
                                                        />
                                                    </div>
                                                </div>
                                            )
                                        })}
                                    </div>

                                    {/* Bottom Class Label Row */}
                                    <div className="flex items-center gap-3 sm:gap-4 mt-2">
                                        {classSummary.map((cls) => (
                                            <span
                                                key={cls.kelas}
                                                className="flex-1 text-center text-xs font-medium text-[var(--ink-muted)] truncate min-w-0"
                                            >
                                                Kls {cls.kelas}
                                            </span>
                                        ))}
                                    </div>
                                </div>
                            </SectionCard>
                        </div>
                    )}
                </>
            )}
        </div>
    )
}

function ClassCard({ data, kkm, isHoliday = false }: { data: ClassSummary; kkm: number; isHoliday?: boolean }) {
    const totalRecorded = data.hadir + data.sakit + data.izin + data.alpha
    const attendancePercentage =
        data.totalSiswa > 0
            ? Math.min(100, Math.round((data.hadir / data.totalSiswa) * 100))
            : 0
    const tidakHadir = data.sakit + data.izin + data.alpha

    const attendanceTone =
        totalRecorded === 0
            ? "neutral"
            : attendancePercentage >= 90
                ? "success"
                : attendancePercentage >= 75
                    ? "warning"
                    : "danger"

    const gradeTextTone =
        data.rataRataNilai >= Math.min(90, kkm + 10)
            ? "text-teal-700"
            : data.rataRataNilai >= kkm
                ? "text-amber-700"
                : "text-rose-600"

    const gradeBarTone =
        data.rataRataNilai >= Math.min(90, kkm + 10)
            ? "bg-teal-600"
            : data.rataRataNilai >= kkm
                ? "bg-amber-500"
                : "bg-rose-500"

    return (
        <article className="surface-card surface-card-interactive flex flex-col justify-between overflow-hidden">
            <div className="p-5 space-y-4">
                {/* Card Header */}
                <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                        <span className="w-8 h-8 rounded-[10px] bg-[var(--brand-soft)] border border-[#cfe0ec] text-[var(--brand-primary)] font-display font-bold text-sm flex items-center justify-center tabular-nums">
                            {data.kelas}
                        </span>
                        <div>
                            <h3 className="font-display text-base font-bold text-[var(--ink-primary)] leading-tight">
                                Kelas {data.kelas}
                            </h3>
                            <p className="text-[11px] text-[var(--ink-subtle)] font-mono tabular-nums">
                                {data.totalSiswa} siswa terdaftar
                            </p>
                        </div>
                    </div>
                    <StatusBadge tone={isHoliday && totalRecorded === 0 ? "info" : attendanceTone} dot size="xs">
                        {totalRecorded === 0
                            ? isHoliday
                                ? "Hari Libur"
                                : "Belum diisi"
                            : `${attendancePercentage}% hadir`}
                    </StatusBadge>
                </div>

                {/* 3-Column Metrics */}
                <div className="grid grid-cols-3 gap-2">
                    <div className="rounded-xl bg-teal-50/70 border border-teal-100 px-3 py-2 text-center">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-teal-700">Hadir</p>
                        <p className="font-display font-bold text-lg text-teal-800 tabular-nums mt-0.5">{data.hadir}</p>
                    </div>
                    <div className="rounded-xl bg-rose-50/70 border border-rose-100 px-3 py-2 text-center">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-rose-700">Absen</p>
                        <p className="font-display font-bold text-lg text-rose-700 tabular-nums mt-0.5">{tidakHadir}</p>
                    </div>
                    <div className="rounded-xl bg-violet-50/70 border border-violet-100 px-3 py-2 text-center">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-violet-700">Jurnal</p>
                        <p className="font-display font-bold text-lg text-violet-800 tabular-nums mt-0.5">{data.jurnalBulanIni}</p>
                    </div>
                </div>

                {/* Grade Progress Bar */}
                <div className="pt-1">
                    <div className="flex items-center justify-between text-xs mb-1.5">
                        <span className="text-[var(--ink-muted)] font-medium">Rata-rata Nilai</span>
                        {data.rataRataNilai > 0 ? (
                            <span className={`font-mono font-bold tabular-nums ${gradeTextTone}`}>
                                {data.rataRataNilai} <span className="text-[10px] font-normal text-[var(--ink-subtle)]">/ 100</span>
                            </span>
                        ) : (
                            <span className="text-xs text-[var(--ink-subtle)]">Belum ada nilai</span>
                        )}
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                        <div
                            className={`h-full rounded-full transition-all duration-300 ${data.rataRataNilai > 0 ? gradeBarTone : "bg-slate-200"}`}
                            style={{ width: `${Math.min(data.rataRataNilai, 100)}%` }}
                        />
                    </div>
                </div>
            </div>

            {/* Direct Supervisi Footer */}
            <div className="px-4 py-3 bg-slate-50/90 border-t border-[var(--border-subtle)]">
                <div className="grid grid-cols-4 gap-1.5 text-xs font-semibold">
                    <Link
                        href={`/dashboard/jurnal?kelas=${data.kelas}`}
                        className="px-2 py-1.5 rounded-lg bg-white border border-[var(--border-subtle)] text-[var(--ink-secondary)] hover:border-violet-300 hover:bg-violet-50 hover:text-violet-700 transition-colors text-center truncate"
                    >
                        Jurnal
                    </Link>
                    <Link
                        href={`/dashboard/absensi?kelas=${data.kelas}`}
                        className="px-2 py-1.5 rounded-lg bg-white border border-[var(--border-subtle)] text-[var(--ink-secondary)] hover:border-teal-300 hover:bg-teal-50 hover:text-teal-700 transition-colors text-center truncate"
                    >
                        Presensi
                    </Link>
                    <Link
                        href={`/dashboard/nilai?kelas=${data.kelas}`}
                        className="px-2 py-1.5 rounded-lg bg-white border border-[var(--border-subtle)] text-[var(--ink-secondary)] hover:border-[#b9d4e6] hover:bg-[var(--brand-soft)] hover:text-[var(--brand-primary)] transition-colors text-center truncate"
                    >
                        Nilai
                    </Link>
                    <Link
                        href={`/dashboard/siswa?kelas=${data.kelas}`}
                        className="px-2 py-1.5 rounded-lg bg-white border border-[var(--border-subtle)] text-[var(--ink-secondary)] hover:border-slate-300 hover:bg-slate-100 hover:text-[var(--ink-primary)] transition-colors text-center truncate"
                    >
                        Siswa
                    </Link>
                </div>
            </div>
        </article>
    )
}
