"use client"

import { useSession } from "next-auth/react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { useState, useEffect, useCallback } from "react"
import { getDefaultAcademicYear } from "@/lib/academicYear"
import { getWIBDateString } from "@/lib/dateUtils"
import { useSchoolSettings } from "@/components/SchoolSettingsProvider"
import {
    PageHeader,
    StatCard,
    SectionCard,
    StatusBadge,
    StatCardSkeleton,
    TableSkeleton,
    Button,
} from "@/components/ui"

interface WaliKelas {
    kelas?: number
    nama: string
    nip: string
}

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

interface QuickActionItem {
    href: string
    icon: React.ReactNode
    label: string
    desc: string
    tone: "brand" | "success" | "info" | "purple"
}

const actionToneClasses: Record<QuickActionItem["tone"], string> = {
    brand: "bg-[var(--brand-soft)] text-[var(--brand-primary)] border-[#cfe0ec]",
    success: "bg-teal-50 text-teal-700 border-teal-200/80",
    info: "bg-sky-50 text-sky-700 border-sky-200/80",
    purple: "bg-violet-50 text-violet-700 border-violet-200/80",
}

export default function DashboardPage() {
    const { data: session } = useSession()
    const router = useRouter()
    const isAdmin = session?.user?.role === "admin"
    const isGuruMapel = session?.user?.role === "guru_mapel"
    const isKepsek = session?.user?.role === "kepsek"
    const isPengawas = session?.user?.role === "pengawas"
    const userKelas = session?.user?.kelas

    // Redirect kepsek and pengawas to their special dashboard
    useEffect(() => {
        if (isKepsek || isPengawas) {
            router.push("/dashboard/kepala-sekolah")
        }
    }, [isKepsek, isPengawas, router])

    const { settings: schoolSettings } = useSchoolSettings()
    const kkm = schoolSettings.kkm || 70
    const [myWaliInfo, setMyWaliInfo] = useState<WaliKelas | null>(null)
    const [classSummary, setClassSummary] = useState<ClassSummary[]>([])
    const [loading, setLoading] = useState(true)
    const [fetchError, setFetchError] = useState(false)
    const [stats, setStats] = useState({
        totalSiswa: 0,
        hadir: 0,
        tidakHadir: 0,
        jurnal: 0,
    })

    const fetchDashboardData = useCallback(async () => {
        if (!session || isKepsek || isPengawas) return
        setLoading(true)
        setFetchError(false)
        try {
            if (userKelas) {
                const waliRes = await fetch("/api/settings/wali-kelas")
                if (waliRes.ok) {
                    const allWali = await waliRes.json()
                    const found = Array.isArray(allWali)
                        ? allWali.find((w: WaliKelas) => w.kelas === userKelas)
                        : null
                    if (found) setMyWaliInfo(found)
                }
            }

            if (isAdmin || isGuruMapel) {
                const overviewRes = await fetch("/api/principal/overview")
                if (overviewRes.ok) {
                    const { overview, classSummary: cs } = await overviewRes.json()
                    setStats({
                        totalSiswa: overview?.totalStudents ?? 0,
                        hadir: overview?.totalHadir ?? 0,
                        tidakHadir: overview?.totalTidakHadir ?? 0,
                        jurnal: overview?.totalJurnal ?? 0,
                    })
                    setClassSummary(Array.isArray(cs) ? cs : [])
                } else {
                    setFetchError(true)
                }
            } else if (userKelas) {
                const kelasQuery = `?kelas=${userKelas}`
                const today = getWIBDateString()

                const [siswaRes, jurnalRes, absensiRes] = await Promise.all([
                    fetch(`/api/siswa${kelasQuery}`),
                    fetch(`/api/jurnal${kelasQuery}`),
                    fetch(`/api/absensi?kelas=${userKelas}&tanggal=${today}`),
                ])

                let totalSiswa = 0
                let jurnal = 0
                let hadirCount = 0
                let tidakHadirCount = 0

                if (siswaRes.ok) {
                    const siswaData = await siswaRes.json()
                    totalSiswa = Array.isArray(siswaData) ? siswaData.length : 0
                }
                if (jurnalRes.ok) {
                    const jurnalData = await jurnalRes.json()
                    jurnal = Array.isArray(jurnalData) ? jurnalData.length : 0
                }
                if (absensiRes.ok) {
                    const absensiData = await absensiRes.json()
                    if (Array.isArray(absensiData)) {
                        const uniqueStudents = new Set<string>()
                        absensiData.forEach((a: { siswaId: string; status: string }) => {
                            if (!uniqueStudents.has(a.siswaId)) {
                                uniqueStudents.add(a.siswaId)
                                if (a.status === "H") hadirCount++
                                else tidakHadirCount++
                            }
                        })
                    }
                }

                setStats({
                    totalSiswa,
                    hadir: hadirCount,
                    tidakHadir: tidakHadirCount,
                    jurnal,
                })
            }
        } catch (error) {
            console.error("Dashboard fetch error:", error)
            setFetchError(true)
        } finally {
            setLoading(false)
        }
    }, [session, userKelas, isAdmin, isGuruMapel, isKepsek, isPengawas])

    useEffect(() => {
        if (session) fetchDashboardData()
    }, [session, fetchDashboardData])

    if (isKepsek || isPengawas) return null

    const quickActions: QuickActionItem[] = isAdmin
        ? [
              {
                  href: "/dashboard/siswa",
                  label: "Data Siswa",
                  desc: "Kelola data seluruh siswa",
                  tone: "brand",
                  icon: (
                      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
                      </svg>
                  ),
              },
              {
                  href: "/dashboard/rekap-absensi",
                  label: "Rekap Kehadiran",
                  desc: "Laporan presensi bulanan",
                  tone: "success",
                  icon: (
                      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                      </svg>
                  ),
              },
              {
                  href: "/dashboard/rekap-nilai",
                  label: "Rekap Nilai",
                  desc: "Leger & capaian KKM",
                  tone: "info",
                  icon: (
                      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                      </svg>
                  ),
              },
              {
                  href: "/dashboard/pengaturan",
                  label: "Pengaturan",
                  desc: "Profil sekolah & backup",
                  tone: "purple",
                  icon: (
                      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                      </svg>
                  ),
              },
          ]
        : isGuruMapel
            ? [
                  {
                      href: "/dashboard/nilai",
                      label: "Input Nilai",
                      desc: "Masukkan nilai tugas & ujian",
                      tone: "brand",
                      icon: (
                          <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                              <path strokeLinecap="round" strokeLinejoin="round" d="M7 12l3-3 3 3 4-4M8 21l4-4 4 4M3 4h18M4 4h16v12a1 1 0 01-1 1H5a1 1 0 01-1-1V4z" />
                          </svg>
                      ),
                  },
                  {
                      href: "/dashboard/jurnal",
                      label: "Jurnal Mengajar",
                      desc: "Catat materi pembelajaran",
                      tone: "purple",
                      icon: (
                          <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                              <path strokeLinecap="round" strokeLinejoin="round" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.746 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
                          </svg>
                      ),
                  },
                  {
                      href: "/dashboard/rekap-absensi",
                      label: "Rekap Kehadiran",
                      desc: "Laporan bulanan & semester",
                      tone: "info",
                      icon: (
                          <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                              <path strokeLinecap="round" strokeLinejoin="round" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                          </svg>
                      ),
                  },
                  {
                      href: "/dashboard/jadwal",
                      label: "Jadwal Mengajar",
                      desc: "Lihat jadwal pelajaran kelas",
                      tone: "success",
                      icon: (
                          <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                              <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                          </svg>
                      ),
                  },
              ]
            : [
              {
                  href: "/dashboard/absensi",
                  label: "Isi Daftar Hadir",
                  desc: "Catat kehadiran harian",
                  tone: "success",
                  icon: (
                      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
                      </svg>
                  ),
              },
              {
                  href: "/dashboard/nilai",
                  label: "Input Nilai",
                  desc: "Masukkan nilai tugas & ujian",
                  tone: "brand",
                  icon: (
                      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M7 12l3-3 3 3 4-4M8 21l4-4 4 4M3 4h18M4 4h16v12a1 1 0 01-1 1H5a1 1 0 01-1-1V4z" />
                      </svg>
                  ),
              },
              {
                  href: "/dashboard/jurnal",
                  label: "Tulis Jurnal",
                  desc: "Catat materi pembelajaran",
                  tone: "purple",
                  icon: (
                      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.746 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
                      </svg>
                  ),
              },
              {
                  href: "/dashboard/rekap-absensi",
                  label: "Rekap Kehadiran",
                  desc: "Laporan bulanan & semester",
                  tone: "info",
                  icon: (
                      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                      </svg>
                  ),
              },
          ]

    const welcomeName = myWaliInfo?.nama || session?.user?.name || "Pengguna"
    const firstName = welcomeName.split(" ")[0]
    const todayFormatted = new Date().toLocaleDateString("id-ID", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "Asia/Jakarta",
    })

    const attendanceRate =
        stats.totalSiswa > 0 && stats.hadir + stats.tidakHadir > 0
            ? Math.min(100, Math.round((stats.hadir / stats.totalSiswa) * 100))
            : null

    const ratedClasses = classSummary.filter((cs) => cs.rataRataNilai > 0)
    const overallAverage =
        ratedClasses.length > 0
            ? Math.round(
                  ratedClasses.reduce((sum, cs) => sum + cs.rataRataNilai, 0) / ratedClasses.length
              )
            : null

    const eyebrowText = isAdmin
        ? "Ringkasan Sekolah"
        : isGuruMapel
            ? "Ruang Guru Mata Pelajaran"
            : userKelas
                ? `Ruang Wali Kelas ${userKelas}`
                : "Portal Administrasi"

    return (
        <div className="space-y-6">
            {/* Header */}
            <PageHeader
                eyebrow={eyebrowText}
                title={`Selamat datang, ${firstName}`}
                description={`${schoolSettings.namaSekolah} • Tahun Ajaran ${schoolSettings.tahunAjaran || getDefaultAcademicYear()} • Semester ${schoolSettings.semesterAktif || 1}`}
                badge={
                    isAdmin ? (
                        <StatusBadge tone="brand" dot size="xs">
                            Administrator
                        </StatusBadge>
                    ) : undefined
                }
                actions={
                    <div className="flex items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-[var(--border-subtle)] text-xs font-semibold text-[var(--ink-secondary)] shadow-2xs">
                            <svg className="w-3.5 h-3.5 text-[var(--brand-primary)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                            </svg>
                            {todayFormatted}
                        </span>
                    </div>
                }
            />

            {/* Fetch Error Notice */}
            {fetchError && (
                <div
                    role="alert"
                    className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm text-amber-900"
                >
                    <span>Sebagian ringkasan belum berhasil dimuat.</span>
                    <Button variant="outline" size="sm" onClick={fetchDashboardData}>
                        Muat Ulang
                    </Button>
                </div>
            )}

            {/* KPI Stats Grid */}
            {loading ? (
                <StatCardSkeleton count={4} />
            ) : (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                    <StatCard
                        label={isAdmin ? "Total Siswa Sekolah" : "Total Siswa"}
                        value={stats.totalSiswa}
                        hint={isAdmin ? "Seluruh kelas 1–6" : userKelas ? `Terdaftar di Kelas ${userKelas}` : "Siswa aktif"}
                        tone="brand"
                        href={isGuruMapel ? undefined : "/dashboard/siswa"}
                        icon={
                            <svg className="w-[18px] h-[18px]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
                            </svg>
                        }
                    />
                    <StatCard
                        label="Hadir Hari Ini"
                        value={stats.hadir}
                        hint={attendanceRate !== null ? `${attendanceRate}% tingkat kehadiran` : "Belum ada catatan hari ini"}
                        tone="success"
                        href={isGuruMapel ? "/dashboard/rekap-absensi" : "/dashboard/absensi"}
                        badge={
                            attendanceRate !== null ? (
                                <StatusBadge tone={attendanceRate >= 90 ? "success" : attendanceRate >= 75 ? "warning" : "danger"} size="xs">
                                    {attendanceRate}%
                                </StatusBadge>
                            ) : undefined
                        }
                        icon={
                            <svg className="w-[18px] h-[18px]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
                            </svg>
                        }
                    />
                    <StatCard
                        label="Tidak Hadir"
                        value={stats.tidakHadir}
                        hint="Sakit, izin, atau alpha hari ini"
                        tone={stats.tidakHadir > 0 ? "danger" : "neutral"}
                        href="/dashboard/rekap-absensi"
                        icon={
                            <svg className="w-[18px] h-[18px]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                            </svg>
                        }
                    />
                    <StatCard
                        label={isAdmin || isGuruMapel ? "Jurnal Bulan Ini" : "Total Jurnal"}
                        value={stats.jurnal}
                        hint="Dokumentasi pembelajaran"
                        tone="purple"
                        href="/dashboard/jurnal"
                        icon={
                            <svg className="w-[18px] h-[18px]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.746 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
                            </svg>
                        }
                    />
                </div>
            )}

            {/* Admin: Class Summary Table */}
            {isAdmin && loading && <TableSkeleton rows={6} cols={8} />}
            {isAdmin && !loading && classSummary.length > 0 && (
                <SectionCard
                    title="Ringkasan Per Kelas"
                    description={`Kehadiran hari ini, jurnal bulan berjalan, dan capaian nilai terhadap KKM ${kkm}.`}
                    noPadding
                    actions={
                        <Link
                            href="/dashboard/kepala-sekolah"
                            className="text-xs font-semibold text-[var(--brand-primary)] hover:underline inline-flex items-center gap-1"
                        >
                            Buka Monitoring Sekolah
                            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                            </svg>
                        </Link>
                    }
                >
                    <div className="overflow-x-auto">
                        <table className="table-ledger">
                            <thead>
                                <tr>
                                    <th className="text-left">Kelas</th>
                                    <th className="text-center">Siswa</th>
                                    <th className="text-center">Hadir</th>
                                    <th className="text-center">Sakit</th>
                                    <th className="text-center">Izin</th>
                                    <th className="text-center">Alpha</th>
                                    <th className="text-center">Jurnal</th>
                                    <th className="text-center">Rata-rata</th>
                                    <th className="text-right">Aksi</th>
                                </tr>
                            </thead>
                            <tbody>
                                {classSummary.map((cs) => {
                                    const gradeTone =
                                        cs.rataRataNilai >= Math.min(90, kkm + 10)
                                            ? "text-teal-700"
                                            : cs.rataRataNilai >= kkm
                                                ? "text-amber-700"
                                                : cs.rataRataNilai > 0
                                                    ? "text-rose-600"
                                                    : "text-slate-400"
                                    return (
                                        <tr key={cs.kelas}>
                                            <td>
                                                <div className="flex items-center gap-2.5">
                                                    <span className="w-7 h-7 rounded-lg bg-[var(--brand-soft)] border border-[#cfe0ec] text-[var(--brand-primary)] font-display font-bold text-xs flex items-center justify-center tabular-nums">
                                                        {cs.kelas}
                                                    </span>
                                                    <span className="font-semibold text-[var(--ink-primary)]">
                                                        Kelas {cs.kelas}
                                                    </span>
                                                </div>
                                            </td>
                                            <td className="text-center font-semibold font-mono tabular-nums">
                                                {cs.totalSiswa}
                                            </td>
                                            <td className="text-center">
                                                <StatusBadge tone="success" size="xs">
                                                    {cs.hadir}
                                                </StatusBadge>
                                            </td>
                                            <td className="text-center">
                                                <StatusBadge tone={cs.sakit > 0 ? "warning" : "neutral"} size="xs">
                                                    {cs.sakit}
                                                </StatusBadge>
                                            </td>
                                            <td className="text-center">
                                                <StatusBadge tone={cs.izin > 0 ? "info" : "neutral"} size="xs">
                                                    {cs.izin}
                                                </StatusBadge>
                                            </td>
                                            <td className="text-center">
                                                <StatusBadge tone={cs.alpha > 0 ? "danger" : "neutral"} size="xs">
                                                    {cs.alpha}
                                                </StatusBadge>
                                            </td>
                                            <td className="text-center font-mono font-semibold text-violet-700 tabular-nums">
                                                {cs.jurnalBulanIni}
                                            </td>
                                            <td className={`text-center font-mono font-bold tabular-nums ${gradeTone}`}>
                                                {cs.rataRataNilai || "—"}
                                            </td>
                                            <td className="text-right">
                                                <div className="inline-flex items-center gap-1.5">
                                                    <Link
                                                        href={`/dashboard/rekap-absensi?kelas=${cs.kelas}`}
                                                        className="px-2.5 py-1 text-xs font-semibold text-[var(--ink-secondary)] hover:text-[var(--brand-primary)] hover:bg-[var(--brand-soft)] rounded-md transition-colors"
                                                    >
                                                        Absensi
                                                    </Link>
                                                    <Link
                                                        href={`/dashboard/rekap-nilai?kelas=${cs.kelas}`}
                                                        className="px-2.5 py-1 text-xs font-semibold text-[var(--ink-secondary)] hover:text-[var(--brand-primary)] hover:bg-[var(--brand-soft)] rounded-md transition-colors"
                                                    >
                                                        Nilai
                                                    </Link>
                                                </div>
                                            </td>
                                        </tr>
                                    )
                                })}
                            </tbody>
                            <tfoot>
                                <tr className="bg-slate-50 border-t-2 border-[var(--border-subtle)] font-semibold">
                                    <td className="px-4 py-3 font-display font-bold text-[var(--ink-primary)]">
                                        Total Sekolah
                                    </td>
                                    <td className="px-4 py-3 text-center font-mono font-bold tabular-nums">
                                        {classSummary.reduce((sum, cs) => sum + cs.totalSiswa, 0)}
                                    </td>
                                    <td className="px-4 py-3 text-center font-mono font-bold text-teal-700 tabular-nums">
                                        {classSummary.reduce((sum, cs) => sum + cs.hadir, 0)}
                                    </td>
                                    <td className="px-4 py-3 text-center font-mono font-bold text-amber-700 tabular-nums">
                                        {classSummary.reduce((sum, cs) => sum + cs.sakit, 0)}
                                    </td>
                                    <td className="px-4 py-3 text-center font-mono font-bold text-sky-700 tabular-nums">
                                        {classSummary.reduce((sum, cs) => sum + cs.izin, 0)}
                                    </td>
                                    <td className="px-4 py-3 text-center font-mono font-bold text-rose-600 tabular-nums">
                                        {classSummary.reduce((sum, cs) => sum + cs.alpha, 0)}
                                    </td>
                                    <td className="px-4 py-3 text-center font-mono font-bold text-violet-700 tabular-nums">
                                        {classSummary.reduce((sum, cs) => sum + cs.jurnalBulanIni, 0)}
                                    </td>
                                    <td className="px-4 py-3 text-center font-mono font-bold text-[var(--ink-primary)] tabular-nums">
                                        {overallAverage ?? "—"}
                                    </td>
                                    <td className="px-4 py-3" />
                                </tr>
                            </tfoot>
                        </table>
                    </div>
                </SectionCard>
            )}

            {/* Quick Actions */}
            <section aria-labelledby="quick-actions-heading">
                <div className="flex items-center justify-between mb-3">
                    <h2 id="quick-actions-heading" className="font-display text-base font-bold text-[var(--ink-primary)]">
                        Aksi Cepat
                    </h2>
                </div>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                    {quickActions.map((action) => (
                        <Link
                            key={action.href}
                            href={action.href}
                            className="surface-card surface-card-interactive p-4 flex items-start gap-3.5 group"
                        >
                            <div
                                className={`w-10 h-10 rounded-[10px] border flex items-center justify-center shrink-0 transition-transform duration-150 group-hover:scale-105 ${actionToneClasses[action.tone]}`}
                            >
                                {action.icon}
                            </div>
                            <div className="min-w-0 flex-1">
                                <p className="font-display font-semibold text-sm text-[var(--ink-primary)] group-hover:text-[var(--brand-primary)] transition-colors truncate">
                                    {action.label}
                                </p>
                                <p className="text-xs text-[var(--ink-muted)] mt-0.5 line-clamp-2 leading-snug">
                                    {action.desc}
                                </p>
                            </div>
                        </Link>
                    ))}
                </div>
            </section>

            {/* Institutional Info Strip */}
            <section aria-labelledby="school-info-heading">
                <div className="flex items-center justify-between mb-3">
                    <h2 id="school-info-heading" className="font-display text-base font-bold text-[var(--ink-primary)]">
                        Informasi Sekolah
                    </h2>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                    <div className="surface-card p-4 flex items-center gap-3.5">
                        <div className="w-10 h-10 rounded-xl bg-[var(--brand-soft)] border border-[#cfe0ec] text-[var(--brand-primary)] flex items-center justify-center shrink-0">
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                            </svg>
                        </div>
                        <div className="min-w-0 flex-1">
                            <p className="text-[11px] font-semibold text-[var(--ink-subtle)] uppercase tracking-wider">
                                Kepala Sekolah
                            </p>
                            <p className="text-sm font-semibold text-[var(--ink-primary)] truncate mt-0.5">
                                {schoolSettings.kepalaSekolah || "Belum diatur"}
                            </p>
                        </div>
                    </div>

                    <div className="surface-card p-4 flex items-center gap-3.5">
                        <div className="w-10 h-10 rounded-xl bg-violet-50 border border-violet-200/80 text-violet-700 flex items-center justify-center shrink-0">
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                            </svg>
                        </div>
                        <div className="min-w-0 flex-1">
                            <p className="text-[11px] font-semibold text-[var(--ink-subtle)] uppercase tracking-wider">
                                {isAdmin ? "Peran Anda" : isGuruMapel ? "Guru Mata Pelajaran" : `Wali Kelas ${userKelas || "—"}`}
                            </p>
                            <p className="text-sm font-semibold text-[var(--ink-primary)] truncate mt-0.5">
                                {isAdmin
                                    ? "Administrator"
                                    : isGuruMapel
                                        ? session?.user?.mapelDiampu || session?.user?.name || "—"
                                        : myWaliInfo?.nama || session?.user?.name || "—"}
                            </p>
                        </div>
                    </div>

                    <div className="surface-card p-4 flex items-center gap-3.5">
                        <div className="w-10 h-10 rounded-xl bg-teal-50 border border-teal-200/80 text-teal-700 flex items-center justify-center shrink-0">
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                            </svg>
                        </div>
                        <div className="min-w-0 flex-1">
                            <p className="text-[11px] font-semibold text-[var(--ink-subtle)] uppercase tracking-wider">
                                Tahun Ajaran &amp; KKM
                            </p>
                            <p className="text-sm font-semibold text-[var(--ink-primary)] font-mono tabular-nums truncate mt-0.5">
                                {schoolSettings.tahunAjaran || getDefaultAcademicYear()} &bull; KKM {kkm}
                            </p>
                        </div>
                    </div>
                </div>
            </section>

            {/* Role-specific Secondary Shortcuts */}
            {isAdmin ? (
                <section aria-label="Modul Operasional">
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        {[
                            {
                                href: "/dashboard/perpustakaan",
                                title: "Perpustakaan",
                                desc: "Kelola katalog & peminjaman buku",
                                tone: "bg-sky-50 text-sky-700 border-sky-200/80",
                                icon: (
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M8 14v3m4-3v3m4-3v3M3 21h18M3 10h18M3 7l9-4 9 4M4 10h16v11H4V10z" />
                                ),
                            },
                            {
                                href: "/dashboard/aset",
                                title: "Data Aset",
                                desc: "Inventaris barang & KIB A–E",
                                tone: "bg-amber-50 text-amber-700 border-amber-200/80",
                                icon: (
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" />
                                ),
                            },
                            {
                                href: "/dashboard/absensi-guru",
                                title: "Daftar Hadir Guru",
                                desc: "Pencatatan kehadiran pengajar",
                                tone: "bg-teal-50 text-teal-700 border-teal-200/80",
                                icon: (
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                                ),
                            },
                        ].map((item) => (
                            <Link
                                key={item.href}
                                href={item.href}
                                className="surface-card surface-card-interactive p-4.5 flex items-center gap-4 group"
                            >
                                <div className={`w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 ${item.tone}`}>
                                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                                        {item.icon}
                                    </svg>
                                </div>
                                <div className="flex-1 min-w-0">
                                    <h3 className="font-display font-semibold text-sm text-[var(--ink-primary)] group-hover:text-[var(--brand-primary)] transition-colors">
                                        {item.title}
                                    </h3>
                                    <p className="text-xs text-[var(--ink-muted)] truncate mt-0.5">{item.desc}</p>
                                </div>
                                <svg
                                    className="w-4 h-4 text-slate-400 group-hover:text-[var(--brand-primary)] group-hover:translate-x-0.5 transition-all shrink-0"
                                    fill="none"
                                    viewBox="0 0 24 24"
                                    stroke="currentColor"
                                    strokeWidth={2}
                                >
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                                </svg>
                            </Link>
                        ))}
                    </div>
                </section>
            ) : (
                <section aria-label="Tautan Lanjutan">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <Link
                            href="/dashboard/rekap-nilai"
                            className="surface-card surface-card-interactive p-4.5 flex items-center gap-4 group"
                        >
                            <div className="w-11 h-11 rounded-xl bg-teal-50 border border-teal-200/80 text-teal-700 flex items-center justify-center shrink-0">
                                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                                </svg>
                            </div>
                            <div className="flex-1 min-w-0">
                                <h3 className="font-display font-semibold text-sm text-[var(--ink-primary)] group-hover:text-[var(--brand-primary)] transition-colors">
                                    Rekap Nilai &amp; Leger
                                </h3>
                                <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                                    Lihat rekapitulasi nilai siswa per semester dan unduh Leger Resmi.
                                </p>
                            </div>
                            <svg
                                className="w-4 h-4 text-slate-400 group-hover:text-[var(--brand-primary)] group-hover:translate-x-0.5 transition-all shrink-0"
                                fill="none"
                                viewBox="0 0 24 24"
                                stroke="currentColor"
                                strokeWidth={2}
                            >
                                <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                            </svg>
                        </Link>

                        {!isGuruMapel && (
                            <Link
                                href="/dashboard/siswa"
                                className="surface-card surface-card-interactive p-4.5 flex items-center gap-4 group"
                            >
                                <div className="w-11 h-11 rounded-xl bg-[var(--brand-soft)] border border-[#cfe0ec] text-[var(--brand-primary)] flex items-center justify-center shrink-0">
                                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z" />
                                    </svg>
                                </div>
                                <div className="flex-1 min-w-0">
                                    <h3 className="font-display font-semibold text-sm text-[var(--ink-primary)] group-hover:text-[var(--brand-primary)] transition-colors">
                                        Data Siswa
                                    </h3>
                                    <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                                        Kelola biodata dan daftar siswa Kelas {userKelas || "Anda"}.
                                    </p>
                                </div>
                                <svg
                                    className="w-4 h-4 text-slate-400 group-hover:text-[var(--brand-primary)] group-hover:translate-x-0.5 transition-all shrink-0"
                                    fill="none"
                                    viewBox="0 0 24 24"
                                    stroke="currentColor"
                                    strokeWidth={2}
                                >
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                                </svg>
                            </Link>
                        )}
                    </div>
                </section>
            )}
        </div>
    )
}
