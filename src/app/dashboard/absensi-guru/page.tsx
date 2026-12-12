"use client"

import { useState, useEffect, useRef, useCallback } from "react"
import { useSession } from "next-auth/react"
import { useRouter } from "next/navigation"
import toast from "react-hot-toast"
import { getWIBDateString, getWIBMonthString } from "@/lib/dateUtils"
import { useUnsavedChanges } from "@/lib/useUnsavedChanges"
import {
    PageHeader,
    StatCard,
    StatusBadge,
    Button,
    Modal,
    ConfirmDialog,
    EmptyState,
    TableSkeleton,
    StatCardSkeleton,
} from "@/components/ui"
import type { StatusTone } from "@/components/ui"

interface TeacherAttendance {
    userId: string
    userName: string
    status?: string
    keterangan?: string
    waktuDatang: string
    ttdDatang: string
    waktuPulang: string
    ttdPulang: string
}

const TEACHER_STATUS_OPTIONS: Array<{ value: string; label: string; tone: StatusTone }> = [
    { value: "H", label: "Hadir", tone: "success" },
    { value: "S", label: "Sakit", tone: "warning" },
    { value: "I", label: "Izin", tone: "info" },
    { value: "DL", label: "Dinas Luar", tone: "info" },
    { value: "C", label: "Cuti", tone: "purple" },
    { value: "A", label: "Alpha", tone: "danger" },
]

interface Teacher {
    id: string
    name: string
    role: string
    kelas: number | null
}

function getRoleMeta(teacher: Teacher): { label: string; tone: StatusTone } {
    if (teacher.role === "admin") return { label: "Operator", tone: "neutral" }
    if (teacher.role === "kepsek") return { label: "Kepala Sekolah", tone: "brand" }
    if (teacher.role === "pengawas") return { label: "Pengawas", tone: "purple" }
    if (teacher.role === "guru_mapel") return { label: "Guru Mapel", tone: "info" }
    if (teacher.role === "guru" && !teacher.kelas) return { label: "Staf Sekolah", tone: "neutral" }
    return { label: `Wali Kelas ${teacher.kelas}`, tone: "brand" }
}

function getStatusSelectClass(status: string) {
    switch (status) {
        case "H":
            return "bg-teal-50 border-teal-200 text-teal-800"
        case "S":
            return "bg-amber-50 border-amber-200 text-amber-800"
        case "I":
        case "DL":
            return "bg-sky-50 border-sky-200 text-sky-800"
        case "C":
            return "bg-violet-50 border-violet-200 text-violet-800"
        case "A":
            return "bg-rose-50 border-rose-200 text-rose-700"
        default:
            return "bg-slate-50 border-slate-200 text-slate-700"
    }
}

