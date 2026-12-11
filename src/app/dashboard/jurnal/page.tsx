"use client"

import { useState, useEffect, useCallback, useMemo } from "react"
import { useSession } from "next-auth/react"
import toast from "react-hot-toast"
import { getMapelByKelas } from "@/lib/mapelConfig"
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
import { ConfirmDialog } from "@/components/ui/ConfirmDialog"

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

    // Guru Mapel setup & assigned subjects
    const userMapels = useMemo(() => {
        return session?.user?.mapelDiampu
            ? session.user.mapelDiampu.split(",").map((m: string) => m.trim()).filter(Boolean)
            : []
    }, [session?.user?.mapelDiampu])
    const defaultGuruMapel = userMapels[0] || "PAI"

    // Selector: 1-6 untuk Wali Kelas, atau kode Mapel (misal "PAI" / "AKPK") untuk Guru Mapel
    const [selectedViewKey, setSelectedViewKey] = useState<string>(
        isGuruMapel ? defaultGuruMapel : (userKelas ? String(userKelas) : "1")
    )

    const isModePAI = isGuruMapel || !["1", "2", "3", "4", "5", "6"].includes(selectedViewKey)
    const activeMapel = isModePAI
        ? (isGuruMapel ? (userMapels.includes(selectedViewKey) ? selectedViewKey : defaultGuruMapel) : selectedViewKey)
        : null
    const currentKelas = isModePAI ? 5 : Number(selectedViewKey)

    const [showModal, setShowModal] = useState(false)
    const [showPrintModal, setShowPrintModal] = useState(false)
    const [showAutoFillModal, setShowAutoFillModal] = useState(false)
    const [editingJurnal, setEditingJurnal] = useState<Jurnal | null>(null)

    // Mode Tampilan: Default HARIAN
    const [viewMode, setViewMode] = useState<"HARIAN" | "BULANAN">("HARIAN")
    const [selectedDate, setSelectedDate] = useState<string>(() => getTodayYMD())
    const [filterMonth, setFilterMonth] = useState<string>(new Date().getMonth().toString())
    const [searchQuery, setSearchQuery] = useState("")

    // School & Wali info
    const [schoolSettings, setSchoolSettings] = useState<SchoolSettings | null>(null)
    const [waliKelasList, setWaliKelasList] = useState<WaliKelasInfo[]>([])
    const [myNip, setMyNip] = useState<string | null>(null)

    // Subjects for current class
    const mapelList = isModePAI && activeMapel ? [activeMapel] : getMapelByKelas(currentKelas)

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
                } else if (qKelas === "PAI" || qKelas === "AKPK" || userMapels.includes(qKelas)) {
                    setSelectedViewKey(String(qKelas))
                    return
                }
            }
        }
        if (isGuruMapel) {
            setSelectedViewKey(prev => userMapels.includes(prev) ? prev : defaultGuruMapel)
        }
    }, [canSelectKelas, userKelas, isGuruMapel, defaultGuruMapel, userMapels])

    // Load school settings, wali kelas
    useEffect(() => {
        fetch("/api/settings/school")
            .then(res => res.json())
            .then(data => setSchoolSettings(data))
            .catch(() => { })

        fetch("/api/settings/wali-kelas")
            .then(res => res.json())
            .then(data => setWaliKelasList(Array.isArray(data) ? data : []))
            .catch(() => { })

        fetch("/api/settings/my-account")
            .then(res => res.ok ? res.json() : null)
            .then(data => {
                if (data?.nip) setMyNip(data.nip)
            })
            .catch(() => { })
    }, [])

    // Load total siswa
    useEffect(() => {
        if (!isModePAI) {
            fetch(`/api/siswa?kelas=${currentKelas}`)
                .then(res => res.json())
                .then(data => {
                    if (Array.isArray(data)) {
                        setTotalSiswa(data.length)
                    }
                })
                .catch(() => { })
        }
    }, [currentKelas, isModePAI])

    // Fetch Jurnal
    const fetchJurnal = useCallback(async () => {
        try {
            setLoading(true)
            const url = isModePAI && activeMapel
                ? `/api/jurnal?kelas=ALL&mapel=${encodeURIComponent(activeMapel)}`
                : `/api/jurnal?kelas=${currentKelas}`
            const res = await fetch(url)
            const data = await res.json()
            if (Array.isArray(data)) {
                setJurnal(data)
            } else {
                setJurnal([])
            }
        } catch {
            toast.error("Gagal memuat agenda mengajar")
        } finally {
            setLoading(false)
        }
    }, [currentKelas, isModePAI, activeMapel])

    // Fetch Schedule (scoped to active semester to prevent 2x duplicates in Auto-Fill)
    const activeSemester = schoolSettings?.semesterAktif || 1
    const fetchSchedule = useCallback(async () => {
        try {
            const url = isModePAI && activeMapel
                ? `/api/jadwal?mapel=${encodeURIComponent(activeMapel)}&semester=${activeSemester}`
                : `/api/jadwal?kelas=${currentKelas}&semester=${activeSemester}`
            const res = await fetch(url)
            if (res.ok) {
                const data = await res.json()
                if (Array.isArray(data)) {
                    setSchedule(data)
                }
            }
        } catch { }
    }, [currentKelas, isModePAI, activeMapel, activeSemester])

    useEffect(() => {
        fetchJurnal()
        fetchSchedule()
    }, [fetchJurnal, fetchSchedule])

    const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null)

    const handleDelete = (id: string) => {
        if (isSupervisor) return
        setPendingDeleteId(id)
    }

    const executeDelete = async () => {
        if (!pendingDeleteId) return
        const id = pendingDeleteId
        setPendingDeleteId(null)
        try {
            const res = await fetch(`/api/jurnal/${id}`, { method: "DELETE" })
            if (res.ok) {
                toast.success("Catatan agenda berhasil dihapus")
                fetchJurnal()
            } else {
                const err = await res.json().catch(() => null)
                toast.error(err?.error || "Gagal menghapus agenda")
            }
        } catch {
            toast.error("Gagal menghapus")
        }
    }

    const handleToggleParaf = async (item: Jurnal) => {
        const newParaf = item.paraf === "✓" ? "-" : "✓"
        try {
            const res = await fetch(`/api/jurnal/${item.id}`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    ...item,
                    tanggal: item.tanggal.split("T")[0],
                    paraf: newParaf
                })
            })
            if (res.ok) {
                setJurnal(prev => prev.map(j => j.id === item.id ? { ...j, paraf: newParaf } : j))
                toast.success(newParaf === "✓" ? "Telah diparaf ✓" : "Paraf dibatalkan")
            }
        } catch {
            toast.error("Gagal memperbarui paraf")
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

    // Tombol Sinkronkan dengan Presensi Siswa
    const handleSyncPresensi = async () => {
        setSyncing(true)
        try {
            const res = await fetch("/api/jurnal/sync", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    kelas: currentKelas,
                    tanggal: selectedDate
                })
            })
            const data = await res.json()
            if (res.ok && data.success) {
                const att = data.attendance
                const absentSummary = att.siswaAbsenText ? ` (Tidak Hadir: ${att.siswaAbsenText})` : ""
                toast.success(`✨ Presensi Tersinkron! Hadir: ${att.hadir}, Tdk Hadir: ${att.tdkHadir}${absentSummary}`)
                fetchJurnal()
            } else {
                toast.error("Gagal mensinkronkan presensi")
            }
        } catch {
            toast.error("Terjadi kesalahan sinkronisasi")
        } finally {
            setSyncing(false)
        }
    }

    // Filtered data based on View Mode (HARIAN vs BULANAN)
    const filteredJurnal = useMemo(() => {
        return jurnal
            .filter(item => {
                if (viewMode === "HARIAN") {
                    const itemYMD = getItemYMD(item.tanggal)
                    if (itemYMD !== selectedDate) {
                        return false
                    }
                } else {
                    if (filterMonth !== "ALL") {
                        const itemDate = new Date(item.tanggal)
                        if (itemDate.getMonth() !== parseInt(filterMonth)) {
                            return false
                        }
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
                    const diff = new Date(a.tanggal).getTime() - new Date(b.tanggal).getTime()
                    if (diff !== 0) return diff
                }
                return parseJamKeOrder(a.jamKe) - parseJamKeOrder(b.jamKe)
            })
    }, [jurnal, viewMode, selectedDate, filterMonth, searchQuery])

    // Daftar tanggal yang memiliki catatan jurnal
    const recordedDatesInMonth = useMemo(() => {
        const [currY, currM] = selectedDate.split("-").map(Number)
        const dateSet = new Set<string>()
        jurnal.forEach(j => {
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
    const currentWali = waliKelasList.find(w => w.kelas === currentKelas)
    const teacherName = isModePAI
        ? (isGuruMapel ? (session?.user?.name || "Guru Mata Pelajaran") : (session?.user?.name || (activeMapel ? `Guru ${activeMapel}` : "Guru Mata Pelajaran")))
        : (currentWali?.nama || session?.user?.name || "Guru Kelas")
    const subjectDisplayName = isModePAI
        ? (activeMapel === "PAI"
            ? "Pendidikan Agama Islam dan Budi Pekerti (PAIBP)"
            : (activeMapel === "AKPK" ? "Pendidikan Karakter (AKPK)" : `${activeMapel || "Mata Pelajaran"} (Lintas Kelas)`))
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
            siswaAbsen: first.siswaAbsen
        }
    }, [filteredJurnal, totalSiswa])

    return (
        <div className="space-y-5">
            {/* Header */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div>
                    <div className="flex items-center gap-2">
                        <h1 className="text-2xl font-bold tracking-tight text-[var(--foreground)]">
                            Agenda Mengajar Guru (Jurnal Harian)
                        </h1>
                        {isSupervisor && (
                            <span className="px-2.5 py-0.5 rounded text-xs bg-purple-100 text-purple-700 font-semibold border border-purple-200">
                                Mode Supervisi
                            </span>
                        )}
                    </div>
                    <p className="text-sm text-[var(--accents-5)] mt-1">
                        {isSupervisor
                            ? "Pemantauan pelaksanaan agenda KBM harian guru dan kehadiran siswa"
                            : "Buku agenda harian pelaksanaan KBM per hari, terintegrasi otomatis dengan jadwal dan presensi siswa"}
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                    {/* Class / Subject Mode Selector */}
                    {canSelectKelas ? (
                        <div className="relative">
                            <select
                                value={selectedViewKey}
                                onChange={(e) => setSelectedViewKey(e.target.value)}
                                className="h-9 pl-3 pr-8 bg-white border border-[var(--border)] rounded-md text-sm font-semibold text-[var(--foreground)] outline-none focus:ring-1 focus:ring-black cursor-pointer appearance-none shadow-sm"
                            >
                                {!isGuruMapel && [1, 2, 3, 4, 5, 6].map((k) => (
                                    <option key={k} value={String(k)}>Kelas {toRoman(k)} ({k})</option>
                                ))}
                                {!isGuruMapel && (
                                    <>
                                        <option value="PAI">🕌 Guru Mapel: PAI & BP (Lintas Kelas)</option>
                                        <option value="AKPK">📘 Guru Mapel: AKPK (Lintas Kelas)</option>
                                    </>
                                )}
                                {isGuruMapel && (
                                    userMapels.length > 0 ? (
                                        userMapels.map(m => (
                                            <option key={m} value={m}>📖 Guru Mapel: {m} (Lintas Kelas)</option>
                                        ))
                                    ) : (
                                        <option value={defaultGuruMapel}>📖 Guru Mapel: {defaultGuruMapel} (Lintas Kelas)</option>
                                    )
                                )}
                            </select>
                            <div className="absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none text-[var(--accents-5)]">
                                <svg width="10" height="6" viewBox="0 0 10 6" fill="none"><path d="M1 1L5 5L9 1" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
                            </div>
                        </div>
                    ) : (
                        <span className="h-9 px-3 flex items-center bg-[var(--accents-2)] border border-[var(--border)] rounded-md text-sm font-semibold text-[var(--foreground)]">
                            {isModePAI ? `Guru Mapel: ${activeMapel}` : `Kelas ${toRoman(currentKelas)}`}
                        </span>
                    )}

                    {/* Tombol Isi Otomatis dari Jadwal - sembunyikan untuk Supervisor (Pengawas & Kepsek) */}
                    {!isSupervisor && (
                        <button
                            onClick={() => setShowAutoFillModal(true)}
                            className="h-9 px-3.5 bg-purple-600 text-white rounded-md text-sm font-medium hover:bg-purple-700 transition-colors flex items-center gap-2 shadow-sm"
                            title="Isi Otomatis Agenda Hari Ini Berdasarkan Jadwal Pelajaran"
                        >
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"></polygon>
                            </svg>
                            <span>Isi dari Jadwal</span>
                        </button>
                    )}

                    {/* Tombol Cetak / Print Per Hari (1 Lembar) */}
                    <button
                        onClick={() => setShowPrintModal(true)}
                        className="h-9 px-3.5 bg-blue-600 text-white rounded-md text-sm font-medium hover:bg-blue-700 transition-colors flex items-center gap-2 shadow-sm"
                        title="Cetak Format Agenda Mengajar Guru (1 Lembar Per Hari)"
                    >
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <polyline points="6 9 6 2 18 2 18 9"></polyline>
                            <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"></path>
                            <rect x="6" y="14" width="12" height="8"></rect>
                        </svg>
                        Cetak Agenda
                    </button>

                    {/* Tombol Tambah Catatan Manual - sembunyikan untuk Supervisor (Pengawas & Kepsek) */}
                    {!isSupervisor && (
                        <button
                            onClick={() => { setEditingJurnal(null); setShowModal(true) }}
                            className="h-9 px-4 bg-black text-white rounded-md text-sm font-medium hover:bg-gray-800 transition-colors flex items-center gap-2 shadow-sm"
                        >
                            <svg width="13" height="13" viewBox="0 0 12 12" fill="none">
                                <path d="M6 2.5V9.5M2.5 6H9.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                            Tambah Agenda
                        </button>
                    )}
                </div>
            </div>

            {/* Information Card - Persis Header Format Gambar */}
            <div className="turbo-card p-4 sm:p-5 bg-gradient-to-r from-blue-50/60 to-white">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
                    <div className="space-y-1.5">
                        <div className="flex">
                            <span className="w-36 text-gray-500 font-medium">Nama Guru</span>
                            <span className="font-semibold text-gray-900">: {teacherName}</span>
                        </div>
                        <div className="flex">
                            <span className="w-36 text-gray-500 font-medium">Nama Sekolah</span>
                            <span className="font-semibold text-gray-900">: {schoolSettings?.namaSekolah || "SD Negeri 2 Nangerang"}</span>
                        </div>
                    </div>
                    <div className="space-y-1.5">
                        <div className="flex">
                            <span className="w-36 text-gray-500 font-medium">
                                {isModePAI ? "Mata Pelajaran" : "Kelas"}
                            </span>
                            <span className="font-semibold text-gray-900">
                                : {isModePAI ? subjectDisplayName : `${getKelasWord(currentKelas)} (${toRoman(currentKelas)})`}
                            </span>
                        </div>
                        <div className="flex">
                            <span className="w-36 text-gray-500 font-medium">
                                {isModePAI ? "Cakupan Mengajar" : "Total Siswa Aktif"}
                            </span>
                            <span className="font-semibold text-blue-700">
                                : {isModePAI ? "Lintas Kelas (I s.d. VI)" : `${totalSiswa} Siswa`}
                            </span>
                        </div>
                    </div>
                </div>
            </div>

            {/* TOOLBAR FILTER, MODE NAVIGASI & SINKRONISASI PRESENSI */}
            <div className="turbo-card p-3.5 space-y-3">
                <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
                    {/* Mode Toggle: Per Hari vs Bulanan */}
                    <div className="flex items-center gap-2">
                        <div className="inline-flex rounded-lg border border-gray-200 p-0.5 bg-gray-100 text-xs font-semibold">
                            <button
                                type="button"
                                onClick={() => setViewMode("HARIAN")}
                                className={`px-3 py-1.5 rounded-md transition-all flex items-center gap-1.5 ${viewMode === "HARIAN"
                                    ? "bg-white text-blue-700 shadow-xs font-bold"
                                    : "text-gray-600 hover:text-gray-900"
                                    }`}
                            >
                                <span>📅</span>
                                <span>Per Hari (Harian)</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => setViewMode("BULANAN")}
                                className={`px-3 py-1.5 rounded-md transition-all flex items-center gap-1.5 ${viewMode === "BULANAN"
                                    ? "bg-white text-blue-700 shadow-xs font-bold"
                                    : "text-gray-600 hover:text-gray-900"
                                    }`}
                            >
                                <span>🗓️</span>
                                <span>Semua Bulan</span>
                            </button>
                        </div>
                    </div>

                    {/* Navigasi Tanggal / Bulan */}
                    <div className="flex flex-wrap items-center gap-2">
                        {viewMode === "HARIAN" ? (
                            <div className="flex items-center gap-1.5 bg-gray-50 p-1 rounded-lg border border-gray-200">
                                <button
                                    type="button"
                                    onClick={() => handleShiftDate(-1)}
                                    className="w-8 h-8 flex items-center justify-center rounded bg-white hover:bg-gray-100 border border-gray-200 text-gray-700 font-bold transition-colors"
                                    title="Hari Sebelumnya"
                                >
                                    ◀
                                </button>
                                <input
                                    type="date"
                                    value={selectedDate}
                                    onChange={(e) => setSelectedDate(e.target.value)}
                                    className="h-8 px-2.5 bg-white border border-gray-300 rounded text-xs font-bold text-gray-900 outline-none focus:ring-1 focus:ring-blue-600"
                                />
                                <button
                                    type="button"
                                    onClick={() => handleShiftDate(1)}
                                    className="w-8 h-8 flex items-center justify-center rounded bg-white hover:bg-gray-100 border border-gray-200 text-gray-700 font-bold transition-colors"
                                    title="Hari Berikutnya"
                                >
                                    ▶
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setSelectedDate(getTodayYMD())}
                                    className="h-8 px-2.5 rounded bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200 text-xs font-semibold transition-colors"
                                >
                                    Hari Ini
                                </button>
                            </div>
                        ) : (
                            <div className="flex items-center gap-2">
                                <span className="text-xs font-semibold text-gray-600 uppercase tracking-wider">
                                    Bulan:
                                </span>
                                <div className="relative">
                                    <select
                                        value={filterMonth}
                                        onChange={(e) => setFilterMonth(e.target.value)}
                                        className="h-8.5 pl-3 pr-8 bg-white border border-[var(--border)] rounded-md text-xs font-bold text-[var(--foreground)] outline-none focus:ring-1 focus:ring-black cursor-pointer appearance-none shadow-sm"
                                    >
                                        <option value="ALL">Semua Bulan</option>
                                        {MONTH_NAMES.map((name, idx) => (
                                            <option key={idx} value={idx.toString()}>{name.toUpperCase()}</option>
                                        ))}
                                    </select>
                                    <div className="absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none text-[var(--accents-5)]">
                                        <svg width="8" height="5" viewBox="0 0 10 6" fill="none"><path d="M1 1L5 5L9 1" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
                                    </div>
                                </div>
                            </div>
                        )}

                        {/* Search Input */}
                        <div className="relative sm:w-56">
                            <input
                                type="text"
                                placeholder="Cari mapel / materi / nama absen..."
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                className="w-full h-8.5 pl-8 pr-3 bg-white border border-[var(--border)] rounded-md text-xs text-[var(--foreground)] outline-none focus:ring-1 focus:ring-black shadow-sm"
                            />
                            <svg className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--accents-4)]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <circle cx="11" cy="11" r="8"></circle>
                                <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
                            </svg>
                            {searchQuery && (
                                <button
                                    onClick={() => setSearchQuery("")}
                                    className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-[var(--accents-4)] hover:text-black"
                                >
                                    ✕
                                </button>
                            )}
                        </div>
                    </div>
                </div>

                {/* Sub-bar Tanggal & Sinkronisasi Presensi */}
                {viewMode === "HARIAN" && (
                    <div className="pt-2 border-t border-gray-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-gray-900 bg-blue-100 text-blue-900 px-2.5 py-1 rounded-md">
                                📌 {formatDateFull(selectedDate)}
                            </span>
                            <span className="text-gray-500 font-medium">
                                ({filteredJurnal.length} Pelajaran)
                            </span>

                            {/* Status Presensi & Tombol Sinkron */}
                            {!isModePAI && (
                                <div className="flex items-center gap-1.5 ml-1">
                                    {!isSupervisor && (
                                        <button
                                            type="button"
                                            onClick={handleSyncPresensi}
                                            disabled={syncing}
                                            className="px-2.5 py-1 rounded bg-emerald-50 text-emerald-800 border border-emerald-300 font-bold hover:bg-emerald-100 transition-colors flex items-center gap-1 shadow-2xs"
                                            title="Sinkronkan data kehadiran siswa dari modul Presensi / Daftar Hadir"
                                        >
                                            <span className={syncing ? "animate-spin" : ""}>🔄</span>
                                            <span>{syncing ? "Sinkronisasi..." : "Sinkron Presensi"}</span>
                                        </button>
                                    )}

                                    {dailyAttendanceSummary && (
                                        <span className="text-[11px] text-gray-600 bg-gray-100 px-2 py-0.5 rounded font-medium">
                                            Hadir: <strong className="text-emerald-700">{dailyAttendanceSummary.hadir}</strong> • Tdk Hadir: <strong className="text-red-700">{dailyAttendanceSummary.tdkHadir}</strong>
                                            {dailyAttendanceSummary.tdkHadir > 0 && ` (S: ${dailyAttendanceSummary.s}, I: ${dailyAttendanceSummary.i}, A: ${dailyAttendanceSummary.a})`}
                                        </span>
                                    )}
                                </div>
                            )}
                        </div>

                        {/* Quick Date Pills */}
                        {recordedDatesInMonth.length > 0 && (
                            <div className="flex items-center gap-1 overflow-x-auto max-w-full py-0.5">
                                <span className="text-[11px] text-gray-500 mr-1 font-medium whitespace-nowrap">Riwayat:</span>
                                {recordedDatesInMonth.map(dStr => {
                                    const dayNum = dStr.split("-")[2]
                                    const isCurrent = dStr === selectedDate
                                    return (
                                        <button
                                            key={dStr}
                                            type="button"
                                            onClick={() => setSelectedDate(dStr)}
                                            className={`px-2 py-0.5 rounded text-[11px] font-semibold whitespace-nowrap transition-colors ${isCurrent
                                                ? "bg-blue-600 text-white shadow-2xs"
                                                : "bg-gray-100 text-gray-700 hover:bg-gray-200"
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

            {/* TABEL AGENDA MENGAJAR GURU (PERSIS FORMAT GAMBAR DENGAN NAMA SISWA ABSEN) */}
            <div className="turbo-card overflow-hidden">
                <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left border-collapse">
                        <thead>
                            <tr className="bg-[#dae3f3] text-gray-900 border-b border-gray-300 font-bold text-center">
                                <th rowSpan={2} className="border border-gray-400 px-2.5 py-2.5 w-10">NO</th>
                                {viewMode !== "HARIAN" && (
                                    <th rowSpan={2} className="border border-gray-400 px-3 py-2.5 w-28">HARI/TGL</th>
                                )}
                                <th rowSpan={2} className="border border-gray-400 px-2.5 py-2.5 w-24">JAM PELAJARAN</th>
                                {isModePAI && (
                                    <th rowSpan={2} className="border border-gray-400 px-2 py-2.5 w-14">KELAS</th>
                                )}
                                <th rowSpan={2} className="border border-gray-400 px-3 py-2.5 text-left w-36">MATA PELAJARAN</th>
                                <th rowSpan={2} className="border border-gray-400 px-3 py-2.5 text-left min-w-[200px]">MATERI AJAR</th>
                                <th colSpan={3} className="border border-gray-400 px-2 py-1">KEHADIRAN SISWA</th>
                                <th rowSpan={2} className="border border-gray-400 px-2 py-2.5 w-16">JML HADIR</th>
                                <th rowSpan={2} className="border border-gray-400 px-2 py-2.5 w-16">JML TDK HADIR</th>
                                <th rowSpan={2} className="border border-gray-400 px-3 py-2.5 min-w-[160px] text-left">KET</th>
                                <th rowSpan={2} className="border border-gray-400 px-2 py-2.5 w-14">PARAF</th>
                                {!isSupervisor && (
                                    <th rowSpan={2} className="border border-gray-400 px-2 py-2.5 w-20 no-print">AKSI</th>
                                )}
                            </tr>
                            <tr className="bg-[#dae3f3] text-gray-900 border-b border-gray-300 font-bold text-center">
                                <th className="border border-gray-400 px-2 py-1 w-9 text-amber-900">S</th>
                                <th className="border border-gray-400 px-2 py-1 w-9 text-blue-900">I</th>
                                <th className="border border-gray-400 px-2 py-1 w-9 text-red-900">A</th>
                            </tr>
                        </thead>
                        <tbody>
                            {loading ? (
                                <tr>
                                    <td colSpan={(viewMode === "HARIAN" ? (isModePAI ? 13 : 12) : (isModePAI ? 14 : 13)) - (isSupervisor ? 1 : 0)} className="text-center py-10 text-gray-500">
                                        Memuat data agenda mengajar...
                                    </td>
                                </tr>
                            ) : filteredJurnal.length === 0 ? (
                                <tr>
                                    <td colSpan={(viewMode === "HARIAN" ? (isModePAI ? 13 : 12) : (isModePAI ? 14 : 13)) - (isSupervisor ? 1 : 0)} className="text-center py-12 text-gray-500">
                                        <div className="flex flex-col items-center justify-center max-w-md mx-auto">
                                            <span className="text-4xl mb-2">📋</span>
                                            <p className="font-semibold text-gray-900 text-sm">
                                                Belum ada agenda mengajar pada {viewMode === "HARIAN" ? formatDateFull(selectedDate) : "periode ini"}
                                            </p>
                                            <p className="text-xs text-gray-500 mt-1 mb-3 text-center">
                                                {isSupervisor
                                                    ? "Guru kelas belum menginput agenda mengajar pada tanggal ini."
                                                    : 'Klik tombol "Isi dari Jadwal" untuk memasukkan mata pelajaran hari ini beserta data absensi siswa secara otomatis.'}
                                            </p>
                                            {!isSupervisor && (
                                                <button
                                                    onClick={() => setShowAutoFillModal(true)}
                                                    className="px-4 py-2 bg-purple-600 text-white rounded-md text-xs font-semibold hover:bg-purple-700 transition-colors flex items-center gap-2 shadow-sm"
                                                >
                                                    <span>⚡</span>
                                                    <span>Isi Otomatis dari Jadwal Hari Ini</span>
                                                </button>
                                            )}
                                        </div>
                                    </td>
                                </tr>
                            ) : (
                                filteredJurnal.map((item, idx) => {
                                    const s = item.jmlSakit || 0
                                    const i = item.jmlIzin || 0
                                    const a = item.jmlAlpha || 0
                                    const tdkHadir = item.jmlTdkHadir !== undefined && item.jmlTdkHadir !== null ? item.jmlTdkHadir : (s + i + a)
                                    const hadir = item.jmlHadir !== undefined && item.jmlHadir !== null ? item.jmlHadir : Math.max(0, totalSiswa - tdkHadir)

                                    return (
                                        <tr key={item.id} className="hover:bg-blue-50/40 transition-colors align-top">
                                            <td className="border border-gray-300 px-2 py-2.5 text-center font-medium">
                                                {idx + 1}
                                            </td>
                                            {viewMode !== "HARIAN" && (
                                                <td className="border border-gray-300 px-3 py-2.5 text-center whitespace-nowrap font-medium text-gray-900">
                                                    {formatDateShort(item.tanggal)}
                                                </td>
                                            )}
                                            <td className="border border-gray-300 px-2 py-2.5 text-center font-semibold text-blue-900 whitespace-nowrap">
                                                {item.jamKe}
                                            </td>
                                            {isModePAI && (
                                                <td className="border border-gray-300 px-2 py-2.5 text-center font-bold text-gray-800">
                                                    {toRoman(item.kelas || currentKelas)}
                                                </td>
                                            )}
                                            {/* KOLOM MATA PELAJARAN */}
                                            <td className="border border-gray-300 px-3 py-2.5 font-bold text-gray-900 text-xs">
                                                {item.mapel}
                                            </td>
                                            {/* KOLOM MATERI AJAR */}
                                            <td className="border border-gray-300 px-3 py-2.5 text-gray-700 text-[11px] leading-relaxed">
                                                {item.materi}
                                            </td>
                                            {/* S / I / A */}
                                            <td className="border border-gray-300 px-2 py-2.5 text-center font-semibold text-amber-900">
                                                {s > 0 ? s : "-"}
                                            </td>
                                            <td className="border border-gray-300 px-2 py-2.5 text-center font-semibold text-blue-900">
                                                {i > 0 ? i : "-"}
                                            </td>
                                            <td className="border border-gray-300 px-2 py-2.5 text-center font-semibold text-red-900">
                                                {a > 0 ? a : "-"}
                                            </td>
                                            {/* JML HADIR & TDK HADIR */}
                                            <td className="border border-gray-300 px-2 py-2.5 text-center font-bold text-emerald-800">
                                                {hadir}
                                            </td>
                                            <td className="border border-gray-300 px-2 py-2.5 text-center font-bold text-red-700">
                                                {tdkHadir > 0 ? tdkHadir : "-"}
                                            </td>
                                            {/* KOLOM KET: BERISI NAMA SISWA SAKIT/IJIN/ALFA */}
                                            <td className="border border-gray-300 px-2.5 py-2.5 text-[11px]">
                                                {item.siswaAbsen ? (
                                                    <div>
                                                        <div className="text-red-900 font-semibold leading-snug">
                                                            {item.siswaAbsen}
                                                        </div>
                                                        {item.catatan && (
                                                            <div className="text-[10.5px] text-blue-800 bg-blue-50/70 rounded px-1.5 py-0.5 mt-1 border border-blue-100 italic">
                                                                💬 Refleksi: {item.catatan}
                                                            </div>
                                                        )}
                                                    </div>
                                                ) : item.catatan ? (
                                                    <div className="text-[10.5px] text-blue-800 bg-blue-50/70 rounded px-1.5 py-0.5 border border-blue-100 italic">
                                                        💬 Refleksi: {item.catatan}
                                                    </div>
                                                ) : (
                                                    <div className="text-center text-gray-400 font-normal">-</div>
                                                )}
                                            </td>
                                            {/* PARAF */}
                                            <td className="border border-gray-300 px-2 py-2.5 text-center">
                                                {isSupervisor ? (
                                                    <span className={`inline-block px-2 py-0.5 rounded text-[11px] font-bold ${item.paraf === "✓"
                                                        ? "bg-emerald-100 text-emerald-800"
                                                        : "bg-gray-100 text-gray-500"
                                                        }`}>
                                                        {item.paraf || "-"}
                                                    </span>
                                                ) : (
                                                    <button
                                                        type="button"
                                                        onClick={() => handleToggleParaf(item)}
                                                        title="Klik untuk ubah paraf guru"
                                                        className={`inline-block px-2 py-0.5 rounded text-[11px] font-bold transition-all ${item.paraf === "✓"
                                                            ? "bg-emerald-100 text-emerald-800 hover:bg-emerald-200"
                                                            : "bg-gray-100 text-gray-500 hover:bg-gray-200"
                                                            }`}
                                                    >
                                                        {item.paraf || "-"}
                                                    </button>
                                                )}
                                            </td>
                                            {/* ACTION */}
                                            {!isSupervisor && (
                                                <td className="border border-gray-300 px-2 py-2.5 text-center no-print whitespace-nowrap">
                                                    <button
                                                        onClick={() => { setEditingJurnal(item); setShowModal(true) }}
                                                        className="p-1 text-blue-600 hover:text-blue-900 rounded hover:bg-blue-50 mr-1"
                                                        title="Edit"
                                                    >
                                                        ✏️
                                                    </button>
                                                    <button
                                                        onClick={() => handleDelete(item.id)}
                                                        className="p-1 text-red-600 hover:text-red-900 rounded hover:bg-red-50"
                                                        title="Hapus"
                                                    >
                                                        🗑️
                                                    </button>
                                                </td>
                                            )}
                                        </tr>
                                    )
                                })
                            )}
                        </tbody>
                    </table>
                </div>
            </div>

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
                    onSave={() => { setShowModal(false); fetchJurnal() }}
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
                    onSuccess={() => { setShowAutoFillModal(false); fetchJurnal() }}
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
                    waliKelas={isModePAI ? { kelas: currentKelas, nama: teacherName, nip: myNip } : currentWali}
                    initialDate={selectedDate}
                    totalSiswa={totalSiswa}
                    onClose={() => setShowPrintModal(false)}
                />
            )}

            <ConfirmDialog
                open={pendingDeleteId !== null}
                title="Hapus Agenda Mengajar"
                message="Yakin ingin menghapus baris agenda mengajar ini? Tindakan ini tidak dapat dibatalkan."
                confirmLabel="Hapus"
                variant="danger"
                onConfirm={executeDelete}
                onCancel={() => setPendingDeleteId(null)}
            />
        </div>
    )
}

