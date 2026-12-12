"use client"

import { useState, useEffect, useCallback, useMemo, Fragment, useRef } from "react"
import { useSession } from "next-auth/react"
import toast from "react-hot-toast"
import {
    getAllMapelByKelas,
    getMapelForGuruMapel,
    getMapelShortLabel,
    isExclusiveMapel,
} from "@/lib/mapelConfig"
import { getDefaultAcademicYear } from "@/lib/academicYear"
import { useSchoolSettings } from "@/components/SchoolSettingsProvider"
import {
    PageHeader,
    SectionCard,
    StatCard,
    StatusBadge,
    Button,
    Modal,
    ConfirmDialog,
    SelectKelas,
    TableSkeleton,
} from "@/components/ui"

const PRESET_TIMES = [
    { jam: 0, waktu: "06.25 - 07.00" },
    { jam: 1, waktu: "07.00 - 07.35" },
    { jam: 2, waktu: "07.35 - 08.10" },
    { jam: 3, waktu: "08.10 - 08.45" },
    { jam: 4, waktu: "08.45 - 09.20" },
    // Istirahat 09.20 - 09.40
    { jam: 5, waktu: "09.40 - 10.15" },
    { jam: 6, waktu: "10.15 - 10.50" },
    { jam: 7, waktu: "10.50 - 11.25" },
    { jam: 8, waktu: "11.25 - 12.00" },
    { jam: 9, waktu: "12.00 - 12.35" },
]

const COMMON_ACTIVITIES = [
    "Upacara Bendera",
    "Literasi Pagi",
    "Senam Pagi",
    "P5",
    "Kaulinan Urang Lembur",
]

interface ScheduleItem {
    id: string
    kelas: number
    hari: string
    jamKe: number
    waktu: string
    mapel: string
    guru: string | null
    tahunAjaran?: string
    semester: number
}

const DAYS = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat"]
const INFO_GTK_TARGET_JP = 24

function buildTahunAjaranOptions(baseYear: string): string[] {
    const match = /^(\d{4})\/(\d{4})$/.exec((baseYear || "").trim())
    const fallbackStart = Number(getDefaultAcademicYear().split("/")[0]) || 2026
    const center = match ? Number(match[1]) : fallbackStart
    const set = new Set<string>([
        `${center - 1}/${center}`,
        `${center}/${center + 1}`,
        `${center + 1}/${center + 2}`,
    ])
    if (match) set.add(`${match[1]}/${match[2]}`)
    return Array.from(set).sort()
}

function getPreviousAcademicYear(ta: string): string | null {
    const match = /^(\d{4})\/(\d{4})$/.exec(ta.trim())
    if (!match) return null
    const start = Number(match[1])
    return `${start - 1}/${start}`
}

function formatNip(raw?: string | null): string {
    const trimmed = (raw || "").trim()
    if (!trimmed || trimmed === "-") return "NIP. -"
    return /^NIP\.?/i.test(trimmed) ? trimmed : `NIP. ${trimmed}`
}

function getSubjectCardStyle(mapel: string): string {
    const m = mapel.toLowerCase()
    if (m.includes("upacara")) return "bg-slate-100 text-slate-800 border-l-slate-500 border-slate-200"
    if (m.includes("indonesia")) return "bg-sky-50 text-sky-900 border-l-sky-600 border-sky-200"
    if (m.includes("ipas")) return "bg-teal-50 text-teal-900 border-l-teal-600 border-teal-200"
    if (m.includes("mtk") || m.includes("matematika")) return "bg-rose-50 text-rose-900 border-l-rose-600 border-rose-200"
    if (m.includes("pancasila")) return "bg-amber-50 text-amber-950 border-l-amber-500 border-amber-200"
    if (m.includes("seni") || m.includes("sbdp")) return "bg-pink-50 text-pink-900 border-l-pink-600 border-pink-200"
    if (m.includes("sunda")) return "bg-cyan-50 text-cyan-900 border-l-cyan-600 border-cyan-200"
    if (m.includes("pai") || m.includes("agama islam")) return "bg-emerald-50 text-emerald-900 border-l-emerald-600 border-emerald-200"
    if (m.includes("pjok") || m.includes("penjas") || m.includes("senam")) return "bg-orange-50 text-orange-900 border-l-orange-500 border-orange-200"
    if (m.includes("inggris")) return "bg-indigo-50 text-indigo-900 border-l-indigo-600 border-indigo-200"
    if (m.includes("p5")) return "bg-lime-50 text-lime-950 border-l-lime-600 border-lime-200"
    if (m.includes("kaulinan")) return "bg-yellow-50 text-yellow-950 border-l-yellow-500 border-yellow-200"
    if (m.includes("koding")) return "bg-violet-50 text-violet-900 border-l-violet-600 border-violet-200"
    if (m.includes("literasi")) return "bg-[var(--brand-soft)] text-[var(--brand-primary)] border-l-[var(--brand-primary)] border-[#c9ddea]"
    return "bg-white text-[var(--ink-primary)] border-l-slate-400 border-[var(--border-subtle)]"
}

function getExclusiveKey(mapel: string): string | null {
    const trimmed = mapel.trim()
    if (!trimmed) return null
    const lower = trimmed.toLowerCase()
    if (lower === "pai" || lower.includes("pai") || lower.includes("agama islam")) return "PAI"
    if (lower === "akpk" || lower.includes("akpk")) return "AKPK"
    if (isExclusiveMapel(trimmed)) return lower.toUpperCase()
    return null
}