export default function AbsensiGuruPage() {
    const { data: session, status: sessionStatus } = useSession()
    const router = useRouter()
    const isAdmin = session?.user?.role === "admin"
    const isSupervisor = session?.user?.role === "kepsek" || session?.user?.role === "pengawas"
    const canView = isAdmin || isSupervisor
    const isReadOnly = !isAdmin

    const [tanggal, setTanggal] = useState(getWIBDateString())
    const [bulan, setBulan] = useState(getWIBMonthString())
    const [teachers, setTeachers] = useState<Teacher[]>([])
    const [attendance, setAttendance] = useState<TeacherAttendance[]>([])
    const [loading, setLoading] = useState(true)
    const [saving, setSaving] = useState(false)
    const [isDirty, setIsDirty] = useState(false)
    const [pendingTanggal, setPendingTanggal] = useState<string | null>(null)
    const [exportingDaily, setExportingDaily] = useState(false)
    const [exportingMonthly, setExportingMonthly] = useState(false)
    const [activeSignature, setActiveSignature] = useState<{
        userId: string
        userName: string
        type: "datang" | "pulang"
        existingValue: string
    } | null>(null)

    const fetchSeqRef = useRef(0)

    useUnsavedChanges(isDirty && !isReadOnly)

    useEffect(() => {
        if (sessionStatus === "loading") return
        if (session && !canView) {
            toast.error("Akses ditolak. Hanya admin, kepala sekolah, atau pengawas yang dapat mengakses halaman ini.")
            router.push("/dashboard")
        }
    }, [session, sessionStatus, canView, router])

    const fetchData = useCallback(async () => {
        const seq = ++fetchSeqRef.current
        try {
            setLoading(true)
            const [teachersRes, attendanceRes] = await Promise.all([
                fetch("/api/users?role=guru,guru_mapel,kepsek,admin", { cache: "no-store" }),
                fetch(`/api/absensi-guru?tanggal=${encodeURIComponent(tanggal)}`, { cache: "no-store" }),
            ])

            if (seq !== fetchSeqRef.current) return

            if (teachersRes.ok) {
                const data = await teachersRes.json()
                const roleRank = (t: Teacher) => {
                    if (t.role === "kepsek") return 0
                    if (t.role === "guru" && t.kelas) return 1
                    if (t.role === "guru_mapel") return 2
                    return 3
                }

                const sortedData = (Array.isArray(data) ? [...data] : []).sort((a: Teacher, b: Teacher) => {
                    const rDiff = roleRank(a) - roleRank(b)
                    if (rDiff !== 0) return rDiff
                    if (a.role === "guru" && b.role === "guru") {
                        const kDiff = (a.kelas ?? 99) - (b.kelas ?? 99)
                        if (kDiff !== 0) return kDiff
                    }
                    return a.name.localeCompare(b.name, "id")
                })

                setTeachers(sortedData)
            } else {
                toast.error("Gagal memuat daftar guru")
            }

            if (attendanceRes.ok) {
                const data = await attendanceRes.json()
                setAttendance(Array.isArray(data) ? data : [])
            } else {
                setAttendance([])
            }
            setIsDirty(false)
        } catch {
            if (seq === fetchSeqRef.current) {
                toast.error("Gagal memuat data absensi guru")
            }
        } finally {
            if (seq === fetchSeqRef.current) {
                setLoading(false)
            }
        }
    }, [tanggal])

    useEffect(() => {
        if (canView) fetchData()
    }, [canView, fetchData])

    const updateAttendance = (userId: string, field: keyof TeacherAttendance, value: string) => {
        if (isReadOnly) return
        setIsDirty(true)
        setAttendance((prev) => {
            const existing = prev.find((a) => a.userId === userId)
            if (existing) {
                return prev.map((a) => (a.userId === userId ? { ...a, [field]: value } : a))
            }
            const teacher = teachers.find((t) => t.id === userId)
            return [
                ...prev,
                {
                    userId,
                    userName: teacher?.name || "",
                    status: field === "status" ? value : "H",
                    keterangan: field === "keterangan" ? value : "",
                    waktuDatang: field === "waktuDatang" ? value : "",
                    ttdDatang: field === "ttdDatang" ? value : "",
                    waktuPulang: field === "waktuPulang" ? value : "",
                    ttdPulang: field === "ttdPulang" ? value : "",
                },
            ]
        })
    }

    const handleMarkAllHadir = () => {
        if (isReadOnly || teachers.length === 0) return
        setIsDirty(true)
        setAttendance((prev) => {
            const byId = new Map(prev.map((item) => [item.userId, item]))
            return teachers.map((t) => {
                const existing = byId.get(t.id)
                if (existing) {
                    return existing.status ? existing : { ...existing, status: "H" }
                }
                return {
                    userId: t.id,
                    userName: t.name,
                    status: "H",
                    keterangan: "",
                    waktuDatang: "07:00",
                    ttdDatang: "",
                    waktuPulang: "",
                    ttdPulang: "",
                }
            })
        })
        toast.success("Semua guru ditandai Hadir (belum disimpan)")
    }

    const handleSave = async () => {
        if (isReadOnly || saving) return
        if (attendance.length === 0) {
            toast.error("Belum ada data kehadiran guru yang diisi")
            return
        }
        setSaving(true)
        try {
            const res = await fetch("/api/absensi-guru", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ tanggal, attendance }),
            })
            if (res.ok) {
                setIsDirty(false)
                toast.success("Absensi guru berhasil disimpan!")
            } else {
                const err = await res.json().catch(() => null)
                toast.error(err?.error || "Gagal menyimpan absensi guru")
            }
        } catch {
            toast.error("Terjadi kesalahan saat menyimpan")
        } finally {
            setSaving(false)
        }
    }

    const handleExportDaily = async () => {
        if (exportingDaily) return
        setExportingDaily(true)
        try {
            const res = await fetch("/api/absensi-guru/export", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ tanggal, type: "daily" }),
            })
            if (res.ok) {
                const blob = await res.blob()
                const url = window.URL.createObjectURL(blob)
                const a = document.createElement("a")
                a.href = url
                a.download = `absensi-guru-${tanggal}.xlsx`
                document.body.appendChild(a)
                a.click()
                window.URL.revokeObjectURL(url)
                document.body.removeChild(a)
                toast.success("Excel Harian berhasil diunduh!")
            } else {
                toast.error("Gagal export Excel harian")
            }
        } catch {
            toast.error("Terjadi kesalahan saat export")
        } finally {
            setExportingDaily(false)
        }
    }

    const handleExportMonthly = async () => {
        if (exportingMonthly) return
        setExportingMonthly(true)
        try {
            const res = await fetch("/api/absensi-guru/export", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ bulan, type: "monthly" }),
            })
            if (res.ok) {
                const blob = await res.blob()
                const url = window.URL.createObjectURL(blob)
                const a = document.createElement("a")
                a.href = url
                a.download = `rekap-absensi-${bulan}.xlsx`
                document.body.appendChild(a)
                a.click()
                window.URL.revokeObjectURL(url)
                document.body.removeChild(a)
                toast.success("Excel Bulanan berhasil diunduh!")
            } else {
                toast.error("Gagal export Excel bulanan")
            }
        } catch {
            toast.error("Terjadi kesalahan saat export")
        } finally {
            setExportingMonthly(false)
        }
    }

    const handleTanggalChange = (nextDate: string) => {
        if (!nextDate || nextDate === tanggal) return
        if (isDirty && !isReadOnly) {
            setPendingTanggal(nextDate)
            return
        }
        setTanggal(nextDate)
    }

    const getAttendanceForTeacher = (userId: string): TeacherAttendance | undefined => {
        return attendance.find((a) => a.userId === userId)
    }

    if (sessionStatus === "loading") {
        return (
            <div className="space-y-6">
                <StatCardSkeleton count={4} />
                <TableSkeleton rows={6} cols={8} />
            </div>
        )
    }

    if (!canView) {
        return (
            <div className="surface-card mt-6">
                <EmptyState
                    title="Akses Ditolak"
                    description="Hanya admin, kepala sekolah, atau pengawas yang dapat mengakses Daftar Hadir Guru."
                    icon={
                        <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" />
                        </svg>
                    }
                />
            </div>
        )
    }

    const hadirCount = teachers.filter((t) => {
        const att = getAttendanceForTeacher(t.id)
        return att?.status === "H"
    }).length
    const izinSakitDlCutiCount = teachers.filter((t) => {
        const st = getAttendanceForTeacher(t.id)?.status
        return st && ["S", "I", "DL", "C"].includes(st)
    }).length
    const alphaCount = teachers.filter((t) => getAttendanceForTeacher(t.id)?.status === "A").length
    const signedDatangCount = teachers.filter((t) => Boolean(getAttendanceForTeacher(t.id)?.ttdDatang)).length

    return (
        <div className="space-y-6">
            <PageHeader
                eyebrow="Presensi Pendidik & Tenaga Kependidikan"
                title="Daftar Hadir Guru"
                description="Catat kehadiran harian guru & staf (Hadir, Sakit, Izin, Dinas Luar, Cuti, Alpha) beserta tanda tangan digital."
                badge={
                    isReadOnly ? (
                        <StatusBadge tone="purple" dot>
                            Mode Supervisi (Baca Saja)
                        </StatusBadge>
                    ) : (
                        <StatusBadge tone="brand" dot>
                            {tanggal}
                        </StatusBadge>
                    )
                }
                actions={
                    !isReadOnly ? (
                        <div className="flex flex-wrap items-center gap-2">
                            <Button variant="secondary" size="sm" onClick={handleMarkAllHadir}>
                                Tandai Semua Hadir
                            </Button>
                            <Button variant="primary" size="sm" loading={saving} onClick={handleSave}>
                                Simpan Absensi
                            </Button>
                        </div>
                    ) : undefined
                }
            />

            {/* Summary StatCards */}
            {loading ? (
                <StatCardSkeleton count={4} />
            ) : (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                    <StatCard
                        label="Total PTK / Guru"
                        value={teachers.length}
                        hint={`${attendance.length} tercatat hari ini`}
                        tone="brand"
                        icon={
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M15 19.128a9.38 9.38 0 002.625.372 9.337 9.337 0 004.121-.952 4.125 4.125 0 00-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 018.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0111.964-3.07M12 6.375a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zm8.25 2.25a2.625 2.625 0 11-5.25 0 2.625 2.625 0 015.25 0z" />
                            </svg>
                        }
                    />
                    <StatCard
                        label="Hadir Tercatat"
                        value={hadirCount}
                        hint={`${signedDatangCount} sudah TTD datang`}
                        tone="success"
                        icon={
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                            </svg>
                        }
                    />
                    <StatCard
                        label="Sakit / Izin / DL / Cuti"
                        value={izinSakitDlCutiCount}
                        hint="Ketidakhadiran dengan keterangan"
                        tone="warning"
                        icon={
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z" />
                            </svg>
                        }
                    />
                    <StatCard
                        label="Alpha"
                        value={alphaCount}
                        hint={alphaCount === 0 ? "Tidak ada alpha hari ini" : "Perlu tindak lanjut"}
                        tone={alphaCount > 0 ? "danger" : "neutral"}
                        icon={
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
                            </svg>
                        }
                    />
                </div>
            )}

            {/* Filter & Export Controls */}
            <div className="surface-card p-4">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="flex flex-wrap items-center gap-3">
                        <div className="flex flex-wrap items-center gap-2 p-1.5 bg-slate-50 border border-[var(--border-subtle)] rounded-xl">
                            <span className="text-xs font-semibold text-[var(--ink-muted)] pl-2">Tanggal:</span>
                            <input
                                type="date"
                                aria-label="Pilih tanggal absensi guru"
                                value={tanggal}
                                onChange={(e) => handleTanggalChange(e.target.value)}
                                className="h-[38px] px-2.5 bg-white border border-[var(--border-strong)] rounded-lg text-sm font-mono tabular-nums text-[var(--ink-primary)] outline-none focus:border-[var(--brand-primary)] cursor-pointer"
                            />
                            <Button
                                variant="primary"
                                size="sm"
                                loading={exportingDaily}
                                onClick={handleExportDaily}
                                title="Download Laporan Harian Excel"
                                className="h-[38px]"
                            >
                                Export Harian
                            </Button>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 p-1.5 bg-slate-50 border border-[var(--border-subtle)] rounded-xl">
                            <span className="text-xs font-semibold text-[var(--ink-muted)] pl-2">Rekap Bulan:</span>
                            <input
                                type="month"
                                aria-label="Pilih bulan rekap absensi guru"
                                value={bulan}
                                onChange={(e) => setBulan(e.target.value)}
                                className="h-[38px] px-2.5 bg-white border border-[var(--border-strong)] rounded-lg text-sm font-mono tabular-nums text-[var(--ink-primary)] outline-none focus:border-[var(--brand-primary)] cursor-pointer"
                            />
                            <Button
                                variant="success"
                                size="sm"
                                loading={exportingMonthly}
                                onClick={handleExportMonthly}
                                title="Download Rekap Bulanan Excel"
                                className="h-[38px]"
                            >
                                Export Bulanan
                            </Button>
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--ink-muted)]">
                        {TEACHER_STATUS_OPTIONS.map((opt) => (
                            <StatusBadge key={opt.value} tone={opt.tone} size="xs">
                                {opt.value}: {opt.label}
                            </StatusBadge>
                        ))}
                    </div>
                </div>
            </div>

            {/* Attendance Table */}
            {loading ? (
                <TableSkeleton rows={7} cols={8} />
            ) : teachers.length === 0 ? (
                <div className="surface-card">
                    <EmptyState
                        title="Belum ada data guru atau staf"
                        description="Tambahkan akun guru di menu Manajemen Akun agar dapat dicatat kehadirannya."
                    />
                </div>
            ) : (
                <div className="surface-card overflow-hidden">
                    <div className="overflow-x-auto">
                        <table className="table-ledger">
                            <thead>
                                <tr>
                                    <th className="w-12 text-center">No</th>
                                    <th className="sticky left-0 z-20 bg-slate-50 min-w-[180px]">Nama Guru / Staf</th>
                                    <th className="text-center w-36">Status</th>
                                    <th className="text-center w-32">Waktu Datang</th>
                                    <th className="text-center w-36">TTD Datang</th>
                                    <th className="text-center w-32">Waktu Pulang</th>
                                    <th className="text-center w-36">TTD Pulang</th>
                                    <th className="min-w-[170px]">Keterangan</th>
                                </tr>
                            </thead>
                            <tbody>
                                {teachers.map((teacher, idx) => {
                                    const att = getAttendanceForTeacher(teacher.id)
                                    const curStatus = att?.status || ""
                                    const roleMeta = getRoleMeta(teacher)

                                    return (
                                        <tr key={teacher.id} className="group">
                                            <td className="text-center text-[var(--ink-muted)] tabular-nums">{idx + 1}</td>
                                            <td className="sticky left-0 z-[5] bg-white group-hover:bg-[#f8fafc] transition-colors">
                                                <div className="font-semibold text-[var(--ink-primary)]">{teacher.name}</div>
                                                <div className="mt-1">
                                                    <StatusBadge tone={roleMeta.tone} size="xs">
                                                        {roleMeta.label}
                                                    </StatusBadge>
                                                </div>
                                            </td>
                                            <td className="text-center">
                                                <select
                                                    aria-label={`Status kehadiran ${teacher.name}`}
                                                    disabled={isReadOnly}
                                                    value={curStatus}
                                                    onChange={(e) => updateAttendance(teacher.id, "status", e.target.value)}
                                                    className={`h-9 px-2.5 rounded-[10px] text-xs font-semibold border outline-none transition-colors cursor-pointer disabled:cursor-default ${getStatusSelectClass(curStatus)}`}
                                                >
                                                    <option value="">-- Belum Diisi --</option>
                                                    {TEACHER_STATUS_OPTIONS.map((opt) => (
                                                        <option key={opt.value} value={opt.value}>
                                                            {opt.value} — {opt.label}
                                                        </option>
                                                    ))}
                                                </select>
                                            </td>
                                            <td className="text-center">
                                                <input
                                                    type="time"
                                                    aria-label={`Waktu datang ${teacher.name}`}
                                                    disabled={isReadOnly}
                                                    value={att?.waktuDatang || ""}
                                                    onChange={(e) => updateAttendance(teacher.id, "waktuDatang", e.target.value)}
                                                    className="h-9 px-2 bg-white border border-[var(--border-strong)] rounded-[10px] text-xs font-mono tabular-nums text-center disabled:bg-slate-100 disabled:text-slate-500"
                                                />
                                            </td>
                                            <td className="text-center">
                                                <button
                                                    type="button"
                                                    disabled={isReadOnly && !att?.ttdDatang}
                                                    onClick={() =>
                                                        setActiveSignature({
                                                            userId: teacher.id,
                                                            userName: teacher.name,
                                                            type: "datang",
                                                            existingValue: att?.ttdDatang || "",
                                                        })
                                                    }
                                                    className={`inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-[10px] text-xs font-semibold border transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-default ${
                                                        att?.ttdDatang
                                                            ? "bg-teal-50 text-teal-800 border-teal-200 hover:bg-teal-100"
                                                            : "bg-slate-50 text-[var(--ink-secondary)] border-[var(--border-strong)] hover:bg-slate-100"
                                                    }`}
                                                >
                                                    {att?.ttdDatang ? (
                                                        <>
                                                            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                                                                <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                                                            </svg>
                                                            <span>{isReadOnly ? "Lihat TTD" : "Sudah TTD"}</span>
                                                        </>
                                                    ) : isReadOnly ? (
                                                        "-"
                                                    ) : (
                                                        <>
                                                            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                                                <path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L6.832 19.82a4.5 4.5 0 01-1.897 1.13l-2.685.8.8-2.685a4.5 4.5 0 011.13-1.897L16.863 4.487zm0 0L19.5 7.125" />
                                                            </svg>
                                                            <span>Tanda Tangan</span>
                                                        </>
                                                    )}
                                                </button>
                                            </td>
                                            <td className="text-center">
                                                <input
                                                    type="time"
                                                    aria-label={`Waktu pulang ${teacher.name}`}
                                                    disabled={isReadOnly}
                                                    value={att?.waktuPulang || ""}
                                                    onChange={(e) => updateAttendance(teacher.id, "waktuPulang", e.target.value)}
                                                    className="h-9 px-2 bg-white border border-[var(--border-strong)] rounded-[10px] text-xs font-mono tabular-nums text-center disabled:bg-slate-100 disabled:text-slate-500"
                                                />
                                            </td>
                                            <td className="text-center">
                                                <button
                                                    type="button"
                                                    disabled={isReadOnly && !att?.ttdPulang}
                                                    onClick={() =>
                                                        setActiveSignature({
                                                            userId: teacher.id,
                                                            userName: teacher.name,
                                                            type: "pulang",
                                                            existingValue: att?.ttdPulang || "",
                                                        })
                                                    }
                                                    className={`inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-[10px] text-xs font-semibold border transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-default ${
                                                        att?.ttdPulang
                                                            ? "bg-teal-50 text-teal-800 border-teal-200 hover:bg-teal-100"
                                                            : "bg-slate-50 text-[var(--ink-secondary)] border-[var(--border-strong)] hover:bg-slate-100"
                                                    }`}
                                                >
                                                    {att?.ttdPulang ? (
                                                        <>
                                                            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                                                                <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                                                            </svg>
                                                            <span>{isReadOnly ? "Lihat TTD" : "Sudah TTD"}</span>
                                                        </>
                                                    ) : isReadOnly ? (
                                                        "-"
                                                    ) : (
                                                        <>
                                                            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                                                <path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L6.832 19.82a4.5 4.5 0 01-1.897 1.13l-2.685.8.8-2.685a4.5 4.5 0 011.13-1.897L16.863 4.487zm0 0L19.5 7.125" />
                                                            </svg>
                                                            <span>Tanda Tangan</span>
                                                        </>
                                                    )}
                                                </button>
                                            </td>
                                            <td>
                                                <input
                                                    type="text"
                                                    aria-label={`Keterangan ${teacher.name}`}
                                                    disabled={isReadOnly}
                                                    value={att?.keterangan || ""}
                                                    onChange={(e) => updateAttendance(teacher.id, "keterangan", e.target.value)}
                                                    placeholder={isReadOnly ? "-" : "Catatan singkat..."}
                                                    className="h-9 px-2.5 bg-white border border-[var(--border-strong)] rounded-[10px] text-xs w-full min-w-[140px] disabled:bg-slate-100 disabled:text-slate-500"
                                                />
                                            </td>
                                        </tr>
                                    )
                                })}
                            </tbody>
                        </table>
                    </div>

                    {!isReadOnly && (
                        <div className="px-5 py-3.5 bg-slate-50/80 border-t border-[var(--border-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <p className="text-xs text-[var(--ink-muted)]">
                                Pastikan klik <strong>Simpan Absensi</strong> setelah mengubah status, jam, atau tanda tangan.
                            </p>
                            <Button variant="primary" loading={saving} onClick={handleSave}>
                                Simpan Absensi ({tanggal})
                            </Button>
                        </div>
                    )}
                </div>
            )}

            {/* Signature Modal */}
            <SignatureModal
                isOpen={activeSignature !== null}
                readOnly={isReadOnly}
                existingValue={activeSignature?.existingValue || ""}
                onClose={() => setActiveSignature(null)}
                onSave={(signature) => {
                    if (!activeSignature) return
                    const field = activeSignature.type === "datang" ? "ttdDatang" : "ttdPulang"
                    updateAttendance(activeSignature.userId, field, signature)
                    setActiveSignature(null)
                }}
                onClearSaved={() => {
                    if (!activeSignature) return
                    const field = activeSignature.type === "datang" ? "ttdDatang" : "ttdPulang"
                    updateAttendance(activeSignature.userId, field, "")
                    setActiveSignature(null)
                    toast.success("Tanda tangan dikosongkan (klik Simpan Absensi untuk menerapkan)")
                }}
                title={`Tanda Tangan ${activeSignature?.type === "datang" ? "Datang" : "Pulang"}`}
                subtitle={activeSignature?.userName || ""}
            />

            <ConfirmDialog
                open={pendingTanggal !== null}
                title="Perubahan Belum Disimpan"
                message={`Anda memiliki perubahan absensi guru untuk tanggal ${tanggal} yang belum disimpan.\n\nTetap pindah ke tanggal ${pendingTanggal || ""} dan buang perubahan?`}
                confirmLabel="Buang & Pindah Tanggal"
                variant="warning"
                onConfirm={() => {
                    if (pendingTanggal) {
                        setIsDirty(false)
                        setTanggal(pendingTanggal)
                    }
                    setPendingTanggal(null)
                }}
                onCancel={() => setPendingTanggal(null)}
            />
        </div>
    )
}

