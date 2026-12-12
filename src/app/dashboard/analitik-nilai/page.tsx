"use client"

import { useState, useEffect, useCallback, useMemo, useRef } from "react"
import { useSession } from "next-auth/react"
import toast from "react-hot-toast"
import { getAcademicYearOptions } from "@/lib/academicYear"
import { getMapelShortLabel } from "@/lib/mapelConfig"
import { useSchoolSettings } from "@/components/SchoolSettingsProvider"
import {
    PageHeader,
    StatCard,
    SectionCard,
    StatusBadge,
    Button,
    SelectKelas,
    EmptyState,
    StatCardSkeleton,
    CardGridSkeleton,
} from "@/components/ui"

interface SubjectStats {
    avg: number
    min: number
    max: number
    count: number
}

interface StudentRank {
    id: string
    nama: string
    avg: number
    gradeCount: number
    rank?: number
}

interface StudentDetail {
    id: string
    nama: string
    rank: number
    totalStudents: number
    overallAvg: number
    subjectAverages: {
        mapel: string
        avg: number
        grades: Record<string, number>
    }[]
}

interface AnalyticsData {
    kelas: number
    kkm?: number
    totalStudents: number
    totalGrades: number
    overallClassAvg: number
    subjects: string[]
    gradeTypes: string[]
    subjectStats: Record<string, SubjectStats>
    topStudents: StudentRank[]
    bottomStudents: StudentRank[]
    distribution: {
        excellent: number
        good: number
        average: number
        belowAverage: number
        poor: number
    }
    students: { id: string; nama: string }[]
    studentDetail?: StudentDetail
}

function getScoreTone(value: number, kkm: number): "success" | "info" | "warning" | "danger" {
    if (value >= 90) return "success"
    if (value >= 80 && value >= kkm) return "info"
    if (value >= kkm) return "warning"
    return "danger"
}