export default function JadwalPage() {
    const { data: session } = useSession()
    const { settings: schoolSettings } = useSchoolSettings()
    const isAdmin = session?.user?.role === "admin"
    const isGuruMapel = session?.user?.role === "guru_mapel"
    const isPengawas = session?.user?.role === "pengawas"
    const isKepsek = session?.user?.role === "kepsek"
    const isGuru = session?.user?.role === "guru" || isGuruMapel
    const canSelectKelas = isAdmin || isGuruMapel || isPengawas || isKepsek
    const canSwitchOverview = isAdmin || isGuruMapel || isPengawas || isKepsek
    const isReadOnly = isPengawas || isKepsek
    const canEdit = !isReadOnly && (isAdmin || isGuru)
    const userKelas = session?.user?.kelas

    const guruMapelOwned = useMemo(() => {
        if (!isGuruMapel || !session?.user?.mapelDiampu) return []
        return getMapelForGuruMapel(session.user.mapelDiampu).map((m) => m.toLowerCase())
    }, [isGuruMapel, session?.user?.mapelDiampu])

    const canEditSlot = useCallback(
        (item?: ScheduleItem) => {
            if (!canEdit) return false
            if (!isGuruMapel) return true
            if (!item) return true
            const lower = item.mapel.toLowerCase()
            return guruMapelOwned.some((owned) => lower.includes(owned) || owned.includes(lower))
        },
        [canEdit, isGuruMapel, guruMapelOwned]
    )

    const [viewMode, setViewMode] = useState<"class" | "overview">("class")
    const [kelas, setKelas] = useState<number>(userKelas || 1)
    const [semester, setSemester] = useState<number>(1)
    const [tahunAjaran, setTahunAjaran] = useState<string>(
        schoolSettings.tahunAjaran || getDefaultAcademicYear()
    )
    const [selectedGuru, setSelectedGuru] = useState<string>("ALL")
    const [customMapelNames, setCustomMapelNames] = useState<string[]>([])
    const [copying, setCopying] = useState(false)
    const [saving, setSaving] = useState(false)
    const [deleting, setDeleting] = useState(false)
    const [exporting, setExporting] = useState(false)
    const [waliInfo, setWaliInfo] = useState<{ nama: string; nip: string } | null>(null)
    const initializedSettingsRef = useRef(false)

    const tahunAjaranOptions = useMemo(
        () => buildTahunAjaranOptions(schoolSettings.tahunAjaran || tahunAjaran),
        [schoolSettings.tahunAjaran, tahunAjaran]
    )

    useEffect(() => {
        fetch("/api/settings/wali-kelas")
            .then((res) => (res.ok ? res.json() : []))
            .then((list: Array<{ kelas: number; nama: string; nip: string }>) => {
                if (Array.isArray(list)) {
                    const found = list.find((w) => w.kelas === kelas)
                    setWaliInfo(found ? { nama: found.nama, nip: found.nip } : null)
                }
            })
            .catch(() => {})
    }, [kelas])

    // Load active semester & tahunAjaran from master settings once
    useEffect(() => {
        if (initializedSettingsRef.current) return
        initializedSettingsRef.current = true
        fetch("/api/settings/school")
            .then((res) => (res.ok ? res.json() : null))
            .then((data) => {
                if (data?.semesterAktif) {
                    setSemester(Number(data.semesterAktif))
                }
                if (data?.tahunAjaran) {
                    setTahunAjaran(String(data.tahunAjaran))
                }
            })
            .catch(() => {})
    }, [])

    // Lock kelas untuk wali kelas biasa; izinkan admin, pengawas, kepsek, guru_mapel pilih kelas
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
        if (userKelas) {
            setKelas(userKelas)
        }
    }, [canSelectKelas, userKelas])

    const [schedule, setSchedule] = useState<ScheduleItem[]>([])
    const [overviewSchedule, setOverviewSchedule] = useState<ScheduleItem[]>([])
    const [loading, setLoading] = useState(true)
    const [isModalOpen, setIsModalOpen] = useState(false)
    const [editingItem, setEditingItem] = useState<Partial<ScheduleItem> | null>(null)
    const [conflictError, setConflictError] = useState<string | null>(null)
    const [forceOverride, setForceOverride] = useState(false)

    // Delete & Copy confirmation
    const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false)
    const [itemToDelete, setItemToDelete] = useState<string | null>(null)
    const [pendingCopyConfig, setPendingCopyConfig] = useState<{
        fromSemester: number
        fromTahunAjaran: string
        label: string
    } | null>(null)

    const activeModalKelas = editingItem?.kelas || kelas

    // Load custom subject names for datalist autocomplete
    useEffect(() => {
        fetch(`/api/settings/mapel?kelas=${activeModalKelas}`)
            .then((res) => (res.ok ? res.json() : []))
            .then((items: Array<{ code: string; name: string }>) => {
                if (Array.isArray(items)) {
                    setCustomMapelNames(items.map((i) => i.name).filter(Boolean))
                }
            })
            .catch(() => {})
    }, [activeModalKelas])

    const mapelDatalistOptions = useMemo(() => {
        const set = new Set<string>()
        for (const m of getAllMapelByKelas(activeModalKelas)) set.add(m)
        for (const m of customMapelNames) set.add(m)
        for (const act of COMMON_ACTIVITIES) set.add(act)
        return Array.from(set)
    }, [activeModalKelas, customMapelNames])

    const fetchSchedule = useCallback(
        async (signal?: AbortSignal) => {
            try {
                setLoading(true)
                const taParam = encodeURIComponent(tahunAjaran)
                if (viewMode === "overview" && canSwitchOverview) {
                    const url = isGuruMapel
                        ? `/api/jadwal?mode=my-schedule&tahunAjaran=${taParam}&semester=${semester}`
                        : `/api/jadwal?scope=all&tahunAjaran=${taParam}&semester=${semester}`
                    const res = await fetch(url, { signal })
                    if (signal?.aborted) return
                    if (res.ok) {
                        const data = await res.json()
                        if (!signal?.aborted) {
                            setOverviewSchedule(Array.isArray(data) ? data : [])
                        }
                    } else {
                        setOverviewSchedule([])
                        toast.error("Gagal memuat jadwal lintas kelas")
                    }
                } else {
                    const res = await fetch(
                        `/api/jadwal?kelas=${kelas}&semester=${semester}&tahunAjaran=${taParam}`,
                        { signal }
                    )
                    if (signal?.aborted) return
                    if (res.ok) {
                        const data = await res.json()
                        if (!signal?.aborted) setSchedule(Array.isArray(data) ? data : [])
                    } else {
                        setSchedule([])
                        toast.error("Gagal memuat jadwal")
                    }
                }
            } catch (err) {
                if (err instanceof DOMException && err.name === "AbortError") return
                toast.error("Gagal memuat jadwal")
            } finally {
                if (!signal?.aborted) setLoading(false)
            }
        },
        [kelas, semester, tahunAjaran, viewMode, canSwitchOverview, isGuruMapel]
    )

    useEffect(() => {
        if (viewMode === "class" && !kelas) return
        const controller = new AbortController()
        fetchSchedule(controller.signal)
        return () => controller.abort()
    }, [fetchSchedule, kelas, viewMode])

    const scheduleMap = useMemo(() => {
        const map = new Map<string, ScheduleItem>()
        for (const item of schedule) {
            map.set(`${item.hari}-${item.jamKe}`, item)
        }
        return map
    }, [schedule])

    const getScheduleItem = (day: string, jam: number) => scheduleMap.get(`${day}-${jam}`)

    const getTimeForRow = (jam: number, list: ScheduleItem[] = schedule) => {
        const item = list.find((s) => s.jamKe === jam && s.waktu?.trim())
        if (item?.waktu?.trim()) return item.waktu.trim()
        const preset = PRESET_TIMES.find((p) => p.jam === jam)
        return preset ? preset.waktu : ""
    }

    // Distinct teachers in overviewSchedule for Admin/Kepsek/Pengawas filter
    const availableGuruList = useMemo(() => {
        const set = new Set<string>()
        for (const item of overviewSchedule) {
            if (item.guru && item.guru.trim()) {
                set.add(item.guru.trim())
            }
        }
        return Array.from(set).sort((a, b) => a.localeCompare(b, "id"))
    }, [overviewSchedule])

    // Reset teacher filter if selected teacher no longer exists in loaded year/semester
    useEffect(() => {
        if (selectedGuru !== "ALL" && !availableGuruList.includes(selectedGuru)) {
            setSelectedGuru("ALL")
        }
    }, [availableGuruList, selectedGuru])

    const filteredOverviewSchedule = useMemo(() => {
        if (isGuruMapel || selectedGuru === "ALL") return overviewSchedule
        const target = selectedGuru.toLowerCase()
        return overviewSchedule.filter(
            (slot) => slot.guru && slot.guru.trim().toLowerCase() === target
        )
    }, [overviewSchedule, isGuruMapel, selectedGuru])

    const overviewMatrixMap = useMemo(() => {
        const map = new Map<string, ScheduleItem[]>()
        for (const item of filteredOverviewSchedule) {
            const key = `${item.hari}-${item.jamKe}`
            const existing = map.get(key)
            if (existing) {
                existing.push(item)
            } else {
                map.set(key, [item])
            }
        }
        for (const list of map.values()) {
            list.sort((a, b) => a.kelas - b.kelas)
        }
        return map
    }, [filteredOverviewSchedule])

    // Detect cross-class conflicts inside overview matrix (same guru or same exclusive mapel at same day+jam)
    const overviewConflictKeys = useMemo(() => {
        const conflicted = new Set<string>()
        for (const [key, items] of overviewMatrixMap.entries()) {
            if (items.length < 2) continue
            const seenGuru = new Set<string>()
            const seenExclusive = new Set<string>()
            for (const item of items) {
                const g = item.guru?.trim().toLowerCase()
                if (g) {
                    if (seenGuru.has(g)) conflicted.add(key)
                    seenGuru.add(g)
                }
                const ex = getExclusiveKey(item.mapel)
                if (ex) {
                    if (seenExclusive.has(ex)) conflicted.add(key)
                    seenExclusive.add(ex)
                }
            }
        }
        return conflicted
    }, [overviewMatrixMap])

    // Kalkulator Beban JP / Minggu — Class View
    const classJpSummary = useMemo(() => {
        const counts = new Map<string, number>()
        for (const item of schedule) {
            const name = item.mapel.trim()
            counts.set(name, (counts.get(name) || 0) + 1)
        }
        const breakdown = Array.from(counts.entries())
            .map(([mapel, jp]) => ({
                mapel,
                shortLabel: getMapelShortLabel(mapel),
                jp,
            }))
            .sort((a, b) => b.jp - a.jp || a.mapel.localeCompare(b.mapel, "id"))
        return {
            totalJp: schedule.length,
            breakdown,
        }
    }, [schedule])

    // Kalkulator Beban JP / Minggu — Overview / Teacher View
    const teacherJpSummary = useMemo(() => {
        const byClass = new Map<number, number>()
        const byMapel = new Map<string, number>()
        const uniqueGurus = new Set<string>()
        for (const item of filteredOverviewSchedule) {
            byClass.set(item.kelas, (byClass.get(item.kelas) || 0) + 1)
            const m = item.mapel.trim()
            byMapel.set(m, (byMapel.get(m) || 0) + 1)
            if (item.guru?.trim()) uniqueGurus.add(item.guru.trim())
        }
        const classBreakdown = Array.from(byClass.entries())
            .sort((a, b) => a[0] - b[0])
            .map(([kls, jp]) => ({ kelas: kls, jp }))
        const mapelBreakdown = Array.from(byMapel.entries())
            .map(([mapel, jp]) => ({ mapel, shortLabel: getMapelShortLabel(mapel), jp }))
            .sort((a, b) => b.jp - a.jp)

        const totalJp = filteredOverviewSchedule.length
        const isSingleTeacherScope = isGuruMapel || selectedGuru !== "ALL"
        const shortfall = Math.max(0, INFO_GTK_TARGET_JP - totalJp)
        return {
            totalJp,
            classBreakdown,
            mapelBreakdown,
            uniqueGuruCount: uniqueGurus.size,
            isSingleTeacherScope,
            meetsBenchmark: totalJp >= INFO_GTK_TARGET_JP,
            shortfall,
            conflictSlotCount: overviewConflictKeys.size,
        }
    }, [filteredOverviewSchedule, isGuruMapel, selectedGuru, overviewConflictKeys])

    const closeModal = () => {
        setIsModalOpen(false)
        setEditingItem(null)
        setConflictError(null)
        setForceOverride(false)
    }

    const handleCellClick = (day: string, jam: number) => {
        const existing = getScheduleItem(day, jam)
        if (!canEditSlot(existing)) return

        setConflictError(null)
        setForceOverride(false)
        if (existing) {
            setEditingItem(existing)
        } else {
            const existingTime = getTimeForRow(jam)
            setEditingItem({
                kelas,
                hari: day,
                jamKe: jam,
                waktu: existingTime,
                mapel:
                    isGuruMapel && session?.user?.mapelDiampu
                        ? getMapelForGuruMapel(session.user.mapelDiampu)[0] || ""
                        : "",
                guru: isGuruMapel ? session?.user?.name || "" : "",
                tahunAjaran,
                semester,
            })
        }
        setIsModalOpen(true)
    }

    const handleOverviewItemClick = (item: ScheduleItem) => {
        if (!canEditSlot(item)) return
        setConflictError(null)
        setForceOverride(false)
        setEditingItem(item)
        setIsModalOpen(true)
    }

    const handleSave = async (e: React.FormEvent) => {
        e.preventDefault()
        if (!canEdit || !editingItem || saving) return
        if (!editingItem.mapel?.trim()) {
            toast.error("Mata pelajaran wajib diisi")
            return
        }

        setSaving(true)
        setConflictError(null)
        try {
            const targetKelas = editingItem.kelas || kelas
            const payload = {
                ...editingItem,
                mapel: editingItem.mapel.trim(),
                waktu: editingItem.waktu?.trim() || "",
                guru: editingItem.guru?.trim() || null,
                kelas: targetKelas,
                tahunAjaran,
                semester,
                force: isAdmin && forceOverride ? true : undefined,
            }

            const res = await fetch("/api/jadwal", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload),
            })

            if (res.ok) {
                toast.success("Jadwal berhasil disimpan")
                closeModal()
                fetchSchedule()
            } else {
                const err = await res.json().catch(() => null)
                const msg = err?.error || "Gagal menyimpan jadwal"
                if (res.status === 409) {
                    setConflictError(msg)
                }
                toast.error(msg)
            }
        } catch {
            toast.error("Terjadi kesalahan")
        } finally {
            setSaving(false)
        }
    }

    const handleDelete = async () => {
        if (!canEdit || !itemToDelete || deleting) return
        setDeleting(true)
        try {
            const res = await fetch(`/api/jadwal?id=${itemToDelete}`, { method: "DELETE" })
            if (res.ok) {
                toast.success("Jadwal dihapus")
                setIsDeleteModalOpen(false)
                closeModal()
                setItemToDelete(null)
                fetchSchedule()
            } else {
                const err = await res.json().catch(() => null)
                toast.error(err?.error || "Gagal menghapus jadwal")
            }
        } catch {
            toast.error("Terjadi kesalahan")
        } finally {
            setDeleting(false)
        }
    }

    const promptDelete = (id: string) => {
        if (!canEdit) return
        setItemToDelete(id)
        setIsDeleteModalOpen(true)
    }

    const executeCopySchedule = async () => {
        if (!pendingCopyConfig || copying) return
        try {
            setCopying(true)
            const res = await fetch("/api/jadwal", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    action: "copy",
                    fromSemester: pendingCopyConfig.fromSemester,
                    toSemester: semester,
                    fromTahunAjaran: pendingCopyConfig.fromTahunAjaran,
                    toTahunAjaran: tahunAjaran,
                    kelas,
                }),
            })
            const data = await res.json().catch(() => ({}))
            if (res.ok) {
                toast.success(data.message || "Jadwal berhasil disalin")
                setPendingCopyConfig(null)
                fetchSchedule()
            } else {
                toast.error(data.error || "Gagal menyalin jadwal")
            }
        } catch {
            toast.error("Terjadi kesalahan saat menyalin jadwal")
        } finally {
            setCopying(false)
        }
    }

    const handleExport = async () => {
        if (exporting) return
        setExporting(true)
        try {
            const res = await fetch(
                `/api/jadwal/export?kelas=${kelas}&semester=${semester}&tahunAjaran=${encodeURIComponent(tahunAjaran)}`
            )
            if (!res.ok) {
                const err = await res.json().catch(() => null)
                toast.error(err?.error || "Gagal mengekspor jadwal pelajaran")
                return
            }
            const blob = await res.blob()
            const url = window.URL.createObjectURL(blob)
            const a = document.createElement("a")
            a.href = url
            a.download = `Jadwal_Pelajaran_Kelas_${kelas}_${tahunAjaran.replace(/\//g, "-")}_Semester_${semester}.xlsx`
            document.body.appendChild(a)
            a.click()
            window.URL.revokeObjectURL(url)
            document.body.removeChild(a)
            toast.success("Jadwal Excel berhasil diunduh!")
        } catch {
            toast.error("Terjadi kesalahan saat mengekspor jadwal")
        } finally {
            setExporting(false)
        }
    }

    const prevAcademicYear = getPreviousAcademicYear(tahunAjaran)
    const todayPrintDate = new Date().toLocaleDateString("id-ID", {
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "Asia/Jakarta",
    })

    const isOverview = viewMode === "overview" && canSwitchOverview

    return (
        <div className="space-y-6">
            {/* Print-Only Formal School Header */}
            <div className="hidden print:block text-center border-b-2 border-slate-900 pb-3 mb-4">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
                    Pemerintah Kabupaten {schoolSettings.kabupaten || "Purwakarta"} — Dinas Pendidikan
                </p>
                <h1 className="text-base font-bold uppercase tracking-wide text-slate-900">
                    {schoolSettings.namaSekolah}
                </h1>
                {schoolSettings.alamatSekolah && (
                    <p className="text-xs text-slate-700">{schoolSettings.alamatSekolah}</p>
                )}
                <h2 className="text-sm font-bold uppercase mt-2 text-slate-900">
                    {isOverview
                        ? isGuruMapel
                            ? `Jadwal Mengajar ${session?.user?.name || "Guru Mapel"} — Semester ${semester}`
                            : selectedGuru !== "ALL"
                                ? `Jadwal Mengajar ${selectedGuru} — Semester ${semester}`
                                : `Jadwal Lintas Kelas (Kelas 1–6) — Semester ${semester}`
                        : `Jadwal Pelajaran Kelas ${kelas} — Semester ${semester}`}
                </h2>
                <p className="text-xs text-slate-700 mt-0.5">Tahun Pelajaran {tahunAjaran}</p>
            </div>

            <div className="no-print">
                <PageHeader
                    eyebrow="Penjadwalan KBM"
                    title={
                        isOverview
                            ? isGuruMapel
                                ? "Jadwal Mengajar Saya"
                                : "Jadwal Lintas Kelas"
                            : `Jadwal Pelajaran Kelas ${kelas}`
                    }
                    description={
                        isOverview
                            ? isGuruMapel
                                ? "Rekap jadwal mengajar lintas kelas (1–6) beserta beban jam pelajaran mingguan"
                                : "Pantau jadwal guru lintas kelas (1–6), cek beban JP, dan deteksi bentrok jadwal"
                            : isReadOnly
                                ? "Pemantauan jadwal mata pelajaran mingguan (Senin – Jumat)"
                                : "Klik slot mana saja pada matriks jadwal untuk menambah atau mengubah mata pelajaran"
                    }
                    badge={
                        <div className="flex flex-wrap items-center gap-1.5">
                            <StatusBadge tone="brand" dot>
                                TP {tahunAjaran} • Sem {semester}
                            </StatusBadge>
                            {!loading && (
                                <StatusBadge tone="neutral">
                                    {isOverview
                                        ? `${filteredOverviewSchedule.length} JP terjadwal`
                                        : `${schedule.length} slot terisi`}
                                </StatusBadge>
                            )}
                            {isReadOnly && (
                                <StatusBadge tone="purple" dot>
                                    Mode Supervisi
                                </StatusBadge>
                            )}
                        </div>
                    }
                    actions={
                        <div className="flex flex-wrap items-center gap-2">
                            {/* View Switcher for guru_mapel, admin, kepsek, pengawas */}
                            {canSwitchOverview && (
                                <div
                                    role="tablist"
                                    aria-label="Mode tampilan jadwal"
                                    className="inline-flex rounded-[10px] border border-[var(--border-strong)] bg-white p-0.5 shadow-2xs"
                                >
                                    <button
                                        type="button"
                                        role="tab"
                                        aria-selected={viewMode === "class"}
                                        onClick={() => setViewMode("class")}
                                        className={`px-3 py-1.5 rounded-[8px] text-xs font-semibold transition-colors cursor-pointer ${
                                            viewMode === "class"
                                                ? "bg-[var(--brand-primary)] text-white shadow-2xs"
                                                : "text-[var(--ink-secondary)] hover:bg-slate-100"
                                        }`}
                                    >
                                        Jadwal Per Kelas
                                    </button>
                                    <button
                                        type="button"
                                        role="tab"
                                        aria-selected={viewMode === "overview"}
                                        onClick={() => setViewMode("overview")}
                                        className={`px-3 py-1.5 rounded-[8px] text-xs font-semibold transition-colors cursor-pointer ${
                                            viewMode === "overview"
                                                ? "bg-[var(--brand-primary)] text-white shadow-2xs"
                                                : "text-[var(--ink-secondary)] hover:bg-slate-100"
                                        }`}
                                    >
                                        {isGuruMapel ? "Jadwal Saya" : "Jadwal Lintas Kelas"}
                                    </button>
                                </div>
                            )}

                            {/* Tahun Ajaran Selector */}
                            <div className="inline-flex items-center gap-2 bg-white px-3 py-1.5 rounded-[10px] border border-[var(--border-strong)] shadow-2xs">
                                <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                                    TP
                                </span>
                                <select
                                    aria-label="Pilih tahun ajaran"
                                    value={tahunAjaran}
                                    onChange={(e) => setTahunAjaran(e.target.value)}
                                    className="bg-transparent text-xs font-mono font-bold text-[var(--ink-primary)] outline-none cursor-pointer"
                                >
                                    {tahunAjaranOptions.map((ta) => (
                                        <option key={ta} value={ta}>
                                            {ta}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            {!isOverview && (
                                <SelectKelas
                                    value={kelas}
                                    onChange={setKelas}
                                    disabled={!canSelectKelas}
                                    label=""
                                />
                            )}

                            {/* Teacher Filter in Cross-Class Overview for Admin/Kepsek/Pengawas */}
                            {isOverview && !isGuruMapel && (
                                <div className="inline-flex items-center gap-2 bg-white px-3 py-1.5 rounded-[10px] border border-[var(--border-strong)] shadow-2xs">
                                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                                        Guru
                                    </span>
                                    <select
                                        aria-label="Filter guru pengampu"
                                        value={selectedGuru}
                                        onChange={(e) => setSelectedGuru(e.target.value)}
                                        className="bg-transparent text-xs font-semibold text-[var(--ink-primary)] outline-none cursor-pointer max-w-[180px]"
                                    >
                                        <option value="ALL">Semua Guru ({availableGuruList.length})</option>
                                        {availableGuruList.map((g) => (
                                            <option key={g} value={g}>
                                                {g}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            )}

                            {/* Semester Switcher */}
                            <div
                                role="tablist"
                                aria-label="Pilih semester"
                                className="inline-flex rounded-[10px] border border-[var(--border-strong)] bg-white p-0.5 shadow-2xs"
                            >
                                <button
                                    type="button"
                                    role="tab"
                                    aria-selected={semester === 1}
                                    onClick={() => setSemester(1)}
                                    className={`px-3 py-1.5 rounded-[8px] text-xs font-semibold transition-colors cursor-pointer ${
                                        semester === 1
                                            ? "bg-[var(--brand-primary)] text-white shadow-2xs"
                                            : "text-[var(--ink-secondary)] hover:bg-slate-100"
                                    }`}
                                >
                                    Semester 1
                                </button>
                                <button
                                    type="button"
                                    role="tab"
                                    aria-selected={semester === 2}
                                    onClick={() => setSemester(2)}
                                    className={`px-3 py-1.5 rounded-[8px] text-xs font-semibold transition-colors cursor-pointer ${
                                        semester === 2
                                            ? "bg-[var(--brand-primary)] text-white shadow-2xs"
                                            : "text-[var(--ink-secondary)] hover:bg-slate-100"
                                    }`}
                                >
                                    Semester 2
                                </button>
                            </div>

                            <Button
                                variant="outline"
                                onClick={() => window.print()}
                                icon={
                                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                        <polyline points="6 9 6 2 18 2 18 9" />
                                        <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
                                        <rect x="6" y="14" width="12" height="8" />
                                    </svg>
                                }
                            >
                                Cetak Jadwal
                            </Button>

                            {!isOverview && (
                                <Button
                                    variant="success"
                                    loading={exporting}
                                    onClick={handleExport}
                                    icon={
                                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                                            <polyline points="7 10 12 15 17 10" />
                                            <line x1="12" y1="15" x2="12" y2="3" />
                                        </svg>
                                    }
                                >
                                    {exporting ? "Mengekspor..." : "Export Excel"}
                                </Button>
                            )}
                        </div>
                    }
                />
            </div>

            {/* Kalkulator Beban JP / Minggu Summary Strip */}
            {!loading && !isOverview && (
                <div className="no-print surface-card p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="flex items-center gap-3 shrink-0">
                        <div className="w-10 h-10 rounded-[11px] bg-[var(--brand-soft)] text-[var(--brand-primary)] flex items-center justify-center font-mono font-bold text-sm">
                            JP
                        </div>
                        <div>
                            <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                                Beban JP / Minggu — Kelas {kelas}
                            </p>
                            <p className="text-lg font-display font-bold text-[var(--ink-primary)] tabular-nums">
                                {classJpSummary.totalJp} JP
                                <span className="text-xs font-normal text-[var(--ink-muted)] ml-1.5">
                                    ({classJpSummary.breakdown.length} mata pelajaran)
                                </span>
                            </p>
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                        {classJpSummary.breakdown.length > 0 ? (
                            classJpSummary.breakdown.map((b) => (
                                <span
                                    key={b.mapel}
                                    title={`${b.mapel}: ${b.jp} JP / minggu`}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-100 text-[var(--ink-primary)] border border-[var(--border-subtle)]"
                                >
                                    <span>{b.shortLabel}:</span>
                                    <span className="font-mono font-bold text-[var(--brand-primary)] tabular-nums">
                                        {b.jp} JP
                                    </span>
                                </span>
                            ))
                        ) : (
                            <span className="text-xs text-[var(--ink-muted)] italic">
                                Belum ada mata pelajaran terjadwal pada semester ini.
                            </span>
                        )}
                    </div>
                </div>
            )}

            {/* Kalkulator Beban JP / Minggu — Cross-Class / Teacher View */}
            {!loading && isOverview && (
                <div className="no-print space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <StatCard
                            label={
                                teacherJpSummary.isSingleTeacherScope
                                    ? "Beban Mengajar / Minggu"
                                    : "Total Slot Lintas Kelas"
                            }
                            value={`${teacherJpSummary.totalJp} JP`}
                            hint={
                                teacherJpSummary.isSingleTeacherScope
                                    ? `Target sertifikasi Info GTK: ${INFO_GTK_TARGET_JP} JP/minggu`
                                    : `${teacherJpSummary.uniqueGuruCount} guru tercatat • TP ${tahunAjaran}`
                            }
                            tone={
                                teacherJpSummary.isSingleTeacherScope
                                    ? teacherJpSummary.meetsBenchmark
                                        ? "success"
                                        : "warning"
                                    : "brand"
                            }
                            badge={
                                teacherJpSummary.isSingleTeacherScope ? (
                                    <StatusBadge
                                        tone={teacherJpSummary.meetsBenchmark ? "success" : "warning"}
                                        dot
                                        size="xs"
                                    >
                                        {teacherJpSummary.meetsBenchmark
                                            ? "Memenuhi 24 JP"
                                            : `Kurang ${teacherJpSummary.shortfall} JP dari target 24 JP`}
                                    </StatusBadge>
                                ) : undefined
                            }
                        />
                        <StatCard
                            label="Sebaran Kelas"
                            value={`${teacherJpSummary.classBreakdown.length} Kelas`}
                            hint={
                                teacherJpSummary.classBreakdown.length > 0
                                    ? teacherJpSummary.classBreakdown
                                          .map((c) => `Kls ${c.kelas}: ${c.jp} JP`)
                                          .join(" • ")
                                    : "Belum ada jadwal terdaftar"
                            }
                            tone="brand"
                        />
                        <StatCard
                            label="Status Bentrok Jadwal"
                            value={
                                teacherJpSummary.conflictSlotCount === 0
                                    ? "Aman (0)"
                                    : `${teacherJpSummary.conflictSlotCount} Slot Bentrok`
                            }
                            hint={
                                teacherJpSummary.conflictSlotCount === 0
                                    ? "Tidak ada guru/mapel eksklusif yang bertabrakan jam"
                                    : "Periksa sel bertanda merah pada matriks di bawah"
                            }
                            tone={teacherJpSummary.conflictSlotCount === 0 ? "success" : "danger"}
                        />
                    </div>

                    {teacherJpSummary.mapelBreakdown.length > 0 && (
                        <div className="surface-card px-4 py-3 flex flex-wrap items-center gap-2">
                            <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--ink-muted)] mr-1">
                                Rincian JP per Mapel:
                            </span>
                            {teacherJpSummary.mapelBreakdown.map((b) => (
                                <span
                                    key={b.mapel}
                                    title={`${b.mapel}: ${b.jp} JP / minggu`}
                                    className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-[var(--ink-primary)] border border-[var(--border-subtle)]"
                                >
                                    <span>{b.shortLabel}:</span>
                                    <span className="font-mono font-bold text-[var(--brand-primary)] tabular-nums">
                                        {b.jp} JP
                                    </span>
                                </span>
                            ))}
                        </div>
                    )}
                </div>
            )}

            {/* Empty Semester Notification & Copy Action (Class View) */}
            {!isOverview && schedule.length === 0 && !loading && (
                <div className="no-print p-4 rounded-[14px] bg-amber-50/80 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-amber-950 text-sm">
                    <div className="flex items-start gap-2.5">
                        <svg className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                        </svg>
                        <span>
                            Belum ada jadwal pelajaran untuk{" "}
                            <strong>
                                Kelas {kelas} – TP {tahunAjaran} Semester {semester}
                            </strong>
                            . Klik slot kosong di tabel atau salin dari semester/tahun ajaran lain.
                        </span>
                    </div>
                    {canEdit && !isGuruMapel && (
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <Button
                                variant="secondary"
                                size="sm"
                                loading={copying}
                                onClick={() => {
                                    const fromSem = semester === 1 ? 2 : 1
                                    setPendingCopyConfig({
                                        fromSemester: fromSem,
                                        fromTahunAjaran: tahunAjaran,
                                        label: `TP ${tahunAjaran} Semester ${fromSem}`,
                                    })
                                }}
                            >
                                {copying
                                    ? "Menyalin..."
                                    : `Salin dari Semester ${semester === 1 ? 2 : 1}`}
                            </Button>
                            {prevAcademicYear && (
                                <Button
                                    variant="outline"
                                    size="sm"
                                    loading={copying}
                                    onClick={() =>
                                        setPendingCopyConfig({
                                            fromSemester: semester,
                                            fromTahunAjaran: prevAcademicYear,
                                            label: `TP ${prevAcademicYear} Semester ${semester}`,
                                        })
                                    }
                                >
                                    Salin dari TP {prevAcademicYear}
                                </Button>
                            )}
                        </div>
                    )}
                </div>
            )}

            {/* Schedule Matrix — Class View */}
            {!isOverview ? (
                <SectionCard
                    title={`Matriks Jadwal Mingguan — Kelas ${kelas} (TP ${tahunAjaran} • Semester ${semester})`}
                    description={
                        canEdit
                            ? "Klik sel untuk mengisi atau menyunting jadwal; jam istirahat pukul 09.20 – 09.40 WIB"
                            : "Tampilan baca-saja jadwal KBM mingguan"
                    }
                    noPadding
                >
                    {loading ? (
                        <div className="p-4">
                            <TableSkeleton rows={9} cols={7} />
                        </div>
                    ) : (
                        <div className="overflow-x-auto print-expand">
                            <table className="w-full text-sm border-collapse">
                                <thead>
                                    <tr className="bg-slate-50 border-b border-[var(--border-subtle)]">
                                        <th className="sticky left-0 z-20 bg-slate-50 border-r border-[var(--border-subtle)] px-2.5 py-3 font-bold text-[11px] uppercase tracking-wider text-[var(--ink-muted)] w-12 min-w-[48px] text-center print:static">
                                            Jam
                                        </th>
                                        <th className="sticky left-12 z-20 bg-slate-50 border-r border-[var(--border-subtle)] px-3 py-3 font-bold text-[11px] uppercase tracking-wider text-[var(--ink-muted)] w-28 min-w-[112px] text-center shadow-[2px_0_4px_-2px_rgba(15,23,42,0.08)] print:static print:shadow-none">
                                            Waktu
                                        </th>
                                        {DAYS.map((day) => (
                                            <th
                                                key={day}
                                                className="border-r last:border-r-0 border-[var(--border-subtle)] px-3 py-3 font-display font-bold text-[var(--ink-primary)] text-center min-w-[140px] text-sm"
                                            >
                                                {day}
                                            </th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-[var(--border-subtle)] bg-white">
                                    {PRESET_TIMES.map((row) => {
                                        const rowWaktuDisplay = getTimeForRow(row.jam) || row.waktu
                                        return (
                                            <Fragment key={row.jam}>
                                                {row.jam === 5 && (
                                                    <tr className="bg-slate-100/90">
                                                        <td
                                                            className="sticky left-0 z-[5] bg-slate-100 border-r border-[var(--border-subtle)] px-2 py-2 text-center font-mono text-xs font-bold tabular-nums text-[var(--ink-secondary)] shadow-[2px_0_4px_-2px_rgba(15,23,42,0.06)] print:static print:shadow-none"
                                                            colSpan={2}
                                                        >
                                                            09.20 – 09.40
                                                        </td>
                                                        <td
                                                            className="px-2 py-2 text-center text-xs font-bold uppercase tracking-[0.2em] text-[var(--ink-muted)]"
                                                            colSpan={5}
                                                        >
                                                            Istirahat
                                                        </td>
                                                    </tr>
                                                )}
                                                <tr className="hover:bg-slate-50/50 transition-colors">
                                                    <td className="sticky left-0 z-[5] bg-white border-r border-[var(--border-subtle)] px-2 py-2 text-center font-mono font-bold tabular-nums text-xs text-[var(--ink-muted)] print:static">
                                                        {row.jam === 0 ? "0" : row.jam}
                                                    </td>
                                                    <td className="sticky left-12 z-[5] bg-white border-r border-[var(--border-subtle)] px-2 py-2 text-center font-mono tabular-nums text-xs text-[var(--ink-secondary)] whitespace-nowrap shadow-[2px_0_4px_-2px_rgba(15,23,42,0.06)] print:static print:shadow-none">
                                                        {rowWaktuDisplay}
                                                    </td>
                                                    {DAYS.map((day) => {
                                                        const item = getScheduleItem(day, row.jam)
                                                        const slotEditable = canEditSlot(item)
                                                        const customWaktu =
                                                            item?.waktu?.trim() && item.waktu.trim() !== rowWaktuDisplay
                                                                ? item.waktu.trim()
                                                                : null

                                                        const cardBody = item ? (
                                                            <div
                                                                className={`w-full h-full min-h-[58px] px-2.5 py-2 rounded-[9px] border border-l-[3px] flex flex-col justify-center text-left transition-all ${getSubjectCardStyle(
                                                                    item.mapel
                                                                )} ${
                                                                    slotEditable
                                                                        ? "group-hover:shadow-xs group-hover:brightness-[0.98]"
                                                                        : "opacity-85"
                                                                }`}
                                                            >
                                                                <span className="text-xs font-bold leading-snug line-clamp-2">
                                                                    {item.mapel}
                                                                </span>
                                                                {customWaktu && (
                                                                    <span className="text-[10px] font-mono tabular-nums opacity-75 mt-0.5">
                                                                        {customWaktu}
                                                                    </span>
                                                                )}
                                                                {item.guru && (
                                                                    <span className="text-[10.5px] opacity-80 truncate mt-0.5">
                                                                        {item.guru}
                                                                    </span>
                                                                )}
                                                            </div>
                                                        ) : slotEditable ? (
                                                            <div className="w-full h-full min-h-[58px] rounded-[9px] border border-dashed border-transparent group-hover:border-[var(--border-strong)] group-hover:bg-slate-50/80 flex items-center justify-center transition-all">
                                                                <span
                                                                    className="text-xs font-semibold text-slate-300 group-hover:text-[var(--brand-primary)] transition-colors no-print"
                                                                    aria-hidden="true"
                                                                >
                                                                    + Tambah
                                                                </span>
                                                            </div>
                                                        ) : (
                                                            <div className="w-full h-full min-h-[58px] flex items-center justify-center text-slate-200 text-xs">
                                                                —
                                                            </div>
                                                        )

                                                        return (
                                                            <td
                                                                key={day}
                                                                className="border-r last:border-r-0 border-[var(--border-subtle)] p-1.5 align-middle h-[72px]"
                                                            >
                                                                {slotEditable ? (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => handleCellClick(day, row.jam)}
                                                                        aria-label={
                                                                            item
                                                                                ? `Edit jadwal ${day} jam ke-${row.jam}: ${item.mapel}`
                                                                                : `Tambah jadwal ${day} jam ke-${row.jam}`
                                                                        }
                                                                        className="group w-full h-full block rounded-[9px] cursor-pointer text-left focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)] focus:ring-offset-1"
                                                                    >
                                                                        {cardBody}
                                                                    </button>
                                                                ) : (
                                                                    <div className="w-full h-full cursor-default">
                                                                        {cardBody}
                                                                    </div>
                                                                )}
                                                            </td>
                                                        )
                                                    })}
                                                </tr>
                                            </Fragment>
                                        )
                                    })}
                                </tbody>
                            </table>
                        </div>
                    )}
                </SectionCard>
            ) : (
                /* Cross-Class / Teacher Overview Matrix */
                <SectionCard
                    title={
                        isGuruMapel
                            ? `Matriks Jadwal Mengajar Saya — TP ${tahunAjaran} (Semester ${semester})`
                            : selectedGuru !== "ALL"
                                ? `Matriks Jadwal Mengajar ${selectedGuru} — TP ${tahunAjaran} (Semester ${semester})`
                                : `Matriks Jadwal Lintas Kelas (1–6) — TP ${tahunAjaran} (Semester ${semester})`
                    }
                    description="Menampilkan seluruh kelas yang terjadwal pada setiap jam pelajaran. Klik pill kelas untuk menyunting slot."
                    noPadding
                >
                    {loading ? (
                        <div className="p-4">
                            <TableSkeleton rows={9} cols={7} />
                        </div>
                    ) : (
                        <div className="overflow-x-auto print-expand">
                            <table className="w-full text-sm border-collapse">
                                <thead>
                                    <tr className="bg-slate-50 border-b border-[var(--border-subtle)]">
                                        <th className="sticky left-0 z-20 bg-slate-50 border-r border-[var(--border-subtle)] px-2.5 py-3 font-bold text-[11px] uppercase tracking-wider text-[var(--ink-muted)] w-12 min-w-[48px] text-center print:static">
                                            Jam
                                        </th>
                                        <th className="sticky left-12 z-20 bg-slate-50 border-r border-[var(--border-subtle)] px-3 py-3 font-bold text-[11px] uppercase tracking-wider text-[var(--ink-muted)] w-28 min-w-[112px] text-center shadow-[2px_0_4px_-2px_rgba(15,23,42,0.08)] print:static print:shadow-none">
                                            Waktu
                                        </th>
                                        {DAYS.map((day) => (
                                            <th
                                                key={day}
                                                className="border-r last:border-r-0 border-[var(--border-subtle)] px-3 py-3 font-display font-bold text-[var(--ink-primary)] text-center min-w-[160px] text-sm"
                                            >
                                                {day}
                                            </th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-[var(--border-subtle)] bg-white">
                                    {PRESET_TIMES.map((row) => {
                                        const rowWaktuDisplay =
                                            getTimeForRow(row.jam, filteredOverviewSchedule) || row.waktu
                                        return (
                                            <Fragment key={row.jam}>
                                                {row.jam === 5 && (
                                                    <tr className="bg-slate-100/90">
                                                        <td
                                                            className="sticky left-0 z-[5] bg-slate-100 border-r border-[var(--border-subtle)] px-2 py-2 text-center font-mono text-xs font-bold tabular-nums text-[var(--ink-secondary)] shadow-[2px_0_4px_-2px_rgba(15,23,42,0.06)] print:static print:shadow-none"
                                                            colSpan={2}
                                                        >
                                                            09.20 – 09.40
                                                        </td>
                                                        <td
                                                            className="px-2 py-2 text-center text-xs font-bold uppercase tracking-[0.2em] text-[var(--ink-muted)]"
                                                            colSpan={5}
                                                        >
                                                            Istirahat
                                                        </td>
                                                    </tr>
                                                )}
                                                <tr className="hover:bg-slate-50/40 transition-colors">
                                                    <td className="sticky left-0 z-[5] bg-white border-r border-[var(--border-subtle)] px-2 py-2 text-center font-mono font-bold tabular-nums text-xs text-[var(--ink-muted)] print:static">
                                                        {row.jam === 0 ? "0" : row.jam}
                                                    </td>
                                                    <td className="sticky left-12 z-[5] bg-white border-r border-[var(--border-subtle)] px-2 py-2 text-center font-mono tabular-nums text-xs text-[var(--ink-secondary)] whitespace-nowrap shadow-[2px_0_4px_-2px_rgba(15,23,42,0.06)] print:static print:shadow-none">
                                                        {rowWaktuDisplay}
                                                    </td>
                                                    {DAYS.map((day) => {
                                                        const cellKey = `${day}-${row.jam}`
                                                        const items = overviewMatrixMap.get(cellKey) || []
                                                        const hasConflict = overviewConflictKeys.has(cellKey)

                                                        return (
                                                            <td
                                                                key={day}
                                                                className={`border-r last:border-r-0 border-[var(--border-subtle)] p-1.5 align-top min-h-[68px] ${
                                                                    hasConflict ? "bg-rose-50/70" : ""
                                                                }`}
                                                            >
                                                                {items.length > 0 ? (
                                                                    <div className="space-y-1.5">
                                                                        {hasConflict && (
                                                                            <div className="text-[10px] font-bold text-rose-700 bg-rose-100 border border-rose-300 rounded px-1.5 py-0.5 text-center">
                                                                                Bentrok Jam!
                                                                            </div>
                                                                        )}
                                                                        {items.map((item) => {
                                                                            const editable = canEditSlot(item)
                                                                            const pillContent = (
                                                                                <div
                                                                                    className={`w-full px-2 py-1.5 rounded-[8px] border border-l-[3px] text-left transition-all ${getSubjectCardStyle(
                                                                                        item.mapel
                                                                                    )} ${
                                                                                        editable
                                                                                            ? "hover:shadow-xs hover:brightness-[0.98]"
                                                                                            : "opacity-90"
                                                                                    }`}
                                                                                >
                                                                                    <div className="flex items-center justify-between gap-1">
                                                                                        <span className="text-[11px] font-bold leading-tight truncate">
                                                                                            Kls {item.kelas} • {getMapelShortLabel(item.mapel)}
                                                                                        </span>
                                                                                    </div>
                                                                                    {item.mapel.length > 5 && (
                                                                                        <p className="text-[10px] opacity-80 truncate">
                                                                                            {item.mapel}
                                                                                        </p>
                                                                                    )}
                                                                                    {!isGuruMapel &&
                                                                                        selectedGuru === "ALL" &&
                                                                                        item.guru && (
                                                                                            <p className="text-[10px] font-medium opacity-75 truncate">
                                                                                                {item.guru}
                                                                                            </p>
                                                                                        )}
                                                                                </div>
                                                                            )
                                                                            return editable ? (
                                                                                <button
                                                                                    key={item.id}
                                                                                    type="button"
                                                                                    onClick={() => handleOverviewItemClick(item)}
                                                                                    className="w-full block cursor-pointer focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)] rounded-[8px]"
                                                                                >
                                                                                    {pillContent}
                                                                                </button>
                                                                            ) : (
                                                                                <div key={item.id}>{pillContent}</div>
                                                                            )
                                                                        })}
                                                                    </div>
                                                                ) : (
                                                                    <div className="h-[52px] flex items-center justify-center text-slate-200 text-xs">
                                                                        —
                                                                    </div>
                                                                )}
                                                            </td>
                                                        )
                                                    })}
                                                </tr>
                                            </Fragment>
                                        )
                                    })}
                                </tbody>
                            </table>
                        </div>
                    )}
                </SectionCard>
            )}

            {/* Print-Only Signature Block */}
            <div className="hidden print:grid grid-cols-2 gap-12 mt-8 pt-4 text-xs text-slate-900 break-inside-avoid">
                <div className="text-center">
                    <p>Mengetahui,</p>
                    <p>Kepala Sekolah</p>
                    <div className="h-16" />
                    <p className="font-bold underline">
                        {schoolSettings.kepalaSekolah || "........................................"}
                    </p>
                    <p>{formatNip(schoolSettings.nipKepsek)}</p>
                </div>
                <div className="text-center">
                    <p>
                        {schoolSettings.kecamatan || schoolSettings.kabupaten || "Purwakarta"},{" "}
                        {todayPrintDate}
                    </p>
                    <p>{isOverview ? "Guru Pengampu" : `Wali Kelas ${kelas}`}</p>
                    <div className="h-16" />
                    <p className="font-bold underline">
                        {isOverview
                            ? isGuruMapel
                                ? session?.user?.name || "........................................"
                                : selectedGuru !== "ALL"
                                    ? selectedGuru
                                    : "........................................"
                            : waliInfo?.nama || "........................................"}
                    </p>
                    <p>{isOverview ? "NIP. -" : formatNip(waliInfo?.nip)}</p>
                </div>
            </div>

            {/* Edit / Add Modal */}
            <Modal
                isOpen={isModalOpen && Boolean(editingItem)}
                onClose={closeModal}
                title={editingItem?.id ? "Edit Slot Jadwal" : "Tambah Slot Jadwal"}
                description={`Kelas ${activeModalKelas} • TP ${tahunAjaran} • Semester ${semester}`}
                maxWidth="md"
            >
                {editingItem && (
                    <form onSubmit={handleSave} className="space-y-4">
                        {/* HTTP 409 Conflict Warning Alert */}
                        {conflictError && (
                            <div
                                role="alert"
                                className="p-3 rounded-[10px] bg-rose-50 border border-rose-300 text-rose-900 text-xs space-y-2"
                            >
                                <div className="flex items-start gap-2">
                                    <svg
                                        className="w-4 h-4 text-rose-600 shrink-0 mt-0.5"
                                        fill="none"
                                        viewBox="0 0 24 24"
                                        stroke="currentColor"
                                        strokeWidth={2}
                                    >
                                        <path
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                            d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
                                        />
                                    </svg>
                                    <div>
                                        <p className="font-bold text-rose-800">Terdeteksi Bentrok Jadwal</p>
                                        <p className="mt-0.5 leading-relaxed">{conflictError}</p>
                                    </div>
                                </div>
                                {isAdmin && (
                                    <label className="flex items-center gap-2 pt-1 border-t border-rose-200 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={forceOverride}
                                            onChange={(e) => setForceOverride(e.target.checked)}
                                            className="w-3.5 h-3.5 accent-rose-600 rounded cursor-pointer"
                                        />
                                        <span className="font-semibold text-rose-800">
                                            Abaikan bentrok (Override Admin, mis. sekolah memiliki &gt;1 guru mapel)
                                        </span>
                                    </label>
                                )}
                            </div>
                        )}

                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label
                                    htmlFor="jadwal-hari"
                                    className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1"
                                >
                                    Hari
                                </label>
                                <input
                                    id="jadwal-hari"
                                    type="text"
                                    value={editingItem.hari || ""}
                                    disabled
                                    className="input-field bg-slate-100 text-[var(--ink-muted)] font-semibold"
                                />
                            </div>
                            <div>
                                <label
                                    htmlFor="jadwal-jamke"
                                    className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1"
                                >
                                    Jam Ke (0–9)
                                </label>
                                <input
                                    id="jadwal-jamke"
                                    type="number"
                                    min={0}
                                    max={9}
                                    value={editingItem.jamKe ?? 0}
                                    onChange={(e) => {
                                        const nextJam = Math.min(9, Math.max(0, Number(e.target.value) || 0))
                                        const presetWaktu = PRESET_TIMES.find((p) => p.jam === nextJam)?.waktu
                                        setConflictError(null)
                                        setForceOverride(false)
                                        setEditingItem({
                                            ...editingItem,
                                            jamKe: nextJam,
                                            waktu: presetWaktu ?? editingItem.waktu ?? "",
                                        })
                                    }}
                                    className="input-field font-mono tabular-nums"
                                />
                            </div>
                        </div>

                        <div>
                            <label
                                htmlFor="jadwal-waktu"
                                className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1"
                            >
                                Waktu (Contoh: 07.00 - 07.35)
                            </label>
                            <input
                                id="jadwal-waktu"
                                type="text"
                                value={editingItem.waktu || ""}
                                onChange={(e) =>
                                    setEditingItem({ ...editingItem, waktu: e.target.value })
                                }
                                className="input-field font-mono"
                                placeholder="HH.MM - HH.MM"
                                required
                            />
                            <p className="text-[11px] text-[var(--ink-muted)] mt-1">
                                Berlaku untuk slot {editingItem.hari} jam ke-{editingItem.jamKe ?? "?"}
                            </p>
                        </div>

                        <div>
                            <label
                                htmlFor="jadwal-mapel"
                                className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1"
                            >
                                Mata Pelajaran / Kegiatan
                            </label>
                            <input
                                id="jadwal-mapel"
                                type="text"
                                list="jadwal-mapel-datalist"
                                value={editingItem.mapel || ""}
                                onChange={(e) => {
                                    setConflictError(null)
                                    setForceOverride(false)
                                    setEditingItem({ ...editingItem, mapel: e.target.value })
                                }}
                                className="input-field"
                                placeholder="Pilih atau ketik (mis. Matematika, PAI, Upacara Bendera)"
                                required
                            />
                            <datalist id="jadwal-mapel-datalist">
                                {mapelDatalistOptions.map((option) => (
                                    <option key={option} value={option} />
                                ))}
                            </datalist>
                        </div>

                        <div>
                            <label
                                htmlFor="jadwal-guru"
                                className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1"
                            >
                                Guru Pengampu (Opsional)
                            </label>
                            <input
                                id="jadwal-guru"
                                type="text"
                                value={editingItem.guru || ""}
                                onChange={(e) => {
                                    setConflictError(null)
                                    setForceOverride(false)
                                    setEditingItem({ ...editingItem, guru: e.target.value })
                                }}
                                className="input-field"
                                placeholder="Nama Guru Pengampu (untuk cek bentrok lintas kelas)"
                            />
                        </div>

                        <div className="pt-3 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2">
                            {editingItem.id ? (
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => promptDelete(editingItem.id!)}
                                    className="!text-rose-600 hover:!bg-rose-50"
                                >
                                    Hapus Slot
                                </Button>
                            ) : (
                                <span />
                            )}
                            <div className="flex items-center gap-2">
                                <Button variant="outline" onClick={closeModal}>
                                    Batal
                                </Button>
                                <Button type="submit" variant="primary" loading={saving}>
                                    {saving
                                        ? "Menyimpan..."
                                        : isAdmin && forceOverride
                                            ? "Simpan (Override)"
                                            : "Simpan"}
                                </Button>
                            </div>
                        </div>
                    </form>
                )}
            </Modal>

            <ConfirmDialog
                open={isDeleteModalOpen}
                title="Hapus Jadwal?"
                message="Slot jadwal ini akan dihapus permanen. Tindakan ini tidak dapat dibatalkan."
                confirmLabel="Ya, Hapus"
                variant="danger"
                loading={deleting}
                onConfirm={handleDelete}
                onCancel={() => {
                    setIsDeleteModalOpen(false)
                    setItemToDelete(null)
                }}
            />

            <ConfirmDialog
                open={pendingCopyConfig !== null}
                title="Salin Jadwal Pelajaran"
                message={`Salin semua jadwal Kelas ${kelas} dari ${pendingCopyConfig?.label ?? ""} ke TP ${tahunAjaran} Semester ${semester}?\nJadwal tujuan pada jam yang sama akan ditimpa.`}
                confirmLabel="Ya, Salin Jadwal"
                variant="warning"
                loading={copying}
                onConfirm={executeCopySchedule}
                onCancel={() => setPendingCopyConfig(null)}
            />
        </div>
    )
}