const SIG_LOGICAL_WIDTH = 640
const SIG_LOGICAL_HEIGHT = 260

function SignatureModal({
    isOpen,
    readOnly,
    existingValue,
    onClose,
    onSave,
    onClearSaved,
    title,
    subtitle,
}: {
    isOpen: boolean
    readOnly: boolean
    existingValue: string
    onClose: () => void
    onSave: (signature: string) => void
    onClearSaved: () => void
    title: string
    subtitle: string
}) {
    const canvasRef = useRef<HTMLCanvasElement>(null)
    const isDrawingRef = useRef(false)
    const dprRef = useRef(1)
    const historyRef = useRef<ImageData[]>([])
    const [hasDrawn, setHasDrawn] = useState(false)
    const [canUndo, setCanUndo] = useState(false)

    const applyStrokeStyle = useCallback((ctx: CanvasRenderingContext2D, dpr: number) => {
        ctx.strokeStyle = "#0f172a"
        ctx.lineWidth = 3 * dpr
        ctx.lineCap = "round"
        ctx.lineJoin = "round"
    }, [])

    const initCanvas = useCallback(() => {
        const canvas = canvasRef.current
        if (!canvas) return
        const dpr = Math.min(2, typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1)
        dprRef.current = dpr
        canvas.width = SIG_LOGICAL_WIDTH * dpr
        canvas.height = SIG_LOGICAL_HEIGHT * dpr
        const ctx = canvas.getContext("2d")
        if (!ctx) return
        ctx.fillStyle = "#ffffff"
        ctx.fillRect(0, 0, canvas.width, canvas.height)
        applyStrokeStyle(ctx, dpr)
    }, [applyStrokeStyle])

    const pushHistorySnapshot = useCallback(() => {
        const canvas = canvasRef.current
        if (!canvas) return
        const ctx = canvas.getContext("2d")
        if (!ctx) return
        const snapshot = ctx.getImageData(0, 0, canvas.width, canvas.height)
        historyRef.current = [...historyRef.current.slice(-24), snapshot]
        setCanUndo(true)
    }, [])

    useEffect(() => {
        if (!isOpen) return
        setHasDrawn(false)
        historyRef.current = []
        setCanUndo(false)
        initCanvas()

        if (existingValue && canvasRef.current) {
            const img = new Image()
            img.onload = () => {
                const canvas = canvasRef.current
                if (!canvas) return
                const ctx = canvas.getContext("2d")
                if (!ctx) return
                ctx.fillStyle = "#ffffff"
                ctx.fillRect(0, 0, canvas.width, canvas.height)
                ctx.imageSmoothingEnabled = true
                ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
                applyStrokeStyle(ctx, dprRef.current)
            }
            img.src = existingValue
        }
    }, [isOpen, existingValue, initCanvas, applyStrokeStyle])

    const getCanvasCoords = (e: React.PointerEvent<HTMLCanvasElement>, canvas: HTMLCanvasElement) => {
        const rect = canvas.getBoundingClientRect()
        const scaleX = rect.width > 0 ? canvas.width / rect.width : 1
        const scaleY = rect.height > 0 ? canvas.height / rect.height : 1
        return {
            x: (e.clientX - rect.left) * scaleX,
            y: (e.clientY - rect.top) * scaleY,
        }
    }

    const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
        if (readOnly) return
        const canvas = canvasRef.current
        if (!canvas) return
        pushHistorySnapshot()
        canvas.setPointerCapture(e.pointerId)
        isDrawingRef.current = true
        setHasDrawn(true)
        const ctx = canvas.getContext("2d")
        if (!ctx) return
        applyStrokeStyle(ctx, dprRef.current)
        const { x, y } = getCanvasCoords(e, canvas)
        ctx.beginPath()
        ctx.moveTo(x, y)
        ctx.lineTo(x + 0.1, y + 0.1)
        ctx.stroke()
    }

    const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
        if (readOnly || !isDrawingRef.current) return
        const canvas = canvasRef.current
        if (!canvas) return
        const ctx = canvas.getContext("2d")
        if (!ctx) return
        const { x, y } = getCanvasCoords(e, canvas)
        ctx.lineTo(x, y)
        ctx.stroke()
    }

    const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
        if (!isDrawingRef.current) return
        isDrawingRef.current = false
        const canvas = canvasRef.current
        if (canvas && canvas.hasPointerCapture(e.pointerId)) {
            canvas.releasePointerCapture(e.pointerId)
        }
    }

    const handleUndo = () => {
        if (historyRef.current.length === 0) return
        const canvas = canvasRef.current
        if (!canvas) return
        const ctx = canvas.getContext("2d")
        if (!ctx) return
        const previous = historyRef.current.pop()
        if (previous) {
            ctx.putImageData(previous, 0, 0)
            applyStrokeStyle(ctx, dprRef.current)
        }
        const remaining = historyRef.current.length
        setCanUndo(remaining > 0)
        if (remaining === 0) {
            setHasDrawn(false)
        }
    }

    const clearCanvas = () => {
        if (hasDrawn || existingValue) {
            pushHistorySnapshot()
        }
        const canvas = canvasRef.current
        if (!canvas) return
        const ctx = canvas.getContext("2d")
        if (!ctx) return
        ctx.fillStyle = "#ffffff"
        ctx.fillRect(0, 0, canvas.width, canvas.height)
        applyStrokeStyle(ctx, dprRef.current)
        setHasDrawn(false)
    }

    const saveSignature = () => {
        if (!hasDrawn && !existingValue) {
            toast.error("Silakan gambar tanda tangan terlebih dahulu")
            return
        }
        const canvas = canvasRef.current
        if (!canvas) return
        const dataUrl = canvas.toDataURL("image/png")
        onSave(dataUrl)
    }

    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title={title}
            description={subtitle ? `PTK: ${subtitle}` : undefined}
            maxWidth="md"
        >
            <div className="space-y-4">
                <div className="relative rounded-xl border-2 border-dashed border-[var(--border-strong)] bg-white overflow-hidden">
                    <canvas
                        ref={canvasRef}
                        width={SIG_LOGICAL_WIDTH}
                        height={SIG_LOGICAL_HEIGHT}
                        className={`aspect-[640/260] w-full block touch-none select-none ${
                            readOnly ? "cursor-default" : "cursor-crosshair"
                        }`}
                        onPointerDown={handlePointerDown}
                        onPointerMove={handlePointerMove}
                        onPointerUp={handlePointerUp}
                        onPointerCancel={handlePointerUp}
                    />
                    <div
                        className="pointer-events-none absolute inset-x-6 bottom-8 border-b border-slate-200"
                        aria-hidden="true"
                    />
                </div>
                <p className="text-xs text-[var(--ink-muted)] text-center">
                    {readOnly
                        ? "Pratinjau tanda tangan tersimpan (mode supervisi)"
                        : "Gunakan mouse, trackpad, jari, atau stylus untuk menggambar tanda tangan di area di atas."}
                </p>

                {readOnly ? (
                    <div className="flex justify-end pt-2 border-t border-[var(--border-subtle)]">
                        <Button variant="outline" onClick={onClose}>
                            Tutup
                        </Button>
                    </div>
                ) : (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[var(--border-subtle)]">
                        <div className="flex flex-wrap items-center gap-2">
                            <Button variant="outline" size="sm" onClick={handleUndo} disabled={!canUndo}>
                                Urungkan
                            </Button>
                            <Button variant="outline" size="sm" onClick={clearCanvas}>
                                Hapus
                            </Button>
                            {existingValue && (
                                <Button variant="ghost" size="sm" onClick={onClearSaved} className="text-rose-600 hover:text-rose-700 hover:bg-rose-50">
                                    Hapus TTD
                                </Button>
                            )}
                        </div>
                        <div className="flex items-center gap-2">
                            <Button variant="outline" size="sm" onClick={onClose}>
                                Batal
                            </Button>
                            <Button variant="primary" size="sm" onClick={saveSignature}>
                                Simpan TTD
                            </Button>
                        </div>
                    </div>
                )}
            </div>
        </Modal>
    )
}
