"use client"

import { useState, useEffect, useCallback, useMemo } from "react"
import { useSession } from "next-auth/react"
import toast from "react-hot-toast"
import { getMapelByKelas } from "@/lib/mapelConfig"
import { getDefaultAcademicYear, getAcademicYearOptions } from "@/lib/academicYear"
import { getWIBDateParts } from "@/lib/dateUtils"
import {
    Jurnal,
    SchoolSettings,
    WaliKelasInfo,
    JadwalPelajaranItem,
    MONTH_NAMES,
    toRoman,
    getKelasWord,
    getItemYMD,
    getTodayYMD,
    formatDateShort,
    formatDateFull,
    parseJamKeOrder,
} from "@/components/jurnal/types"
import { AutoFillScheduleModal } from "@/components/jurnal/AutoFillScheduleModal"
import { JurnalModal } from "@/components/jurnal/JurnalModal"
import { PrintPreviewModal } from "@/components/jurnal/PrintPreviewModal"
import {
    PageHeader,
    SectionCard,
    StatusBadge,
    Button,
    ConfirmDialog,
    EmptyState,
    TableSkeleton,
} from "@/components/ui"

export default function JurnalPage() {
    const { data: session } = useSession()
    const isAdmin = session?.user?.role === "admin"
    const isGuruMapel = session?.user?.role === "guru_mapel"
    const isPengawas = session?.user?.role === "pengawas"
    const isKepsek = session?.user?.role === "kepsek"
    const canSelectKelas = isAdmin || isGuruMapel || isPengawas || isKepsek
    const isSupervisor = isPengawas || isKepsek
    const userKelas = session?.user?.kelas

    const [jurnal, setJurnal] = useState<Jurnal[]>([])
    const [schedule, setSchedule] = useState<JadwalPelajaranItem[]>([])
    const [totalSiswa, setTotalSiswa] = useState<number>(0)
    const [loading, setLoading] = useState(true)
    const [syncing, setSyncing] = useState(false)
    const [togglingParafId, setTogglingParafId] = useState<string | null>(null)
    const [deleting, setDeleting] = useState(false)

    // Guru Mapel setup & assigned subjects
    const userMapels = useMemo(() => {
        return session?.user?.mapelDiampu
            ? session.user.mapelDiampu
                  .split(",")
                  .map((m: string) => m.trim())
                  .filter(Boolean)
            : []
    }, [session?.user?.mapelDiampu])
    const defaultGuruMapel = userMapels[0] || "PAI"

    // Selector: 1-6 untuk Wali Kelas, atau kode Mapel (misal "PAI" / "AKPK") untuk Guru Mapel
    const [selectedViewKey, setSelectedViewKey] = useState<string>(
        isGuruMapel ? defaultGuruMapel : userKelas ? String(userKelas) : "1"
    )

    const isModePAI = isGuruMapel || !["1", "2", "3", "4", "5", "6"].includes(selectedViewKey)
    const activeMapel = isModePAI
        ? isGuruMapel
            ? userMapels.includes(selectedViewKey)
                ? selectedViewKey
                : defaultGuruMapel
            : selectedViewKey
        : null
    const currentKelas = isModePAI ? 5 : Number(selectedViewKey)

    const [showModal, setShowModal] = useState(false)
    const [showPrintModal, setShowPrintModal] = useState(false)
    const [showAutoFillModal, setShowAutoFillModal] = useState(false)
    const [editingJurnal, setEditingJurnal] = useState<Jurnal | null>(null)

    // Mode Tampilan: Default HARIAN (WIB-safe)
    const [viewMode, setViewMode] = useState<"HARIAN" | "BULANAN">("HARIAN")
    const [selectedDate, setSelectedDate] = useState<string>(() => getTodayYMD())
    const [filterMonth, setFilterMonth] = useState<string>(() =>
        getWIBDateParts().month.toString()
    )
    const [filterTahunAjaran, setFilterTahunAjaran] = useState<string>(() =>
        getDefaultAcademicYear()
    )
    const [filterSemester, setFilterSemester] = useState<string>("ALL")
    const [searchQuery, setSearchQuery] = useState("")

    const yearOptions = useMemo(
        () => getAcademicYearOptions(filterTahunAjaran === "ALL" ? undefined : filterTahunAjaran),
        [filterTahunAjaran]
    )

    // School & Wali info
    const [schoolSettings, setSchoolSettings] = useState<SchoolSettings | null>(null)
    const [waliKelasList, setWaliKelasList] = useState<WaliKelasInfo[]>([])
    const [myNip, setMyNip] = useState<string | null>(null)

    // Subjects for current class
    const mapelList =
        isModePAI && activeMapel ? [activeMapel] : getMapelByKelas(currentKelas)

    // Cek query param ?kelas= dan lock kelas untuk wali kelas biasa
    useEffect(() => {
        if (!canSelectKelas && userKelas) {
            setSelectedViewKey(String(userKelas))
            return
        }
        if (typeof window !== "undefined") {
            const params = new URLSearchParams(window.location.search)
            const qKelas = params.get("kelas")
            if (qKelas) {
                if ([1, 2, 3, 4, 5, 6].includes(Number(qKelas))) {
                    if (!isGuruMapel) {
                        setSelectedViewKey(String(qKelas))
                        return
                    }
                } else if (
                    qKelas === "PAI" ||
                    qKelas === "AKPK" ||
                    userMapels.includes(qKelas)
                ) {
                    setSelectedViewKey(String(qKelas))
                    return
                }
            }
        }
        if (isGuruMapel) {
            setSelectedViewKey((prev) =>
                userMapels.includes(prev) ? prev : defaultGuruMapel
            )
        }
    }, [canSelectKelas, userKelas, isGuruMapel, defaultGuruMapel, userMapels])

    // Load school settings, wali kelas, account NIP
    useEffect(() => {
        fetch("/api/settings/school")
            .then((res) => (res.ok ? res.json() : null))
            .then((data) => {
                if (data) {
                    setSchoolSettings(data)
                    if (data.tahunAjaran) setFilterTahunAjaran(data.tahunAjaran)
                }
            })
            .catch(() => {})

        fetch("/api/settings/wali-kelas")
            .then((res) => (res.ok ? res.json() : []))
            .then((data) => setWaliKelasList(Array.isArray(data) ? data : []))
            .catch(() => {})

        fetch("/api/settings/my-account")
            .then((res) => (res.ok ? res.json() : null))
            .then((data) => {
                if (data?.nip) setMyNip(data.nip)
            })
            .catch(() => {})
    }, [])

    // Load total siswa
    useEffect(() => {
        if (isModePAI) return
        const controller = new AbortController()
        fetch(`/api/siswa?kelas=${currentKelas}`, { signal: controller.signal })
            .then((res) => (res.ok ? res.json() : []))
            .then((data) => {
                if (!controller.signal.aborted && Array.isArray(data)) {
                    setTotalSiswa(data.length)
                }
            })
            .catch(() => {})
        return () => controller.abort()
    }, [currentKelas, isModePAI])

    // Fetch Jurnal
    const fetchJurnal = useCallback(
        async (signal?: AbortSignal) => {
            try {
                setLoading(true)
                const params = new URLSearchParams()
                if (isModePAI && activeMapel) {
                    params.set("kelas", "ALL")
                    params.set("mapel", activeMapel)
                } else {
                    params.set("kelas", String(currentKelas))
                }
                if (filterTahunAjaran) params.set("tahunAjaran", filterTahunAjaran)
                if (filterSemester && filterSemester !== "ALL") params.set("semester", filterSemester)
                const url = `/api/jurnal?${params.toString()}`
                const res = await fetch(url, { signal })
                if (signal?.aborted) return
                if (!res.ok) {
                    setJurnal([])
                    toast.error("Gagal memuat agenda mengajar")
                    return
                }
                const data = await res.json()
                if (signal?.aborted) return
                setJurnal(Array.isArray(data) ? data : [])
            } catch (err) {
                if (err instanceof DOMException && err.name === "AbortError") return
                toast.error("Gagal memuat agenda mengajar")
            } finally {
                if (!signal?.aborted) setLoading(false)
            }
        },
        [currentKelas, isModePAI, activeMapel, filterTahunAjaran, filterSemester]
    )

    // Fetch Schedule (scoped to active semester to prevent 2x duplicates in Auto-Fill)
    const activeSemester = schoolSettings?.semesterAktif || 1
    const fetchSchedule = useCallback(
        async (signal?: AbortSignal) => {
            try {
                const url =
                    isModePAI && activeMapel
                        ? `/api/jadwal?mapel=${encodeURIComponent(activeMapel)}&semester=${activeSemester}`
                        : `/api/jadwal?kelas=${currentKelas}&semester=${activeSemester}`
                const res = await fetch(url, { signal })
                if (signal?.aborted) return
                if (res.ok) {
                    const data = await res.json()
                    if (!signal?.aborted && Array.isArray(data)) {
                        setSchedule(data)
                    }
                }
            } catch {
                // ignore abort/network
            }
        },
        [currentKelas, isModePAI, activeMapel, activeSemester]
    )

    useEffect(() => {
        const controller = new AbortController()
        fetchJurnal(controller.signal)
        fetchSchedule(controller.signal)
        return () => controller.abort()
    }, [fetchJurnal, fetchSchedule])

    const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null)

    const handleDelete = (id: string) => {
        if (isSupervisor) return
        setPendingDeleteId(id)
    }

    const executeDelete = async () => {
        if (!pendingDeleteId || deleting) return
        const id = pendingDeleteId
        setDeleting(true)
        try {
            const res = await fetch(`/api/jurnal/${id}`, { method: "DELETE" })
            if (res.ok) {
                toast.success("Catatan agenda berhasil dihapus")
                setPendingDeleteId(null)
                fetchJurnal()
            } else {
                const err = await res.json().catch(() => null)
                toast.error(err?.error || "Gagal menghapus agenda")
            }
        } catch {
            toast.error("Gagal menghapus")
        } finally {
            setDeleting(false)
        }
    }

    const handleToggleParaf = async (item: Jurnal) => {
        if (togglingParafId) return
        const newParaf = item.paraf === "✓" ? "-" : "✓"
        setTogglingParafId(item.id)
        try {
            const payload = isSupervisor
                ? { paraf: newParaf }
                : {
                      ...item,
                      tanggal: getItemYMD(item.tanggal),
                      paraf: newParaf,
                  }
            const res = await fetch(`/api/jurnal/${item.id}`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload),
            })
            if (res.ok) {
                setJurnal((prev) =>
                    prev.map((j) => (j.id === item.id ? { ...j, paraf: newParaf } : j))
                )
                toast.success(newParaf === "✓" ? "Telah diparaf" : "Paraf dibatalkan")
            } else {
                const err = await res.json().catch(() => null)
                toast.error(err?.error || "Gagal memperbarui paraf")
            }
        } catch {
            toast.error("Gagal memperbarui paraf")
        } finally {
            setTogglingParafId(null)
        }
    }

    // Navigasi Tanggal Cepat
    const handleShiftDate = (offset: number) => {
        const [y, m, d] = selectedDate.split("-").map(Number)
        const dt = new Date(y, m - 1, d)
        dt.setDate(dt.getDate() + offset)
        const newY = dt.getFullYear()
        const newM = String(dt.getMonth() + 1).padStart(2, "0")
        const newD = String(dt.getDate()).padStart(2, "0")
        setSelectedDate(`${newY}-${newM}-${newD}`)
    }

    // Filtered data based on View Mode (HARIAN vs BULANAN) — WIB/YMD safe
    const filteredJurnal = useMemo(() => {
        return jurnal
            .filter((item) => {
                const itemYMD = getItemYMD(item.tanggal)
                if (viewMode === "HARIAN") {
                    if (itemYMD !== selectedDate) return false
                } else if (filterMonth !== "ALL") {
                    const monthPart = itemYMD.split("-")[1]
                    if (!monthPart || parseInt(monthPart, 10) - 1 !== parseInt(filterMonth, 10)) {
                        return false
                    }
                }

                if (searchQuery.trim() !== "") {
                    const q = searchQuery.toLowerCase()
                    const matchMapel = item.mapel?.toLowerCase().includes(q)
                    const matchMateri = item.materi?.toLowerCase().includes(q)
                    const matchAbsen = item.siswaAbsen?.toLowerCase().includes(q)
                    if (!matchMapel && !matchMateri && !matchAbsen) {
                        return false
                    }
                }
                return true
            })
            .sort((a, b) => {
                if (viewMode === "BULANAN") {
                    const cmp = getItemYMD(a.tanggal).localeCompare(getItemYMD(b.tanggal))
                    if (cmp !== 0) return cmp
                }
                return parseJamKeOrder(a.jamKe) - parseJamKeOrder(b.jamKe)
            })
    }, [jurnal, viewMode, selectedDate, filterMonth, searchQuery])

    // Tombol Sinkronkan dengan Presensi Siswa (fixed for guru_mapel / lintas kelas!)
    const handleSyncPresensi = async () => {
        if (syncing) return
        const targetClasses = isModePAI
            ? Array.from(
                  new Set(
                      filteredJurnal
                          .map((j) => j.kelas)
                          .filter((k): k is number => typeof k === "number" && k >= 1 && k <= 6)
                  )
              )
            : [currentKelas]

        if (targetClasses.length === 0) {
            toast.error("Belum ada agenda pada tanggal ini untuk disinkronkan")
            return
        }

        setSyncing(true)
        try {
            const results = await Promise.all(
                targetClasses.map(async (k) => {
                    const res = await fetch("/api/jurnal/sync", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ kelas: k, tanggal: selectedDate }),
                    })
                    const data = await res.json().catch(() => null)
                    return { kelas: k, ok: res.ok && Boolean(data?.success), data }
                })
            )

            const succeeded = results.filter((r) => r.ok)
            if (succeeded.length === 0) {
                toast.error("Gagal mensinkronkan presensi")
                return
            }

            if (succeeded.length === 1 && !isModePAI) {
                const att = succeeded[0].data.attendance
                const absentSummary = att.siswaAbsenText
                    ? ` (Tidak Hadir: ${att.siswaAbsenText})`
                    : ""
                toast.success(
                    `Presensi tersinkron! Hadir: ${att.hadir}, Tdk Hadir: ${att.tdkHadir}${absentSummary}`
                )
            } else {
                const syncedLabel = succeeded
                    .map((r) => `Kelas ${toRoman(r.kelas)}`)
                    .join(", ")
                toast.success(`Presensi tersinkron untuk ${syncedLabel}`)
            }
            fetchJurnal()
        } catch {
            toast.error("Terjadi kesalahan sinkronisasi")
        } finally {
            setSyncing(false)
        }
    }

    // Daftar tanggal yang memiliki catatan jurnal pada bulan terpilih
    const recordedDatesInMonth = useMemo(() => {
        const [currY, currM] = selectedDate.split("-").map(Number)
        const dateSet = new Set<string>()
        jurnal.forEach((j) => {
            const ymd = getItemYMD(j.tanggal)
            if (ymd) {
                const [y, m] = ymd.split("-").map(Number)
                if (y === currY && m === currM) {
                    dateSet.add(ymd)
                }
            }
        })
        return Array.from(dateSet).sort()
    }, [jurnal, selectedDate])

    // Current Teacher Display
    const currentWali = waliKelasList.find((w) => w.kelas === currentKelas)
    const scheduleMapelTeacher = useMemo(() => {
        if (!isModePAI || !activeMapel) return null
        const matched = schedule.find(
            (s) =>
                s.mapel.toLowerCase().includes(activeMapel.toLowerCase()) &&
                s.guru &&
                s.guru.trim() !== "" &&
                s.guru.trim() !== "-"
        )
        return matched?.guru?.trim() || null
    }, [isModePAI, activeMapel, schedule])

    const teacherName = isModePAI
        ? isGuruMapel
            ? session?.user?.name || "Guru Mata Pelajaran"
            : scheduleMapelTeacher || "Guru Mata Pelajaran"
        : currentWali?.nama || session?.user?.name || "Guru Kelas"
    const subjectDisplayName = isModePAI
        ? activeMapel === "PAI"
            ? "Pendidikan Agama Islam dan Budi Pekerti (PAIBP)"
            : activeMapel === "AKPK"
                ? "Pendidikan Karakter (AKPK)"
                : `${activeMapel || "Mata Pelajaran"} (Lintas Kelas)`
        : `Guru Kelas ${toRoman(currentKelas)} (Semua Mapel)`

    // Ringkasan Kehadiran Hari Ini
    const dailyAttendanceSummary = useMemo(() => {
        if (filteredJurnal.length === 0) return null
        const first = filteredJurnal[0]
        return {
            hadir: first.jmlHadir ?? Math.max(0, totalSiswa - (first.jmlTdkHadir || 0)),
            tdkHadir: first.jmlTdkHadir || 0,
            s: first.jmlSakit || 0,
            i: first.jmlIzin || 0,
            a: first.jmlAlpha || 0,
            siswaAbsen: first.siswaAbsen,
        }
    }, [filteredJurnal, totalSiswa])

    return (
        <div className="space-y-6">
            <PageHeader
                eyebrow="Buku Agenda KBM"
                title="Agenda Mengajar Guru"
                description={
                    isSupervisor
                        ? "Pemantauan pelaksanaan agenda KBM harian guru dan kehadiran siswa"
                        : "Jurnal harian pelaksanaan KBM, terintegrasi dengan jadwal pelajaran dan presensi siswa"
                }
                badge={
                    <div className="flex flex-wrap items-center gap-1.5">
                        {isSupervisor && (
                            <StatusBadge tone="purple" dot>
                                Mode Supervisi
                            </StatusBadge>
                        )}
                        {isModePAI && activeMapel && (
                            <StatusBadge tone="brand" dot>
                                Lintas Kelas • {activeMapel}
                            </StatusBadge>
                        )}
                    </div>
                }
                actions={
                    <div className="flex flex-wrap items-center gap-2">
                        {canSelectKelas ? (
                            <select
                                aria-label="Pilih kelas atau mode guru mapel"
                                value={selectedViewKey}
                                onChange={(e) => setSelectedViewKey(e.target.value)}
                                className="input-field !w-auto h-[38px] font-semibold cursor-pointer"
                            >
                                {!isGuruMapel &&
                                    [1, 2, 3, 4, 5, 6].map((k) => (
                                        <option key={k} value={String(k)}>
                                            Kelas {toRoman(k)} ({k})
                                        </option>
                                    ))}
                                {!isGuruMapel && (
                                    <>
                                        <option value="PAI">Guru Mapel: PAI & BP (Lintas Kelas)</option>
                                        <option value="AKPK">Guru Mapel: AKPK (Lintas Kelas)</option>
                                    </>
                                )}
                                {isGuruMapel &&
                                    (userMapels.length > 0 ? (
                                        userMapels.map((m) => (
                                            <option key={m} value={m}>
                                                Guru Mapel: {m} (Lintas Kelas)
                                            </option>
                                        ))
                                    ) : (
                                        <option value={defaultGuruMapel}>
                                            Guru Mapel: {defaultGuruMapel} (Lintas Kelas)
                                        </option>
                                    ))}
                            </select>
                        ) : (
                            <StatusBadge tone="brand" size="md">
                                {isModePAI
                                    ? `Guru Mapel: ${activeMapel}`
                                    : `Kelas ${toRoman(currentKelas)}`}
                            </StatusBadge>
                        )}

                        {!isSupervisor && (
                            <Button
                                variant="secondary"
                                onClick={() => setShowAutoFillModal(true)}
                                title="Isi Otomatis Agenda Hari Ini Berdasarkan Jadwal Pelajaran"
                                icon={
                                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                        <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
                                    </svg>
                                }
                            >
                                Isi dari Jadwal
                            </Button>
                        )}

                        <Button
                            variant="outline"
                            onClick={() => setShowPrintModal(true)}
                            title="Cetak Format Agenda Mengajar Guru (1 Lembar Per Hari)"
                            icon={
                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <polyline points="6 9 6 2 18 2 18 9" />
                                    <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
                                    <rect x="6" y="14" width="12" height="8" />
                                </svg>
                            }
                        >
                            Cetak / Ekspor
                        </Button>

                        {!isSupervisor && (
                            <Button
                                variant="primary"
                                onClick={() => {
                                    setEditingJurnal(null)
                                    setShowModal(true)
                                }}
                                icon={
                                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
                                    </svg>
                                }
                            >
                                Tambah Agenda
                            </Button>
                        )}
                    </div>
                }
            />

            {/* Official Teacher Header Card */}
            <div className="surface-card p-4 sm:p-5 border-l-4 border-l-[var(--brand-primary)]">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
                    <div className="space-y-1.5">
                        <div className="flex gap-2">
                            <span className="w-36 text-[var(--ink-muted)] font-medium shrink-0">
                                Nama Guru
                            </span>
                            <span className="font-semibold text-[var(--ink-primary)]">
                                : {teacherName}
                            </span>
                        </div>
                        <div className="flex gap-2">
                            <span className="w-36 text-[var(--ink-muted)] font-medium shrink-0">
                                Nama Sekolah
                            </span>
                            <span className="font-semibold text-[var(--ink-primary)]">
                                : {schoolSettings?.namaSekolah || "SD Negeri 2 Nangerang"}
                            </span>
                        </div>
                    </div>
                    <div className="space-y-1.5">
                        <div className="flex gap-2">
                            <span className="w-36 text-[var(--ink-muted)] font-medium shrink-0">
                                {isModePAI ? "Mata Pelajaran" : "Kelas"}
                            </span>
                            <span className="font-semibold text-[var(--ink-primary)]">
                                :{" "}
                                {isModePAI
                                    ? subjectDisplayName
                                    : `${getKelasWord(currentKelas)} (${toRoman(currentKelas)})`}
                            </span>
                        </div>
                        <div className="flex gap-2">
                            <span className="w-36 text-[var(--ink-muted)] font-medium shrink-0">
                                {isModePAI ? "Cakupan Mengajar" : "Total Siswa Aktif"}
                            </span>
                            <span className="font-semibold text-[var(--brand-primary)] tabular-nums">
                                : {isModePAI ? "Lintas Kelas (I s.d. VI)" : `${totalSiswa} Siswa`}
                            </span>
                        </div>
                    </div>
                </div>
            </div>

            {/* Filter Toolbar */}
            <div className="surface-card p-4 space-y-3">
                <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
                    {/* Mode Toggle: Per Hari vs Bulanan */}
                    <div className="inline-flex rounded-[10px] border border-[var(--border-strong)] bg-slate-50 p-0.5 self-start">
                        <button
                            type="button"
                            onClick={() => setViewMode("HARIAN")}
                            className={`px-3 py-1.5 rounded-[8px] text-xs font-semibold transition-colors cursor-pointer ${
                                viewMode === "HARIAN"
                                    ? "bg-[var(--brand-primary)] text-white shadow-2xs"
                                    : "text-[var(--ink-secondary)] hover:bg-slate-200/60"
                            }`}
                        >
                            Per Hari (Harian)
                        </button>
                        <button
                            type="button"
                            onClick={() => setViewMode("BULANAN")}
                            className={`px-3 py-1.5 rounded-[8px] text-xs font-semibold transition-colors cursor-pointer ${
                                viewMode === "BULANAN"
                                    ? "bg-[var(--brand-primary)] text-white shadow-2xs"
                                    : "text-[var(--ink-secondary)] hover:bg-slate-200/60"
                            }`}
                        >
                            Semua Bulan
                        </button>
                    </div>

                    {/* Navigasi Tahun Ajaran / Semester / Tanggal / Bulan & Search */}
                    <div className="flex flex-wrap items-center gap-2">
                        <select
                            aria-label="Filter tahun ajaran"
                            value={filterTahunAjaran}
                            onChange={(e) => setFilterTahunAjaran(e.target.value)}
                            className="input-field !w-auto h-[36px] text-xs font-mono tabular-nums font-semibold cursor-pointer"
                        >
                            <option value="ALL">Semua TP</option>
                            {yearOptions.map((y) => (
                                <option key={y} value={y}>
                                    TP {y}
                                </option>
                            ))}
                        </select>

                        <select
                            aria-label="Filter semester"
                            value={filterSemester}
                            onChange={(e) => setFilterSemester(e.target.value)}
                            className="input-field !w-auto h-[36px] text-xs font-semibold cursor-pointer"
                        >
                            <option value="ALL">Semua Sem.</option>
                            <option value="1">Semester 1</option>
                            <option value="2">Semester 2</option>
                        </select>

                        {viewMode === "HARIAN" ? (
                            <div className="flex items-center gap-1.5 bg-slate-50 p-1 rounded-[10px] border border-[var(--border-subtle)]">
                                <button
                                    type="button"
                                    aria-label="Hari sebelumnya"
                                    onClick={() => handleShiftDate(-1)}
                                    className="min-w-[44px] min-h-[44px] sm:min-w-[32px] sm:min-h-[32px] flex items-center justify-center rounded-[8px] bg-white hover:bg-slate-100 border border-[var(--border-subtle)] text-[var(--ink-secondary)] cursor-pointer transition-colors"
                                    title="Hari Sebelumnya"
                                >
                                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
                                    </svg>
                                </button>
                                <input
                                    type="date"
                                    aria-label="Tanggal agenda"
                                    value={selectedDate}
                                    onChange={(e) => setSelectedDate(e.target.value)}
                                    className="h-9 sm:h-8 px-2.5 bg-white border border-[var(--border-strong)] rounded-[8px] text-xs font-mono font-semibold tabular-nums text-[var(--ink-primary)] outline-none focus:border-[var(--brand-primary)]"
                                />
                                <button
                                    type="button"
                                    aria-label="Hari berikutnya"
                                    onClick={() => handleShiftDate(1)}
                                    className="min-w-[44px] min-h-[44px] sm:min-w-[32px] sm:min-h-[32px] flex items-center justify-center rounded-[8px] bg-white hover:bg-slate-100 border border-[var(--border-subtle)] text-[var(--ink-secondary)] cursor-pointer transition-colors"
                                    title="Hari Berikutnya"
                                >
                                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                                    </svg>
                                </button>
                                <Button
                                    variant="secondary"
                                    size="sm"
                                    onClick={() => setSelectedDate(getTodayYMD())}
                                >
                                    Hari Ini
                                </Button>
                            </div>
                        ) : (
                            <div className="flex items-center gap-2">
                                <span className="text-xs font-semibold text-[var(--ink-muted)] uppercase tracking-wider">
                                    Bulan:
                                </span>
                                <select
                                    aria-label="Filter bulan"
                                    value={filterMonth}
                                    onChange={(e) => setFilterMonth(e.target.value)}
                                    className="input-field !w-auto h-[36px] text-xs font-semibold cursor-pointer"
                                >
                                    <option value="ALL">Semua Bulan</option>
                                    {MONTH_NAMES.map((name, idx) => (
                                        <option key={idx} value={idx.toString()}>
                                            {name}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        )}

                        {/* Search Input */}
                        <div className="relative sm:w-60">
                            <input
                                type="text"
                                placeholder="Cari mapel / materi / absen..."
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                className="input-field h-[36px] !pl-8 !pr-7 text-xs"
                            />
                            <svg
                                className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--ink-muted)] pointer-events-none"
                                fill="none"
                                stroke="currentColor"
                                viewBox="0 0 24 24"
                                strokeWidth={2}
                            >
                                <circle cx="11" cy="11" r="8" />
                                <line x1="21" y1="21" x2="16.65" y2="16.65" />
                            </svg>
                            {searchQuery && (
                                <button
                                    type="button"
                                    aria-label="Hapus pencarian"
                                    onClick={() => setSearchQuery("")}
                                    className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer"
                                >
                                    ✕
                                </button>
                            )}
                        </div>
                    </div>
                </div>

                {/* Sub-bar Tanggal & Sinkronisasi Presensi */}
                {viewMode === "HARIAN" && (
                    <div className="pt-3 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2.5 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                            <StatusBadge tone="brand" size="md">
                                {formatDateFull(selectedDate)}
                            </StatusBadge>
                            <span className="text-[var(--ink-muted)] font-medium font-mono tabular-nums">
                                ({filteredJurnal.length} sesi)
                            </span>

                            {!isSupervisor && (!isModePAI || filteredJurnal.length > 0) && (
                                <Button
                                    variant="secondary"
                                    size="sm"
                                    onClick={handleSyncPresensi}
                                    loading={syncing}
                                    title="Sinkronkan data kehadiran siswa dari modul Presensi / Daftar Hadir"
                                    icon={
                                        <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                                        </svg>
                                    }
                                >
                                    {syncing ? "Sinkronisasi..." : "Sinkron Presensi"}
                                </Button>
                            )}

                            {!isModePAI && dailyAttendanceSummary && (
                                <span className="inline-flex items-center gap-1.5 text-[11px] text-[var(--ink-secondary)] bg-slate-100 px-2.5 py-1 rounded-full font-mono tabular-nums">
                                    Hadir: <strong className="text-teal-700">{dailyAttendanceSummary.hadir}</strong> • Tdk Hadir:{" "}
                                    <strong className="text-rose-700">{dailyAttendanceSummary.tdkHadir}</strong>
                                    {dailyAttendanceSummary.tdkHadir > 0 &&
                                        ` (S:${dailyAttendanceSummary.s} I:${dailyAttendanceSummary.i} A:${dailyAttendanceSummary.a})`}
                                </span>
                            )}
                        </div>

                        {/* Quick Date Pills */}
                        {recordedDatesInMonth.length > 0 && (
                            <div className="flex items-center gap-1 overflow-x-auto max-w-full py-0.5">
                                <span className="text-[11px] text-[var(--ink-muted)] mr-1 font-medium whitespace-nowrap">
                                    Riwayat:
                                </span>
                                {recordedDatesInMonth.map((dStr) => {
                                    const dayNum = dStr.split("-")[2]
                                    const isCurrent = dStr === selectedDate
                                    return (
                                        <button
                                            key={dStr}
                                            type="button"
                                            onClick={() => setSelectedDate(dStr)}
                                            className={`px-2 py-0.5 rounded-md text-[11px] font-mono font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                                                isCurrent
                                                    ? "bg-[var(--brand-primary)] text-white shadow-2xs"
                                                    : "bg-slate-100 text-[var(--ink-secondary)] hover:bg-slate-200"
                                            }`}
                                        >
                                            Tgl {dayNum}
                                        </button>
                                    )
                                })}
                            </div>
                        )}
                    </div>
                )}
            </div>

            {/* Tabel Agenda Mengajar */}
            <SectionCard
                title={
                    viewMode === "HARIAN"
                        ? `Agenda Mengajar — ${formatDateFull(selectedDate)}`
                        : `Agenda Mengajar — ${filterMonth === "ALL" ? "Semua Bulan" : MONTH_NAMES[parseInt(filterMonth, 10)]}`
                }
                description="Klik tanda paraf untuk memverifikasi pelaksanaan pembelajaran per jam pelajaran"
                noPadding
            >
                {loading ? (
                    <div className="p-4">
                        <TableSkeleton rows={6} cols={8} />
                    </div>
                ) : filteredJurnal.length === 0 ? (
                    <EmptyState
                        title={`Belum ada agenda mengajar pada ${
                            viewMode === "HARIAN" ? formatDateFull(selectedDate) : "periode ini"
                        }`}
                        description={
                            isSupervisor
                                ? "Guru belum menginput agenda mengajar pada periode ini."
                                : 'Gunakan tombol "Isi dari Jadwal" untuk memasukkan mata pelajaran beserta data presensi siswa secara otomatis.'
                        }
                        action={
                            !isSupervisor ? (
                                <Button
                                    variant="primary"
                                    onClick={() => setShowAutoFillModal(true)}
                                    icon={
                                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                            <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
                                        </svg>
                                    }
                                >
                                    Isi Otomatis dari Jadwal
                                </Button>
                            ) : undefined
                        }
                    />
                ) : (
                    <div className="overflow-x-auto max-h-[68vh]">
                        <table className="w-full text-xs text-left border-collapse">
                            <thead className="sticky top-0 z-10">
                                <tr className="bg-[var(--brand-soft)] text-[var(--ink-primary)] font-bold text-center border-b border-[#c9ddea]">
                                    <th rowSpan={2} className="border-r border-[#c9ddea] px-2.5 py-2.5 w-10">
                                        NO
                                    </th>
                                    {viewMode !== "HARIAN" && (
                                        <th rowSpan={2} className="border-r border-[#c9ddea] px-3 py-2.5 w-32">
                                            HARI / TGL
                                        </th>
                                    )}
                                    <th rowSpan={2} className="border-r border-[#c9ddea] px-2.5 py-2.5 w-24">
                                        JAM KE
                                    </th>
                                    {isModePAI && (
                                        <th rowSpan={2} className="border-r border-[#c9ddea] px-2 py-2.5 w-14">
                                            KLS
                                        </th>
                                    )}
                                    <th rowSpan={2} className="border-r border-[#c9ddea] px-3 py-2.5 text-left w-36">
                                        MATA PELAJARAN
                                    </th>
                                    <th rowSpan={2} className="border-r border-[#c9ddea] px-3 py-2.5 text-left min-w-[220px]">
                                        MATERI AJAR
                                    </th>
                                    <th colSpan={3} className="border-r border-b border-[#c9ddea] px-2 py-1">
                                        KEHADIRAN
                                    </th>
                                    <th rowSpan={2} className="border-r border-[#c9ddea] px-2 py-2.5 w-14">
                                        HADIR
                                    </th>
                                    <th rowSpan={2} className="border-r border-[#c9ddea] px-2 py-2.5 w-16">
                                        TDK HDR
                                    </th>
                                    <th rowSpan={2} className="border-r border-[#c9ddea] px-3 py-2.5 min-w-[170px] text-left">
                                        KETERANGAN
                                    </th>
                                    <th rowSpan={2} className="border-r border-[#c9ddea] px-2 py-2.5 w-14">
                                        PARAF
                                    </th>
                                    {!isSupervisor && (
                                        <th rowSpan={2} className="px-2 py-2.5 w-20 no-print">
                                            AKSI
                                        </th>
                                    )}
                                </tr>
                                <tr className="bg-[var(--brand-soft)] text-[var(--ink-primary)] font-bold text-center border-b border-[#c9ddea]">
                                    <th className="border-r border-[#c9ddea] px-2 py-1 w-9 text-amber-800">S</th>
                                    <th className="border-r border-[#c9ddea] px-2 py-1 w-9 text-sky-800">I</th>
                                    <th className="border-r border-[#c9ddea] px-2 py-1 w-9 text-rose-800">A</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-[var(--border-subtle)] bg-white">
                                {filteredJurnal.map((item, idx) => {
                                    const s = item.jmlSakit || 0
                                    const i = item.jmlIzin || 0
                                    const a = item.jmlAlpha || 0
                                    const tdkHadir =
                                        item.jmlTdkHadir !== undefined && item.jmlTdkHadir !== null
                                            ? item.jmlTdkHadir
                                            : s + i + a
                                    const hadir =
                                        item.jmlHadir !== undefined && item.jmlHadir !== null
                                            ? item.jmlHadir
                                            : Math.max(0, totalSiswa - tdkHadir)

                                    return (
                                        <tr
                                            key={item.id}
                                            className="hover:bg-slate-50/90 transition-colors align-top"
                                        >
                                            <td className="border-r border-[var(--border-subtle)] px-2 py-2.5 text-center font-mono tabular-nums text-[var(--ink-muted)]">
                                                {idx + 1}
                                            </td>
                                            {viewMode !== "HARIAN" && (
                                                <td className="border-r border-[var(--border-subtle)] px-3 py-2.5 text-center whitespace-nowrap font-mono tabular-nums text-[var(--ink-secondary)]">
                                                    {formatDateShort(item.tanggal)}
                                                </td>
                                            )}
                                            <td className="border-r border-[var(--border-subtle)] px-2 py-2.5 text-center font-mono font-semibold text-[var(--brand-primary)] whitespace-nowrap tabular-nums">
                                                {item.jamKe}
                                            </td>
                                            {isModePAI && (
                                                <td className="border-r border-[var(--border-subtle)] px-2 py-2.5 text-center font-bold text-[var(--ink-primary)]">
                                                    {toRoman(item.kelas || currentKelas)}
                                                </td>
                                            )}
                                            <td className="border-r border-[var(--border-subtle)] px-3 py-2.5 font-semibold text-[var(--ink-primary)]">
                                                {item.mapel}
                                            </td>
                                            <td className="border-r border-[var(--border-subtle)] px-3 py-2.5 text-[var(--ink-secondary)] leading-relaxed">
                                                {item.materi}
                                            </td>
                                            <td className="border-r border-[var(--border-subtle)] px-2 py-2.5 text-center font-mono font-semibold tabular-nums text-amber-700">
                                                {s > 0 ? s : "—"}
                                            </td>
                                            <td className="border-r border-[var(--border-subtle)] px-2 py-2.5 text-center font-mono font-semibold tabular-nums text-sky-700">
                                                {i > 0 ? i : "—"}
                                            </td>
                                            <td className="border-r border-[var(--border-subtle)] px-2 py-2.5 text-center font-mono font-semibold tabular-nums text-rose-700">
                                                {a > 0 ? a : "—"}
                                            </td>
                                            <td className="border-r border-[var(--border-subtle)] px-2 py-2.5 text-center font-mono font-bold tabular-nums text-teal-700">
                                                {hadir}
                                            </td>
                                            <td className="border-r border-[var(--border-subtle)] px-2 py-2.5 text-center font-mono font-bold tabular-nums text-rose-700">
                                                {tdkHadir > 0 ? tdkHadir : "—"}
                                            </td>
                                            <td className="border-r border-[var(--border-subtle)] px-2.5 py-2.5 text-[11px]">
                                                {item.siswaAbsen ? (
                                                    <div className="space-y-1">
                                                        <div className="text-rose-800 font-semibold leading-snug">
                                                            {item.siswaAbsen}
                                                        </div>
                                                        {item.catatan && (
                                                            <div className="text-[11px] text-[var(--brand-primary)] bg-[var(--brand-soft)]/70 rounded px-2 py-0.5 border border-[#cfe0ec] italic">
                                                                Refleksi: {item.catatan}
                                                            </div>
                                                        )}
                                                    </div>
                                                ) : item.catatan ? (
                                                    <div className="text-[11px] text-[var(--brand-primary)] bg-[var(--brand-soft)]/70 rounded px-2 py-0.5 border border-[#cfe0ec] italic">
                                                        Refleksi: {item.catatan}
                                                    </div>
                                                ) : (
                                                    <div className="text-center text-slate-300">—</div>
                                                )}
                                            </td>
                                            <td className="border-r border-[var(--border-subtle)] px-2 py-2.5 text-center">
                                                <button
                                                    type="button"
                                                    disabled={togglingParafId === item.id}
                                                    onClick={() => handleToggleParaf(item)}
                                                    aria-label={
                                                        item.paraf === "✓"
                                                            ? `Batalkan paraf agenda ${item.mapel}`
                                                            : `Beri paraf verifikasi agenda ${item.mapel}`
                                                    }
                                                    aria-pressed={item.paraf === "✓"}
                                                    title={
                                                        isSupervisor
                                                            ? "Klik untuk verifikasi paraf supervisi"
                                                            : "Klik untuk ubah paraf guru"
                                                    }
                                                    className={`inline-flex items-center justify-center min-w-[44px] min-h-[44px] sm:min-w-[32px] sm:min-h-[28px] px-2 py-0.5 rounded-full border text-xs sm:text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                                                        item.paraf === "✓"
                                                            ? "bg-teal-50 text-teal-800 border-teal-200 hover:bg-teal-100"
                                                            : "bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200"
                                                    }`}
                                                >
                                                    {item.paraf || "-"}
                                                </button>
                                            </td>
                                            {!isSupervisor && (
                                                <td className="px-2 py-2.5 text-center no-print whitespace-nowrap">
                                                    <div className="inline-flex items-center gap-1">
                                                        <button
                                                            type="button"
                                                            aria-label={`Edit agenda ${item.mapel}`}
                                                            onClick={() => {
                                                                setEditingJurnal(item)
                                                                setShowModal(true)
                                                            }}
                                                            className="min-w-[44px] min-h-[44px] sm:min-w-[32px] sm:min-h-[32px] inline-flex items-center justify-center text-[var(--brand-primary)] hover:bg-[var(--brand-soft)] rounded-lg transition-colors cursor-pointer"
                                                            title="Edit agenda"
                                                        >
                                                            <svg className="w-4 h-4 sm:w-3.5 sm:h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                                                <path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                                                            </svg>
                                                        </button>
                                                        <button
                                                            type="button"
                                                            aria-label={`Hapus agenda ${item.mapel}`}
                                                            onClick={() => handleDelete(item.id)}
                                                            className="min-w-[44px] min-h-[44px] sm:min-w-[32px] sm:min-h-[32px] inline-flex items-center justify-center text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                                                            title="Hapus agenda"
                                                        >
                                                            <svg className="w-4 h-4 sm:w-3.5 sm:h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                                                <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                                            </svg>
                                                        </button>
                                                    </div>
                                                </td>
                                            )}
                                        </tr>
                                    )
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </SectionCard>

            {/* Modal Tambah / Edit Manual */}
            {showModal && (
                <JurnalModal
                    jurnal={editingJurnal}
                    kelas={currentKelas}
                    isModePAI={isModePAI}
                    activeMapel={activeMapel}
                    mapelList={mapelList}
                    schedule={schedule}
                    totalSiswa={totalSiswa}
                    defaultDate={selectedDate}
                    onClose={() => setShowModal(false)}
                    onSave={() => {
                        setShowModal(false)
                        fetchJurnal()
                    }}
                />
            )}

            {/* Modal Pengisian Otomatis dari Jadwal */}
            {showAutoFillModal && (
                <AutoFillScheduleModal
                    kelas={currentKelas}
                    isModePAI={isModePAI}
                    schedule={schedule}
                    existingJurnal={jurnal}
                    totalSiswa={totalSiswa}
                    initialDate={selectedDate}
                    onClose={() => setShowAutoFillModal(false)}
                    onSuccess={() => {
                        setShowAutoFillModal(false)
                        fetchJurnal()
                    }}
                />
            )}

            {/* Modal Pratinjau & Cetak Resmi Per Hari / Mingguan / Bulanan */}
            {showPrintModal && (
                <PrintPreviewModal
                    allJurnal={jurnal}
                    kelas={currentKelas}
                    isModePAI={isModePAI}
                    activeMapel={activeMapel}
                    subjectDisplayName={subjectDisplayName}
                    schoolSettings={schoolSettings}
                    waliKelas={
                        isModePAI
                            ? {
                                  kelas: currentKelas,
                                  nama: teacherName,
                                  nip: isGuruMapel ? myNip : null,
                              }
                            : currentWali
                    }
                    initialDate={selectedDate}
                    totalSiswa={totalSiswa}
                    onClose={() => setShowPrintModal(false)}
                />
            )}

            <ConfirmDialog
                open={pendingDeleteId !== null}
                title="Hapus Agenda Mengajar"
                message="Yakin ingin menghapus baris agenda mengajar ini? Tindakan ini tidak dapat dibatalkan."
                confirmLabel="Ya, Hapus"
                variant="danger"
                loading={deleting}
                onConfirm={executeDelete}
                onCancel={() => setPendingDeleteId(null)}
            />
        </div>
    )
}