export default function AnalitikNilaiPage() {
    const { data: session } = useSession()
    const { settings: schoolSettings, getMapelDisplayName } = useSchoolSettings()
    const isAdmin = session?.user?.role === "admin"
    const isPengawas = session?.user?.role === "pengawas"
    const isKepsek = session?.user?.role === "kepsek"
    const isGuruMapel = session?.user?.role === "guru_mapel"
    const canSelectKelas = isAdmin || isPengawas || isKepsek || isGuruMapel
    const userKelas = session?.user?.kelas

    const [kelas, setKelas] = useState(userKelas || 1)
    const [semester, setSemester] = useState(1)
    const [tahunAjaran, setTahunAjaran] = useState(schoolSettings.tahunAjaran || "2026/2027")
    const [data, setData] = useState<AnalyticsData | null>(null)
    const [loading, setLoading] = useState(true)
    const [selectedStudent, setSelectedStudent] = useState<string | null>(null)
    const initializedSettingsRef = useRef(false)

    const yearOptions = useMemo(() => getAcademicYearOptions(tahunAjaran), [tahunAjaran])

    useEffect(() => {
        if (!canSelectKelas && userKelas) {
            setKelas(userKelas)
        } else if (typeof window !== "undefined") {
            const params = new URLSearchParams(window.location.search)
            const qKelas = params.get("kelas")
            if (qKelas && [1, 2, 3, 4, 5, 6].includes(Number(qKelas))) {
                setKelas(Number(qKelas))
            }
        }
    }, [canSelectKelas, userKelas])

    useEffect(() => {
        if (initializedSettingsRef.current) return
        initializedSettingsRef.current = true
        fetch("/api/settings/school")
            .then((res) => (res.ok ? res.json() : null))
            .then((resData) => {
                if (resData?.semesterAktif) setSemester(Number(resData.semesterAktif))
                if (resData?.tahunAjaran) setTahunAjaran(resData.tahunAjaran)
            })
            .catch(() => {})
    }, [])

    const fetchData = useCallback(
        async (signal?: AbortSignal) => {
            try {
                setLoading(true)
                const params = new URLSearchParams({
                    kelas: kelas.toString(),
                    semester: semester.toString(),
                    tahunAjaran,
                })
                if (selectedStudent) params.append("siswaId", selectedStudent)

                const res = await fetch(`/api/analytics/nilai?${params}`, { signal })
                if (signal?.aborted) return
                if (res.ok) {
                    const result = await res.json()
                    if (signal?.aborted) return
                    setData(result)
                } else {
                    setData(null)
                    toast.error("Gagal memuat analitik nilai")
                }
            } catch (err) {
                if (err instanceof DOMException && err.name === "AbortError") return
                toast.error("Gagal memuat data")
            } finally {
                if (!signal?.aborted) setLoading(false)
            }
        },
        [kelas, semester, selectedStudent, tahunAjaran]
    )

    useEffect(() => {
        const controller = new AbortController()
        fetchData(controller.signal)
        return () => controller.abort()
    }, [fetchData])

    const kkm = data?.kkm ?? schoolSettings.kkm ?? 70

    return (
        <div className="space-y-6">
            <PageHeader
                eyebrow="Analisis Akademik"
                title={`Analitik Nilai Kelas ${kelas}`}
                description={`Distribusi capaian, rata-rata per mata pelajaran, dan pemeringkatan siswa • KKM ${kkm}`}
                actions={
                    <div className="flex flex-wrap items-center gap-2">
                        <SelectKelas
                            value={kelas}
                            onChange={(k) => {
                                setKelas(k)
                                setSelectedStudent(null)
                            }}
                            disabled={!canSelectKelas}
                            label=""
                        />

                        <select
                            aria-label="Tahun ajaran"
                            value={tahunAjaran}
                            onChange={(e) => {
                                setTahunAjaran(e.target.value)
                                setSelectedStudent(null)
                            }}
                            className="input-field !w-auto h-[38px] font-mono tabular-nums font-medium cursor-pointer"
                        >
                            {yearOptions.map((y) => (
                                <option key={y} value={y}>
                                    TP {y}
                                </option>
                            ))}
                        </select>

                        <select
                            aria-label="Semester"
                            value={semester}
                            onChange={(e) => {
                                setSemester(Number(e.target.value))
                                setSelectedStudent(null)
                            }}
                            className="input-field !w-auto h-[38px] font-medium cursor-pointer"
                        >
                            <option value={1}>Semester 1</option>
                            <option value={2}>Semester 2</option>
                        </select>

                        {data && data.students.length > 0 && (
                            <select
                                aria-label="Pilih siswa"
                                value={selectedStudent || ""}
                                onChange={(e) => setSelectedStudent(e.target.value || null)}
                                className="input-field !w-auto max-w-[200px] h-[38px] font-medium cursor-pointer"
                            >
                                <option value="">Semua Siswa</option>
                                {data.students.map((s) => (
                                    <option key={s.id} value={s.id}>
                                        {s.nama}
                                    </option>
                                ))}
                            </select>
                        )}
                    </div>
                }
            />

            {loading ? (
                <div className="space-y-6">
                    <StatCardSkeleton count={4} />
                    <CardGridSkeleton count={4} />
                </div>
            ) : !data ? (
                <SectionCard>
                    <EmptyState
                        title="Data analitik tidak tersedia"
                        description="Gagal memuat statistik nilai untuk filter yang dipilih."
                    />
                </SectionCard>
            ) : selectedStudent && data.studentDetail ? (
                <StudentDetailView
                    detail={data.studentDetail}
                    gradeTypes={data.gradeTypes}
                    kkm={kkm}
                    kelas={kelas}
                    getMapelDisplayName={getMapelDisplayName}
                    onBack={() => setSelectedStudent(null)}
                />
            ) : (
                <>
                    {/* Overview KPI Cards */}
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                        <StatCard
                            label="Total Siswa"
                            value={data.totalStudents}
                            hint={`Kelas ${kelas} aktif`}
                            tone="brand"
                            icon={
                                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
                                </svg>
                            }
                        />
                        <StatCard
                            label="Entri Nilai"
                            value={data.totalGrades}
                            hint={`Semester ${semester} • TP ${tahunAjaran}`}
                            tone="purple"
                            icon={
                                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
                                </svg>
                            }
                        />
                        <StatCard
                            label="Rata-rata Kelas"
                            value={data.totalGrades > 0 ? data.overallClassAvg : "-"}
                            hint={`KKM Sekolah: ${kkm}`}
                            tone={data.overallClassAvg >= kkm ? "success" : "warning"}
                            icon={
                                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" />
                                </svg>
                            }
                        />
                        <StatCard
                            label="Mata Pelajaran Dinilai"
                            value={data.subjects.length}
                            hint="Tersedia pada semester ini"
                            tone="info"
                            icon={
                                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
                                </svg>
                            }
                        />
                    </div>

                    {data.totalGrades === 0 ? (
                        <SectionCard>
                            <EmptyState
                                title="Belum ada nilai yang diinput"
                                description={`Belum ada data penilaian pada Kelas ${kelas} Semester ${semester} (${tahunAjaran}). Analitik akan muncul otomatis setelah nilai diinput.`}
                            />
                        </SectionCard>
                    ) : (
                        <>
                            {/* Distribution & Subject Stats */}
                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                                <SectionCard
                                    title="Distribusi Nilai"
                                    description={`Sebaran seluruh entri nilai berdasarkan ambang KKM (${kkm})`}
                                >
                                    <div className="space-y-3.5">
                                        {(() => {
                                            const items: Array<{
                                                label: string
                                                count: number
                                                barClass: string
                                                tone: "success" | "info" | "warning" | "danger"
                                            }> = [
                                                {
                                                    label: `Sangat Baik (≥ ${Math.max(90, kkm)})`,
                                                    count: data.distribution.excellent,
                                                    barClass: "bg-teal-600",
                                                    tone: "success",
                                                },
                                            ]
                                            if (kkm < 90) {
                                                items.push({
                                                    label: `Baik (${Math.max(80, kkm)}–89)`,
                                                    count: data.distribution.good,
                                                    barClass: "bg-sky-600",
                                                    tone: "info",
                                                })
                                            }
                                            if (kkm < 80) {
                                                items.push({
                                                    label: `Cukup (${kkm}–79)`,
                                                    count: data.distribution.average,
                                                    barClass: "bg-amber-500",
                                                    tone: "warning",
                                                })
                                            }
                                            if (kkm > 0) {
                                                items.push({
                                                    label: `Kurang (${Math.max(0, kkm - 10)}–${Math.max(0, kkm - 1)})`,
                                                    count: data.distribution.belowAverage,
                                                    barClass: "bg-orange-500",
                                                    tone: "warning",
                                                })
                                            }
                                            if (kkm > 10) {
                                                items.push({
                                                    label: `Perlu Perhatian (< ${Math.max(0, kkm - 10)})`,
                                                    count: data.distribution.poor,
                                                    barClass: "bg-rose-600",
                                                    tone: "danger",
                                                })
                                            }
                                            return items
                                        })().map((item) => {
                                            const percentage =
                                                data.totalGrades > 0
                                                    ? Math.round((item.count / data.totalGrades) * 100)
                                                    : 0
                                            return (
                                                <div key={item.label} className="space-y-1.5">
                                                    <div className="flex items-center justify-between text-xs">
                                                        <span className="font-semibold text-[var(--ink-secondary)]">
                                                            {item.label}
                                                        </span>
                                                        <span className="font-mono tabular-nums text-[var(--ink-muted)]">
                                                            <strong className="text-[var(--ink-primary)]">{item.count}</strong>{" "}
                                                            ({percentage}%)
                                                        </span>
                                                    </div>
                                                    <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                                                        <div
                                                            className={`h-full rounded-full transition-all duration-300 ${item.barClass}`}
                                                            style={{ width: `${percentage}%` }}
                                                        />
                                                    </div>
                                                </div>
                                            )
                                        })}
                                    </div>
                                </SectionCard>

                                <SectionCard
                                    title="Rata-rata Per Mata Pelajaran"
                                    description="Nilai minimum, rata-rata, dan maksimum setiap mapel"
                                >
                                    <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                                        {Object.entries(data.subjectStats).map(([mapelCode, stats]) => (
                                            <div
                                                key={mapelCode}
                                                className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-slate-50/90 border border-[var(--border-subtle)] rounded-[10px]"
                                            >
                                                <div className="min-w-0">
                                                    <p className="text-sm font-semibold text-[var(--ink-primary)] truncate">
                                                        {getMapelDisplayName(kelas, mapelCode)}
                                                    </p>
                                                    <p className="text-[11px] text-[var(--ink-muted)] font-mono tabular-nums">
                                                        {stats.count} nilai • Min {stats.min} • Max {stats.max}
                                                    </p>
                                                </div>
                                                <StatusBadge
                                                    tone={getScoreTone(stats.avg, kkm)}
                                                    size="md"
                                                >
                                                    {stats.avg}
                                                </StatusBadge>
                                            </div>
                                        ))}
                                    </div>
                                </SectionCard>
                            </div>

                            {/* Rankings */}
                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                                <SectionCard
                                    title="Top 5 Siswa Terbaik"
                                    description="Klik nama siswa untuk melihat profil nilai per mapel"
                                    icon={
                                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M5 3v4M3 5h4M6 17v4m-2-2h4m5-16l2.286 6.857L21 12l-5.714 2.143L13 21l-2.286-6.857L5 12l5.714-2.143L13 3z" />
                                        </svg>
                                    }
                                >
                                    {data.topStudents.length === 0 ? (
                                        <EmptyState compact title="Belum ada peringkat" />
                                    ) : (
                                        <div className="space-y-2">
                                            {data.topStudents.map((student, i) => {
                                                const displayRank = student.rank ?? i + 1
                                                return (
                                                    <button
                                                        type="button"
                                                        key={student.id}
                                                        onClick={() => setSelectedStudent(student.id)}
                                                        className="w-full text-left flex items-center gap-3 p-3 bg-slate-50/80 border border-[var(--border-subtle)] rounded-[10px] hover:bg-[var(--brand-soft)]/50 hover:border-[#c9ddea] cursor-pointer transition-colors"
                                                    >
                                                        <span
                                                            className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-mono font-bold shrink-0 ${
                                                                displayRank === 1
                                                                    ? "bg-amber-400 text-amber-950"
                                                                    : displayRank === 2
                                                                        ? "bg-slate-300 text-slate-800"
                                                                        : displayRank === 3
                                                                            ? "bg-orange-300 text-orange-950"
                                                                            : "bg-slate-200 text-slate-700"
                                                            }`}
                                                        >
                                                            #{displayRank}
                                                        </span>
                                                        <div className="flex-1 min-w-0">
                                                            <p className="text-sm font-semibold text-[var(--ink-primary)] truncate">
                                                                {student.nama}
                                                            </p>
                                                            <p className="text-[11px] text-[var(--ink-muted)] font-mono tabular-nums">
                                                                {student.gradeCount} entri nilai
                                                            </p>
                                                        </div>
                                                        <StatusBadge tone={getScoreTone(student.avg, kkm)} size="md">
                                                            {student.avg}
                                                        </StatusBadge>
                                                    </button>
                                                )
                                            })}
                                        </div>
                                    )}
                                </SectionCard>

                                <SectionCard
                                    title="Siswa Perlu Perhatian"
                                    description="Prioritas pendampingan belajar atau remedial"
                                    icon={
                                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
                                        </svg>
                                    }
                                >
                                    {data.bottomStudents.length === 0 ? (
                                        <EmptyState compact title="Tidak ada data" />
                                    ) : (
                                        <div className="space-y-2">
                                            {data.bottomStudents.map((student, i) => (
                                                <button
                                                    type="button"
                                                    key={student.id}
                                                    onClick={() => setSelectedStudent(student.id)}
                                                    className="w-full text-left flex items-center gap-3 p-3 bg-rose-50/50 border border-rose-200/80 rounded-[10px] hover:bg-rose-50 cursor-pointer transition-colors"
                                                >
                                                    <span className="w-8 h-8 rounded-full bg-rose-100 text-rose-700 border border-rose-200 flex items-center justify-center text-xs font-mono font-bold shrink-0">
                                                        #{student.rank ?? data.totalStudents - i}
                                                    </span>
                                                    <div className="flex-1 min-w-0">
                                                        <p className="text-sm font-semibold text-[var(--ink-primary)] truncate">
                                                            {student.nama}
                                                        </p>
                                                        <p className="text-[11px] text-[var(--ink-muted)] font-mono tabular-nums">
                                                            {student.gradeCount} entri nilai
                                                        </p>
                                                    </div>
                                                    <StatusBadge tone={getScoreTone(student.avg, kkm)} size="md">
                                                        {student.avg}
                                                    </StatusBadge>
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                </SectionCard>
                            </div>
                        </>
                    )}
                </>
            )}
        </div>
    )
}

function StudentDetailView({
    detail,
    gradeTypes,
    kkm,
    kelas,
    getMapelDisplayName,
    onBack,
}: {
    detail: StudentDetail
    gradeTypes: string[]
    kkm: number
    kelas: number
    getMapelDisplayName: (kelas: number, mapel: string) => string
    onBack: () => void
}) {
    return (
        <div className="space-y-6">
            {/* Student Summary Banner */}
            <div className="surface-card p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-l-4 border-l-[var(--brand-primary)]">
                <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={onBack}
                            icon={
                                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
                                </svg>
                            }
                        >
                            Semua Siswa
                        </Button>
                        <StatusBadge tone="brand">
                            Peringkat #{detail.rank} dari {detail.totalStudents} siswa
                        </StatusBadge>
                    </div>
                    <h2 className="font-display text-xl sm:text-2xl font-bold text-[var(--ink-primary)] pt-1">
                        {detail.nama}
                    </h2>
                </div>
                <div className="flex items-center gap-4 shrink-0">
                    <div className="text-right">
                        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                            Rata-rata
                        </p>
                        <p className="font-display text-3xl font-bold font-mono tabular-nums text-[var(--brand-primary)]">
                            {detail.overallAvg}
                        </p>
                    </div>
                    <div className="w-14 h-14 rounded-2xl bg-[var(--brand-primary)] text-white flex items-center justify-center font-display font-mono text-xl font-bold shadow-sm">
                        #{detail.rank}
                    </div>
                </div>
            </div>

            {/* Subject Grades Table */}
            <SectionCard
                title="Rincian Nilai Per Mata Pelajaran"
                description={`Ambang batas ketuntasan (KKM): ${kkm}`}
                noPadding
            >
                {detail.subjectAverages.length === 0 ? (
                    <EmptyState compact title="Belum ada nilai tercatat untuk siswa ini" />
                ) : (
                    <div className="overflow-x-auto">
                        <table className="table-ledger">
                            <thead>
                                <tr>
                                    <th>Mata Pelajaran</th>
                                    {gradeTypes.map((type) => (
                                        <th key={type} className="text-center w-16">
                                            {type}
                                        </th>
                                    ))}
                                    <th className="text-center w-24">Rata-rata</th>
                                </tr>
                            </thead>
                            <tbody>
                                {detail.subjectAverages.map((subj) => (
                                    <tr key={subj.mapel}>
                                        <td className="font-semibold text-[var(--ink-primary)]">
                                            {getMapelDisplayName(kelas, subj.mapel)}
                                        </td>
                                        {gradeTypes.map((type) => (
                                            <td key={type} className="text-center font-mono tabular-nums">
                                                {subj.grades[type] !== undefined ? (
                                                    <span
                                                        className={
                                                            subj.grades[type] >= kkm
                                                                ? "text-teal-700 font-semibold"
                                                                : "text-rose-600 font-semibold"
                                                        }
                                                    >
                                                        {subj.grades[type]}
                                                    </span>
                                                ) : (
                                                    <span className="text-slate-300">—</span>
                                                )}
                                            </td>
                                        ))}
                                        <td className="text-center">
                                            <StatusBadge tone={getScoreTone(subj.avg, kkm)} size="sm">
                                                {subj.avg}
                                            </StatusBadge>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </SectionCard>

            {/* Performance Chart */}
            {detail.subjectAverages.length > 0 && (
                <SectionCard
                    title="Grafik Capaian Per Mata Pelajaran"
                    description={`Garis putus-putus menandai KKM (${kkm})`}
                    footer={
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--ink-muted)]">
                            <span className="font-semibold text-[var(--ink-secondary)]">Keterangan Mapel:</span>
                            {detail.subjectAverages.map((subj) => {
                                const displayName = getMapelDisplayName(kelas, subj.mapel)
                                const shortLabel = getMapelShortLabel(subj.mapel, displayName)
                                return (
                                    <span key={subj.mapel} className="inline-flex items-center gap-1">
                                        <strong className="font-mono text-[var(--ink-primary)]">{shortLabel}</strong>
                                        <span>= {displayName}</span>
                                    </span>
                                )
                            })}
                        </div>
                    }
                >
                    <div className="relative pt-2">
                        <div className="flex items-end gap-2.5 h-52 overflow-x-auto pb-1">
                            {detail.subjectAverages.map((subj) => {
                                const displayName = getMapelDisplayName(kelas, subj.mapel)
                                const shortLabel = getMapelShortLabel(subj.mapel, displayName)
                                const barColor =
                                    subj.avg >= 90
                                        ? "bg-teal-600"
                                        : subj.avg >= 80 && subj.avg >= kkm
                                            ? "bg-sky-600"
                                            : subj.avg >= kkm
                                                ? "bg-amber-500"
                                                : "bg-rose-600"
                                return (
                                    <div
                                        key={subj.mapel}
                                        className="flex-1 min-w-[52px] flex flex-col items-center gap-2"
                                    >
                                        <span className="text-xs font-mono font-bold tabular-nums text-[var(--ink-primary)]">
                                            {subj.avg}
                                        </span>
                                        <div
                                            className="w-full max-w-[44px] bg-slate-100 rounded-t-lg relative overflow-hidden"
                                            style={{ height: "136px" }}
                                            title={`${displayName}: ${subj.avg}`}
                                        >
                                            <div
                                                className="absolute inset-x-0 border-t border-dashed border-slate-400/70 z-10 pointer-events-none"
                                                style={{ bottom: `${Math.min(100, Math.max(0, kkm))}%` }}
                                                aria-hidden="true"
                                            />
                                            <div
                                                className={`absolute bottom-0 inset-x-0 rounded-t-lg transition-all duration-300 ${barColor}`}
                                                style={{ height: `${Math.min(100, Math.max(0, subj.avg))}%` }}
                                            />
                                        </div>
                                        <span
                                            className="text-[11px] font-mono font-semibold text-[var(--ink-muted)] text-center truncate w-full"
                                            title={displayName}
                                        >
                                            {shortLabel}
                                        </span>
                                    </div>
                                )
                            })}
                        </div>
                    </div>
                </SectionCard>
            )}
        </div>
    )
}
