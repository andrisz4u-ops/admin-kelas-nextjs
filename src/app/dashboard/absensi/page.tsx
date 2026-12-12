"use client"

import { useState, useEffect, useCallback, useMemo } from "react"
import { useSession } from "next-auth/react"
import toast from "react-hot-toast"
import { getWIBDateString } from "@/lib/dateUtils"
import { useUnsavedChanges } from "@/lib/useUnsavedChanges"
import {
    saveOfflineDraft,
    loadOfflineDraft,
    clearOfflineDraft,
    type OfflineDraftEnvelope,
} from "@/lib/offlineDraft"
import {
    PageHeader,
    StatCard,
    SectionCard,
    StatusBadge,
    Button,
    SelectKelas,
    ConfirmDialog,
    EmptyState,
    TableSkeleton,
    StatCardSkeleton,
} from "@/components/ui"

interface Siswa {
    id: string
    nis: string
    nama: string
}

interface AbsensiData {
    [studentId: string]: string
}

const STATUS_OPTIONS = [
    {
        value: "H",
        short: "H",
        label: "Hadir",
        activeClass: "bg-teal-700 text-white border-teal-700 shadow-xs",
        dotClass: "bg-teal-700",
    },
    {
        value: "S",
        short: "S",
        label: "Sakit",
        activeClass: "bg-amber-700 text-white border-amber-700 shadow-xs",
        dotClass: "bg-amber-700",
    },
    {
        value: "I",
        short: "I",
        label: "Izin",
        activeClass: "bg-sky-700 text-white border-sky-700 shadow-xs",
        dotClass: "bg-sky-700",
    },
    {
        value: "A",
        short: "A",
        label: "Alpha",
        activeClass: "bg-rose-700 text-white border-rose-700 shadow-xs",
        dotClass: "bg-rose-700",
    },
] as const

function getLocalDayOfWeek(dateStr: string): number | null {
    const parts = dateStr.split("-").map(Number)
    if (parts.length !== 3 || parts.some(Number.isNaN)) return null
    return new Date(parts[0], parts[1] - 1, parts[2]).getDay()
}

function deriveAcademicYearFromDate(dateStr: string): string | null {
    const parts = dateStr.split("-").map(Number)
    if (parts.length !== 3 || parts.some(Number.isNaN)) return null
    const [year, month] = parts
    if (month < 1 || month > 12) return null
    return month >= 7 ? `${year}/${year + 1}` : `${year - 1}/${year}`
}

function formatLocalDayName(dateStr: string): string {
    const parts = dateStr.split("-").map(Number)
    if (parts.length !== 3 || parts.some(Number.isNaN)) return ""
    const dt = new Date(parts[0], parts[1] - 1, parts[2])
    return dt.toLocaleDateString("id-ID", { weekday: "long" })
}

function formatLocalFullDate(dateStr: string): string {
    const parts = dateStr.split("-").map(Number)
    if (parts.length !== 3 || parts.some(Number.isNaN)) return dateStr
    const dt = new Date(parts[0], parts[1] - 1, parts[2])
    return dt.toLocaleDateString("id-ID", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
    })
}

export default function AbsensiPage() {
    const { data: session } = useSession()
    const isAdmin = session?.user?.role === "admin"
    const isGuruMapel = session?.user?.role === "guru_mapel"
    const isPengawas = session?.user?.role === "pengawas"
    const isKepsek = session?.user?.role === "kepsek"
    const canSelectKelas = isAdmin || isGuruMapel || isPengawas || isKepsek
    const isReadOnly = isPengawas || isKepsek || isGuruMapel
    const userKelas = session?.user?.kelas

    const [siswa, setSiswa] = useState<Siswa[]>([])
    const [absensi, setAbsensi] = useState<AbsensiData>({})
    const [savedAbsensi, setSavedAbsensi] = useState<AbsensiData>({})
    const [loading, setLoading] = useState(true)
    const [saving, setSaving] = useState(false)
    const [deleting, setDeleting] = useState(false)
    const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false)
    const [pendingNavigation, setPendingNavigation] = useState<
        { type: "kelas"; value: number } | { type: "tanggal"; value: string } | null
    >(null)
    const [kelas, setKelas] = useState(userKelas || 1)
    const [tanggal, setTanggal] = useState(getWIBDateString())
    const [isOffline, setIsOffline] = useState(false)
    const [pendingOfflineDraft, setPendingOfflineDraft] = useState<OfflineDraftEnvelope<AbsensiData> | null>(null)

    const draftKey = `absensi:${kelas}:${tanggal}`

    useEffect(() => {
        if (typeof window === "undefined") return
        setIsOffline(!navigator.onLine)
        const handleOnline = () => setIsOffline(false)
        const handleOffline = () => setIsOffline(true)
        window.addEventListener("online", handleOnline)
        window.addEventListener("offline", handleOffline)
        return () => {
            window.removeEventListener("online", handleOnline)
            window.removeEventListener("offline", handleOffline)
        }
    }, [])

    // Lock kelas untuk wali kelas biasa; izinkan ?kelas= hanya untuk role multi-kelas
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
                const dateTahunAjaran = deriveAcademicYearFromDate(tanggal)
                const siswaUrl = dateTahunAjaran
                    ? `/api/siswa?kelas=${kelas}&tahunAjaran=${encodeURIComponent(dateTahunAjaran)}`
                    : `/api/siswa?kelas=${kelas}`
                const [siswaRes, absensiRes] = await Promise.all([
                    fetch(siswaUrl, { signal }),
                    fetch(`/api/absensi?kelas=${kelas}&tanggal=${tanggal}`, { signal }),
                ])
                if (signal?.aborted) return
                if (!siswaRes.ok || !absensiRes.ok) {
                    setSiswa([])
                    setAbsensi({})
                    setSavedAbsensi({})
                    toast.error("Gagal memuat data absensi")
                    return
                }
                const siswaData = await siswaRes.json()
                const absensiData = await absensiRes.json()
                if (signal?.aborted) return

                const list: Siswa[] = Array.isArray(siswaData) ? siswaData : []
                const validIds = new Set(list.map((s) => s.id))
                const mapped: AbsensiData = Array.isArray(absensiData)
                    ? absensiData.reduce(
                          (acc: AbsensiData, a: { siswaId: string; status: string }) => {
                              if (validIds.has(a.siswaId)) {
                                  acc[a.siswaId] = a.status
                              }
                              return acc
                          },
                          {}
                      )
                    : {}

                setSiswa(list)
                setAbsensi(mapped)
                setSavedAbsensi(mapped)

                // Check for a newer local offline draft that differs from loaded server state
                const localDraft = loadOfflineDraft<AbsensiData>(`absensi:${kelas}:${tanggal}`)
                if (localDraft?.payload && typeof localDraft.payload === "object") {
                    const filteredDraft: AbsensiData = {}
                    let differs = false
                    for (const s of list) {
                        const val = localDraft.payload[s.id]
                        if (typeof val === "string" && val) {
                            filteredDraft[s.id] = val
                        }
                        if ((filteredDraft[s.id] || "") !== (mapped[s.id] || "")) {
                            differs = true
                        }
                    }
                    setPendingOfflineDraft(
                        differs ? { savedAt: localDraft.savedAt, payload: filteredDraft } : null
                    )
                } else {
                    setPendingOfflineDraft(null)
                }
            } catch (err) {
                if (err instanceof DOMException && err.name === "AbortError") return
                toast.error("Gagal memuat data")
            } finally {
                if (!signal?.aborted) setLoading(false)
            }
        },
        [kelas, tanggal]
    )

    useEffect(() => {
        const controller = new AbortController()
        fetchData(controller.signal)
        return () => controller.abort()
    }, [fetchData])

    const handleStatusChange = (studentId: string, status: string) => {
        if (isReadOnly) return
        if (pendingOfflineDraft) setPendingOfflineDraft(null)
        setAbsensi((prev) => ({ ...prev, [studentId]: status }))
    }

    const handleMarkAllHadir = () => {
        if (isReadOnly || siswa.length === 0) return
        if (pendingOfflineDraft) setPendingOfflineDraft(null)
        const next: AbsensiData = {}
        siswa.forEach((s) => {
            next[s.id] = "H"
        })
        setAbsensi(next)
        toast.success("Semua siswa ditandai Hadir (belum disimpan)")
    }

    const hasUnsavedChanges = useMemo(() => {
        if (isReadOnly) return false
        for (const s of siswa) {
            if ((absensi[s.id] || "") !== (savedAbsensi[s.id] || "")) {
                return true
            }
        }
        return false
    }, [absensi, savedAbsensi, siswa, isReadOnly])

    useUnsavedChanges(hasUnsavedChanges)

    // Auto-save unsaved attendance changes to localStorage for intermittent/offline networks
    useEffect(() => {
        if (isReadOnly || loading || !hasUnsavedChanges) return
        saveOfflineDraft(draftKey, absensi)
    }, [isReadOnly, loading, hasUnsavedChanges, draftKey, absensi])

    const handleRestoreOfflineDraft = () => {
        if (!pendingOfflineDraft) return
        setAbsensi(pendingOfflineDraft.payload)
        setPendingOfflineDraft(null)
        toast.success("Draf lokal offline dipulihkan (belum disimpan ke server)")
    }

    const handleDismissOfflineDraft = () => {
        clearOfflineDraft(draftKey)
        setPendingOfflineDraft(null)
    }

    const hasSavedAttendance = Object.keys(savedAbsensi).length > 0

    const requestKelasChange = (nextKelas: number) => {
        if (nextKelas === kelas) return
        if (hasUnsavedChanges) {
            setPendingNavigation({ type: "kelas", value: nextKelas })
            return
        }
        setKelas(nextKelas)
    }

    const requestTanggalChange = (nextTanggal: string) => {
        if (!nextTanggal || nextTanggal === tanggal) return
        if (hasUnsavedChanges) {
            setPendingNavigation({ type: "tanggal", value: nextTanggal })
            return
        }
        setTanggal(nextTanggal)
    }

    const confirmPendingNavigation = () => {
        if (!pendingNavigation) return
        clearOfflineDraft(draftKey)
        setPendingOfflineDraft(null)
        if (pendingNavigation.type === "kelas") {
            setKelas(pendingNavigation.value)
        } else {
            setTanggal(pendingNavigation.value)
        }
        setPendingNavigation(null)
    }

    const handleDeleteDate = async () => {
        if (isReadOnly || deleting) return
        setDeleting(true)
        try {
            const res = await fetch(`/api/absensi?kelas=${kelas}&tanggal=${tanggal}`, {
                method: "DELETE",
            })
            if (res.ok) {
                setAbsensi({})
                setSavedAbsensi({})
                clearOfflineDraft(draftKey)
                setPendingOfflineDraft(null)
                setConfirmDeleteOpen(false)
                toast.success("Presensi tanggal ini berhasil dihapus")
            } else {
                const err = await res.json().catch(() => null)
                toast.error(err?.error || "Gagal menghapus presensi")
            }
        } catch {
            toast.error("Terjadi kesalahan saat menghapus presensi")
        } finally {
            setDeleting(false)
        }
    }

    const summary = useMemo(() => {
        let hadir = 0
        let sakit = 0
        let izin = 0
        let alpha = 0
        let belum = 0
        for (const s of siswa) {
            const st = absensi[s.id]
            if (st === "H") hadir++
            else if (st === "S") sakit++
            else if (st === "I") izin++
            else if (st === "A") alpha++
            else belum++
        }
        return { hadir, sakit, izin, alpha, belum, total: siswa.length }
    }, [siswa, absensi])

    const handleSave = async () => {
        if (isReadOnly || saving) return
        const validIds = new Set(siswa.map((s) => s.id))
        const entries = Object.entries(absensi)
            .filter(([siswaId, status]) => validIds.has(siswaId) && Boolean(status))
            .map(([siswaId, status]) => ({
                siswaId,
                status,
                tanggal,
            }))
        if (entries.length === 0) {
            toast.error("Pilih status kehadiran minimal 1 siswa terlebih dahulu")
            return
        }
        setSaving(true)
        try {
            const res = await fetch("/api/absensi", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ entries, kelas }),
            })
            if (res.ok) {
                const nextSaved: AbsensiData = {}
                entries.forEach((e) => {
                    nextSaved[e.siswaId] = e.status
                })
                setSavedAbsensi(nextSaved)
                clearOfflineDraft(draftKey)
                setPendingOfflineDraft(null)
                toast.success("Absensi berhasil disimpan!")
            } else {
                const err = await res.json().catch(() => null)
                toast.error(err?.error || "Gagal menyimpan")
            }
        } catch {
            toast.error("Terjadi kesalahan")
        } finally {
            setSaving(false)
        }
    }

    const dayName = formatLocalDayName(tanggal)
    const dayOfWeek = getLocalDayOfWeek(tanggal)
    const isWeekend = dayOfWeek === 0 || dayOfWeek === 6

    return (
        <div className="space-y-6">
            <PageHeader
                eyebrow="Presensi Harian"
                title={`Daftar Hadir Kelas ${kelas}`}
                description={
                    isReadOnly
                        ? "Pemantauan status kehadiran harian siswa"
                        : "Catat dan perbarui presensi harian siswa per tanggal efektif"
                }
                badge={
                    <div className="flex flex-wrap items-center gap-1.5">
                        {isOffline && (
                            <span
                                role="status"
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-100 text-amber-900 border border-amber-300"
                            >
                                <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" aria-hidden="true" />
                                Mode Offline — perubahan tersimpan di perangkat
                            </span>
                        )}
                        {isReadOnly ? (
                            <StatusBadge tone="purple" dot>
                                {isGuruMapel ? "Guru Mapel (Lihat Saja)" : "Mode Supervisi"}
                            </StatusBadge>
                        ) : hasUnsavedChanges ? (
                            <StatusBadge tone="warning" dot>
                                Belum Disimpan
                            </StatusBadge>
                        ) : null}
                    </div>
                }
                actions={
                    <div className="flex flex-wrap items-center gap-2.5">
                        <SelectKelas
                            value={kelas}
                            onChange={requestKelasChange}
                            disabled={!canSelectKelas}
                            label=""
                        />

                        {dayName && (
                            <StatusBadge tone="brand" size="md">
                                {dayName}
                            </StatusBadge>
                        )}

                        <input
                            type="date"
                            aria-label="Pilih tanggal absensi"
                            value={tanggal}
                            onChange={(e) => requestTanggalChange(e.target.value)}
                            className="input-field !w-auto h-[38px] font-mono tabular-nums"
                        />

                        {!isReadOnly && (
                            <Button
                                variant="primary"
                                onClick={handleSave}
                                loading={saving}
                                disabled={loading || siswa.length === 0}
                                icon={
                                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                                    </svg>
                                }
                            >
                                {saving ? "Menyimpan..." : "Simpan Absensi"}
                            </Button>
                        )}
                    </div>
                }
            />

            {/* Offline Draft Recovery Banner */}
            {!isReadOnly && pendingOfflineDraft && (
                <div
                    role="status"
                    className="rounded-xl border border-amber-300 bg-amber-50/90 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm text-amber-950"
                >
                    <div className="flex items-center gap-2.5 min-w-0">
                        <svg className="w-4 h-4 text-amber-700 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                        </svg>
                        <span>
                            <strong>Draf lokal offline ditemukan</strong>{" "}
                            <span className="text-amber-800">
                                (disimpan{" "}
                                {new Date(pendingOfflineDraft.savedAt).toLocaleString("id-ID", {
                                    day: "2-digit",
                                    month: "short",
                                    hour: "2-digit",
                                    minute: "2-digit",
                                })}
                                )
                            </span>
                        </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                        <Button variant="primary" size="sm" onClick={handleRestoreOfflineDraft}>
                            Pulihkan Draf
                        </Button>
                        <Button variant="outline" size="sm" onClick={handleDismissOfflineDraft}>
                            Abaikan
                        </Button>
                    </div>
                </div>
            )}

            {/* Weekend Notice */}
            {isWeekend && (
                <div
                    role="status"
                    className="rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 flex items-center gap-3 text-xs sm:text-sm text-amber-900"
                >
                    <svg className="w-4 h-4 text-amber-700 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
                    </svg>
                    <span>
                        Tanggal yang dipilih jatuh pada akhir pekan (<strong>{dayName}</strong>). Pastikan pencatatan memang diperlukan untuk kegiatan sekolah di luar hari efektif.
                    </span>
                </div>
            )}

            {/* KPI Summary Cards */}
            {loading ? (
                <StatCardSkeleton count={4} />
            ) : (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                    <StatCard
                        label="Hadir (H)"
                        value={summary.hadir}
                        hint={`Dari ${summary.total} siswa terdaftar`}
                        tone="success"
                        icon={
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                            </svg>
                        }
                    />
                    <StatCard
                        label="Sakit (S)"
                        value={summary.sakit}
                        hint="Izin sakit hari ini"
                        tone="warning"
                        icon={
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z" />
                            </svg>
                        }
                    />
                    <StatCard
                        label="Izin (I)"
                        value={summary.izin}
                        hint="Keterangan izin resmi"
                        tone="info"
                        icon={
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                            </svg>
                        }
                    />
                    <StatCard
                        label="Alpha (A)"
                        value={summary.alpha}
                        hint={summary.belum > 0 ? `${summary.belum} siswa belum diisi` : "Semua siswa sudah dicatat"}
                        tone="danger"
                        icon={
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
                            </svg>
                        }
                    />
                </div>
            )}

            {/* Attendance Ledger Table */}
            <SectionCard
                title={`Presensi — ${formatLocalFullDate(tanggal)}`}
                description={
                    <div className="flex flex-wrap items-center gap-2 mt-1">
                        {STATUS_OPTIONS.map((s) => (
                            <span
                                key={s.value}
                                className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-white border border-[var(--border-subtle)] text-[11px] font-medium text-[var(--ink-secondary)]"
                            >
                                <span className={`w-2 h-2 rounded-full ${s.dotClass}`} aria-hidden="true" />
                                {s.short} = {s.label}
                            </span>
                        ))}
                    </div>
                }
                actions={
                    !isReadOnly && siswa.length > 0 ? (
                        <div className="flex flex-wrap items-center gap-2">
                            {hasSavedAttendance && (
                                <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => setConfirmDeleteOpen(true)}
                                    className="!text-rose-700 !border-rose-200 hover:!bg-rose-50"
                                    icon={
                                        <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                        </svg>
                                    }
                                >
                                    Hapus Presensi Tanggal Ini
                                </Button>
                            )}
                            <Button
                                variant="secondary"
                                size="sm"
                                onClick={handleMarkAllHadir}
                                icon={
                                    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                                        <polyline points="20 6 9 17 4 12" />
                                    </svg>
                                }
                            >
                                Tandai Semua Hadir
                            </Button>
                        </div>
                    ) : undefined
                }
                noPadding
            >
                {loading ? (
                    <div className="p-4">
                        <TableSkeleton rows={8} cols={4} />
                    </div>
                ) : siswa.length === 0 ? (
                    <EmptyState
                        title={`Belum ada siswa di Kelas ${kelas}`}
                        description="Tambahkan data siswa terlebih dahulu melalui menu Data Siswa untuk mulai mencatat kehadiran."
                    />
                ) : (
                    <div className="overflow-x-auto max-h-[68vh]">
                        <table className="table-ledger">
                            <thead>
                                <tr>
                                    <th className="w-14 text-center">No</th>
                                    <th className="w-32">NIS</th>
                                    <th>Nama Siswa</th>
                                    <th className="text-center w-56">Status Kehadiran</th>
                                </tr>
                            </thead>
                            <tbody>
                                {siswa.map((s, i) => {
                                    const currentStatus = absensi[s.id]
                                    return (
                                        <tr key={s.id}>
                                            <td className="text-center font-mono tabular-nums text-[var(--ink-muted)]">
                                                {i + 1}
                                            </td>
                                            <td className="font-mono tabular-nums text-xs font-medium text-[var(--ink-secondary)]">
                                                {s.nis}
                                            </td>
                                            <td className="font-semibold text-[var(--ink-primary)]">
                                                {s.nama}
                                            </td>
                                            <td>
                                                <div className="flex items-center justify-center gap-1.5" role="group" aria-label={`Status kehadiran ${s.nama}`}>
                                                    {STATUS_OPTIONS.map((opt) => {
                                                        const isActive = currentStatus === opt.value
                                                        return (
                                                            <button
                                                                key={opt.value}
                                                                type="button"
                                                                onClick={() => handleStatusChange(s.id, opt.value)}
                                                                disabled={isReadOnly}
                                                                aria-pressed={isActive}
                                                                title={opt.label}
                                                                className={`min-w-[44px] min-h-[44px] sm:min-w-[40px] sm:min-h-[34px] rounded-[8px] border text-xs font-bold transition-all duration-150 flex items-center justify-center ${
                                                                    isReadOnly ? "cursor-default" : "cursor-pointer active:scale-95"
                                                                } ${
                                                                    isActive
                                                                        ? opt.activeClass
                                                                        : "bg-slate-50 text-[var(--ink-muted)] border-[var(--border-subtle)] hover:bg-slate-100 hover:text-[var(--ink-primary)]"
                                                                }`}
                                                            >
                                                                {opt.short}
                                                            </button>
                                                        )
                                                    })}
                                                </div>
                                            </td>
                                        </tr>
                                    )
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </SectionCard>

            {/* Sticky Bottom Save Bar */}
            {!isReadOnly && hasUnsavedChanges && (
                <div className="sticky bottom-[76px] lg:bottom-4 z-30 rounded-2xl border border-amber-300 bg-white/95 backdrop-blur-md shadow-[var(--shadow-modal)] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 text-sm">
                        <span className="w-2.5 h-2.5 rounded-full bg-amber-500 animate-pulse shrink-0" aria-hidden="true" />
                        <span className="font-semibold text-[var(--ink-primary)]">
                            Ada perubahan presensi yang belum disimpan
                        </span>
                    </div>
                    <div className="flex items-center gap-2">
                        <Button
                            variant="outline"
                            size="sm"
                            disabled={saving}
                            onClick={() => {
                                setAbsensi(savedAbsensi)
                                clearOfflineDraft(draftKey)
                                setPendingOfflineDraft(null)
                            }}
                        >
                            Batalkan
                        </Button>
                        <Button
                            variant="primary"
                            size="sm"
                            loading={saving}
                            onClick={handleSave}
                            icon={
                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                                </svg>
                            }
                        >
                            {saving ? "Menyimpan..." : "Simpan Absensi"}
                        </Button>
                    </div>
                </div>
            )}

            {/* Confirm Unsaved Navigation */}
            <ConfirmDialog
                open={pendingNavigation !== null}
                title="Perubahan Belum Disimpan"
                message="Anda memiliki perubahan status kehadiran yang belum disimpan. Jika berpindah sekarang, perubahan tersebut akan hilang."
                confirmLabel="Buang Perubahan"
                cancelLabel="Kembali"
                variant="warning"
                onConfirm={confirmPendingNavigation}
                onCancel={() => setPendingNavigation(null)}
            />

            {/* Confirm Delete Date Attendance */}
            <ConfirmDialog
                open={confirmDeleteOpen}
                title="Hapus Presensi Tanggal Ini?"
                message={`Seluruh catatan kehadiran Kelas ${kelas} pada ${formatLocalFullDate(tanggal)} akan dihapus permanen.`}
                confirmLabel="Hapus Presensi"
                cancelLabel="Batal"
                variant="danger"
                loading={deleting}
                onConfirm={handleDeleteDate}
                onCancel={() => setConfirmDeleteOpen(false)}
            />
        </div>
    )
}
