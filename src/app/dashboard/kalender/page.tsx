"use client"

import { useState, useEffect, useCallback, useMemo, useRef } from "react"
import { useSession } from "next-auth/react"
import toast from "react-hot-toast"
import {
    getAcademicYearOptions,
    getDefaultAcademicYear,
    hitungTahunAjaranBaru,
} from "@/lib/academicYear"
import { getWIBDateParts, getWIBDateString } from "@/lib/dateUtils"
import { getCalendar } from "@/lib/schoolCalendar"
import {
    computeRincianPekanEfektif,
    type MonthlyRpeRow,
} from "@/lib/holidayPresets"
import { exportJsonToExcel } from "@/lib/browserExcel"
import {
    KalenderEventModal,
    KalenderConfigModal,
    KalenderCopyModal,
} from "@/components/kalender/KalenderModals"
import { useSchoolSettings } from "@/components/SchoolSettingsProvider"
import {
    PageHeader,
    StatCard,
    SectionCard,
    StatusBadge,
    Button,
    ConfirmDialog,
    EmptyState,
    StatCardSkeleton,
    Skeleton,
} from "@/components/ui"

interface KalenderEvent {
    id: string
    tahunAjaran: string
    semester: number | null
    tanggalMulai: string
    tanggalSelesai: string | null
    judul: string
    deskripsi: string | null
    tipe: string
    isLibur: boolean
}

interface KalenderConfig {
    id?: string
    tahunAjaran: string
    semester1Mulai: string
    semester1Selesai: string
    semester2Mulai: string
    semester2Selesai: string
}

const MONTH_NAMES = [
    "Januari",
    "Februari",
    "Maret",
    "April",
    "Mei",
    "Juni",
    "Juli",
    "Agustus",
    "September",
    "Oktober",
    "November",
    "Desember",
]

const DAY_NAMES = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"]

function toYMD(dateStr: string | null | undefined): string {
    if (!dateStr) return ""
    return String(dateStr).split("T")[0]
}

function dateToYMD(d: Date): string {
    return d.toISOString().slice(0, 10)
}

function formatYMD(
    dateStr: string | null | undefined,
    options: Intl.DateTimeFormatOptions
): string {
    const ymd = toYMD(dateStr)
    const parts = ymd.split("-").map(Number)
    if (parts.length !== 3 || parts.some(Number.isNaN)) return ymd
    return new Date(parts[0], parts[1] - 1, parts[2]).toLocaleDateString("id-ID", options)
}

function formatNip(raw?: string | null): string {
    const trimmed = (raw || "").trim()
    if (!trimmed || trimmed === "-") return "NIP. -"
    return /^NIP\.?/i.test(trimmed) ? trimmed : `NIP. ${trimmed}`
}

function sumRpeRows(rows: MonthlyRpeRow[]) {
    return rows.reduce(
        (acc, r) => ({
            totalWeeks: acc.totalWeeks + r.totalWeeks,
            nonEffectiveWeeks: acc.nonEffectiveWeeks + r.nonEffectiveWeeks,
            effectiveWeeks: acc.effectiveWeeks + r.effectiveWeeks,
            holidayDays: acc.holidayDays + r.holidayDays,
            effectiveDays: acc.effectiveDays + r.effectiveDays,
        }),
        {
            totalWeeks: 0,
            nonEffectiveWeeks: 0,
            effectiveWeeks: 0,
            holidayDays: 0,
            effectiveDays: 0,
        }
    )
}

function RpeSemesterTable({
    title,
    dateRangeLabel,
    rows,
    semesterLabel,
}: {
    title: string
    dateRangeLabel: string
    rows: MonthlyRpeRow[]
    semesterLabel: string
}) {
    const totals = useMemo(() => sumRpeRows(rows), [rows])

    return (
        <SectionCard
            title={title}
            description={dateRangeLabel}
            actions={
                <StatusBadge tone="brand" size="sm">
                    {totals.effectiveWeeks} Pekan • {totals.effectiveDays} Hari KBM
                </StatusBadge>
            }
            noPadding
        >
            <div className="overflow-x-auto">
                <table className="table-ledger w-full text-sm">
                    <thead>
                        <tr>
                            <th className="text-left">Bulan</th>
                            <th className="text-center">Jumlah Pekan</th>
                            <th className="text-center">Pekan Tidak Efektif</th>
                            <th className="text-center">Pekan Efektif</th>
                            <th className="text-center">Hari Libur</th>
                            <th className="text-center">Hari Efektif KBM</th>
                        </tr>
                    </thead>
                    <tbody>
                        {rows.length > 0 ? (
                            rows.map((r) => (
                                <tr key={`${r.year}-${r.month}`}>
                                    <td className="font-semibold text-[var(--ink-primary)]">
                                        {r.label}
                                    </td>
                                    <td className="text-center font-mono tabular-nums">
                                        {r.totalWeeks}
                                    </td>
                                    <td className="text-center font-mono tabular-nums text-rose-700">
                                        {r.nonEffectiveWeeks}
                                    </td>
                                    <td className="text-center font-mono tabular-nums font-bold text-emerald-700">
                                        {r.effectiveWeeks}
                                    </td>
                                    <td className="text-center font-mono tabular-nums text-amber-700">
                                        {r.holidayDays}
                                    </td>
                                    <td className="text-center font-mono tabular-nums font-bold text-[var(--brand-primary)]">
                                        {r.effectiveDays}
                                    </td>
                                </tr>
                            ))
                        ) : (
                            <tr>
                                <td
                                    colSpan={6}
                                    className="text-center py-6 text-xs text-[var(--ink-muted)] italic"
                                >
                                    Rentang tanggal semester belum tersedia.
                                </td>
                            </tr>
                        )}
                    </tbody>
                    {rows.length > 0 && (
                        <tfoot>
                            <tr className="bg-slate-100/90 font-bold border-t-2 border-[var(--border-strong)]">
                                <td className="text-left text-[var(--ink-primary)]">
                                    Total {semesterLabel}
                                </td>
                                <td className="text-center font-mono tabular-nums">
                                    {totals.totalWeeks}
                                </td>
                                <td className="text-center font-mono tabular-nums text-rose-700">
                                    {totals.nonEffectiveWeeks}
                                </td>
                                <td className="text-center font-mono tabular-nums text-emerald-700">
                                    {totals.effectiveWeeks}
                                </td>
                                <td className="text-center font-mono tabular-nums text-amber-700">
                                    {totals.holidayDays}
                                </td>
                                <td className="text-center font-mono tabular-nums text-[var(--brand-primary)]">
                                    {totals.effectiveDays}
                                </td>
                            </tr>
                        </tfoot>
                    )}
                </table>
            </div>
        </SectionCard>
    )
}

export default function KalenderAkademikPage() {
    const { data: session } = useSession()
    const { settings: schoolSettings } = useSchoolSettings()
    const isAdmin = session?.user?.role === "admin"

    const wibToday = useMemo(() => getWIBDateParts(), [])
    const todayYMD = useMemo(() => getWIBDateString(), [])

    const [activeTab, setActiveTab] = useState<"calendar" | "rpe">("calendar")
    const [currentMonth, setCurrentMonth] = useState(wibToday.month)
    const [currentYear, setCurrentYear] = useState(wibToday.year)
    const [selectedDate, setSelectedDate] = useState<string | null>(todayYMD)
    const [tahunAjaran, setTahunAjaran] = useState(getDefaultAcademicYear())
    const [availableYears, setAvailableYears] = useState<string[]>(getAcademicYearOptions())

    // Data state
    const [config, setConfig] = useState<KalenderConfig | null>(null)
    const [events, setEvents] = useState<KalenderEvent[]>([])
    const [holidays, setHolidays] = useState<string[]>([])
    const [loading, setLoading] = useState(true)

    // Modal state for Admin
    const [showEventModal, setShowEventModal] = useState(false)
    const [editingEvent, setEditingEvent] = useState<KalenderEvent | null>(null)
    const [showConfigModal, setShowConfigModal] = useState(false)
    const [showCopyModal, setShowCopyModal] = useState(false)
    const [showPresetConfirm, setShowPresetConfirm] = useState(false)
    const [importingPreset, setImportingPreset] = useState(false)
    const [exportingRpe, setExportingRpe] = useState(false)
    const [saving, setSaving] = useState(false)
    const [deleting, setDeleting] = useState(false)
    const [pendingDeleteEventId, setPendingDeleteEventId] = useState<string | null>(null)

    const fetchAbortRef = useRef<AbortController | null>(null)

    const [eventForm, setEventForm] = useState({
        judul: "",
        tipe: "event",
        tanggalMulai: "",
        tanggalSelesai: "",
        isLibur: false,
        semester: 1,
        deskripsi: "",
    })

    const [configForm, setConfigForm] = useState({
        semester1Mulai: "",
        semester1Selesai: "",
        semester2Mulai: "",
        semester2Selesai: "",
    })

    const [copyTargetYear, setCopyTargetYear] = useState(() =>
        hitungTahunAjaranBaru(getDefaultAcademicYear())
    )

    // Fetch calendar data with abort protection
    const fetchCalendar = useCallback(async (year: string) => {
        if (fetchAbortRef.current) {
            fetchAbortRef.current.abort()
        }
        const controller = new AbortController()
        fetchAbortRef.current = controller

        setLoading(true)
        try {
            const res = await fetch(
                `/api/kalender?tahunAjaran=${encodeURIComponent(year)}`,
                { signal: controller.signal }
            )
            if (controller.signal.aborted) return
            if (res.ok) {
                const data = await res.json()
                if (controller.signal.aborted) return
                setConfig(data.config || null)
                setEvents(Array.isArray(data.events) ? data.events : [])
                setHolidays(Array.isArray(data.holidays) ? data.holidays : [])
                if (Array.isArray(data.availableYears) && data.availableYears.length > 0) {
                    setAvailableYears(data.availableYears)
                }
                if (data.config) {
                    setConfigForm({
                        semester1Mulai: toYMD(data.config.semester1Mulai),
                        semester1Selesai: toYMD(data.config.semester1Selesai),
                        semester2Mulai: toYMD(data.config.semester2Mulai),
                        semester2Selesai: toYMD(data.config.semester2Selesai),
                    })
                } else {
                    setConfigForm({
                        semester1Mulai: "",
                        semester1Selesai: "",
                        semester2Mulai: "",
                        semester2Selesai: "",
                    })
                }
            } else {
                toast.error("Gagal memuat kalender akademik")
            }
        } catch (err) {
            if (err instanceof DOMException && err.name === "AbortError") return
            toast.error("Terjadi kesalahan saat memuat kalender")
        } finally {
            if (!controller.signal.aborted) setLoading(false)
        }
    }, [])

    // Initial load: fetch school setting then calendar
    useEffect(() => {
        fetch("/api/settings/school")
            .then((res) => (res.ok ? res.json() : null))
            .then((data) => {
                const activeYear = data?.tahunAjaran || getDefaultAcademicYear()
                setTahunAjaran(activeYear)
                setCopyTargetYear(hitungTahunAjaranBaru(activeYear))
                fetchCalendar(activeYear)
            })
            .catch(() => {
                fetchCalendar(getDefaultAcademicYear())
            })

        return () => {
            fetchAbortRef.current?.abort()
        }
    }, [fetchCalendar])

    const jumpCalendarToAcademicYear = useCallback(
        (ta: string) => {
            const parts = ta.split("/").map((p) => parseInt(p, 10))
            const startYear = parts[0]
            const endYear = parts[1] || startYear + 1
            if (Number.isNaN(startYear)) return
            const rangeStart = `${startYear}-07-01`
            const rangeEnd = `${endYear}-06-30`
            if (todayYMD >= rangeStart && todayYMD <= rangeEnd) {
                setCurrentYear(wibToday.year)
                setCurrentMonth(wibToday.month)
                setSelectedDate(todayYMD)
            } else {
                setCurrentYear(startYear)
                setCurrentMonth(6) // Juli
                setSelectedDate(`${startYear}-07-01`)
            }
        },
        [todayYMD, wibToday.year, wibToday.month]
    )

    const handleYearChange = (newYear: string) => {
        setTahunAjaran(newYear)
        setCopyTargetYear(hitungTahunAjaranBaru(newYear))
        jumpCalendarToAcademicYear(newYear)
        fetchCalendar(newYear)
    }

    const getDaysInMonth = (month: number, year: number) =>
        new Date(year, month + 1, 0).getDate()

    const getFirstDayOfMonth = (month: number, year: number) =>
        new Date(year, month, 1).getDay()

    const holidaySet = useMemo(() => new Set(holidays), [holidays])

    const isHoliday = (dateStr: string) => holidaySet.has(dateStr)

    const isWeekend = (day: number, month: number, year: number) => {
        const d = new Date(year, month, day).getDay()
        return d === 0 || d === 6
    }

    const getEventsForDate = useCallback(
        (dateStr: string) =>
            events.filter((e) => {
                const start = toYMD(e.tanggalMulai)
                const end = e.tanggalSelesai ? toYMD(e.tanggalSelesai) : start
                return dateStr >= start && dateStr <= end
            }),
        [events]
    )

    // Rincian Pekan Efektif (RPE) calculation for Semester 1 & Semester 2
    const rpeData = useMemo(() => {
        const fallback = getCalendar(tahunAjaran)
        const s1Start = config?.semester1Mulai
            ? toYMD(config.semester1Mulai)
            : dateToYMD(fallback.semester1.start)
        const s1End = config?.semester1Selesai
            ? toYMD(config.semester1Selesai)
            : dateToYMD(fallback.semester1.end)
        const s2Start = config?.semester2Mulai
            ? toYMD(config.semester2Mulai)
            : dateToYMD(fallback.semester2.start)
        const s2End = config?.semester2Selesai
            ? toYMD(config.semester2Selesai)
            : dateToYMD(fallback.semester2.end)

        const sem1Rows = computeRincianPekanEfektif(s1Start, s1End, holidaySet)
        const sem2Rows = computeRincianPekanEfektif(s2Start, s2End, holidaySet)
        const sem1Totals = sumRpeRows(sem1Rows)
        const sem2Totals = sumRpeRows(sem2Rows)

        return {
            usingFallbackBounds: !config,
            s1Start,
            s1End,
            s2Start,
            s2End,
            sem1Rows,
            sem2Rows,
            sem1Totals,
            sem2Totals,
        }
    }, [config, holidaySet, tahunAjaran])

    const prevMonth = () => {
        if (currentMonth === 0) {
            setCurrentMonth(11)
            setCurrentYear((y) => y - 1)
        } else {
            setCurrentMonth((m) => m - 1)
        }
    }

    const nextMonth = () => {
        if (currentMonth === 11) {
            setCurrentMonth(0)
            setCurrentYear((y) => y + 1)
        } else {
            setCurrentMonth((m) => m + 1)
        }
    }

    const jumpToToday = () => {
        setCurrentMonth(wibToday.month)
        setCurrentYear(wibToday.year)
        setSelectedDate(todayYMD)
    }

    const handleOpenAddEvent = (presetDate?: string) => {
        const date =
            presetDate ||
            `${currentYear}-${String(currentMonth + 1).padStart(2, "0")}-01`
        setEditingEvent(null)
        setEventForm({
            judul: "",
            tipe: "event",
            tanggalMulai: date,
            tanggalSelesai: "",
            isLibur: false,
            semester: currentMonth >= 6 ? 1 : 2,
            deskripsi: "",
        })
        setShowEventModal(true)
    }

    const handleOpenEditEvent = (ev: KalenderEvent) => {
        setEditingEvent(ev)
        setEventForm({
            judul: ev.judul,
            tipe: ev.tipe,
            tanggalMulai: toYMD(ev.tanggalMulai),
            tanggalSelesai: toYMD(ev.tanggalSelesai),
            isLibur: ev.isLibur,
            semester: ev.semester || 1,
            deskripsi: ev.deskripsi || "",
        })
        setShowEventModal(true)
    }

    const handleSaveEvent = async (e: React.FormEvent) => {
        e.preventDefault()
        if (saving) return
        if (!eventForm.judul.trim() || !eventForm.tanggalMulai) {
            toast.error("Judul dan tanggal mulai wajib diisi")
            return
        }
        if (
            eventForm.tanggalSelesai &&
            eventForm.tanggalSelesai < eventForm.tanggalMulai
        ) {
            toast.error("Tanggal selesai tidak boleh lebih awal dari tanggal mulai")
            return
        }

        setSaving(true)
        try {
            const url = editingEvent
                ? `/api/kalender/event/${editingEvent.id}`
                : "/api/kalender"
            const method = editingEvent ? "PUT" : "POST"

            const res = await fetch(url, {
                method,
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    ...eventForm,
                    judul: eventForm.judul.trim(),
                    tahunAjaran,
                }),
            })

            if (res.ok) {
                toast.success(
                    editingEvent
                        ? "Agenda berhasil diperbarui"
                        : "Agenda berhasil ditambahkan"
                )
                setShowEventModal(false)
                fetchCalendar(tahunAjaran)
            } else {
                const err = await res.json().catch(() => ({}))
                toast.error(err.error || "Gagal menyimpan agenda")
            }
        } catch {
            toast.error("Terjadi kesalahan sistem")
        } finally {
            setSaving(false)
        }
    }

    const executeDeleteEvent = async () => {
        if (!pendingDeleteEventId || deleting) return
        const id = pendingDeleteEventId
        setDeleting(true)
        try {
            const res = await fetch(`/api/kalender/event/${id}`, { method: "DELETE" })
            if (res.ok) {
                toast.success("Agenda berhasil dihapus")
                setPendingDeleteEventId(null)
                fetchCalendar(tahunAjaran)
            } else {
                const err = await res.json().catch(() => null)
                toast.error(err?.error || "Gagal menghapus agenda")
            }
        } catch {
            toast.error("Terjadi kesalahan sistem")
        } finally {
            setDeleting(false)
        }
    }

    const handleSaveConfig = async (e: React.FormEvent) => {
        e.preventDefault()
        if (saving) return
        if (
            configForm.semester1Mulai > configForm.semester1Selesai ||
            configForm.semester2Mulai > configForm.semester2Selesai
        ) {
            toast.error("Tanggal selesai semester tidak boleh lebih awal dari tanggal mulai")
            return
        }
        setSaving(true)
        try {
            const res = await fetch("/api/kalender/config", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    tahunAjaran,
                    ...configForm,
                }),
            })

            if (res.ok) {
                toast.success("Konfigurasi semester berhasil disimpan")
                setShowConfigModal(false)
                fetchCalendar(tahunAjaran)
            } else {
                const err = await res.json().catch(() => ({}))
                toast.error(err.error || "Gagal menyimpan konfigurasi semester")
            }
        } catch {
            toast.error("Terjadi kesalahan sistem")
        } finally {
            setSaving(false)
        }
    }

    const handleCopyCalendar = async (e: React.FormEvent) => {
        e.preventDefault()
        if (!copyTargetYear.trim() || saving) return

        setSaving(true)
        try {
            const srcStart = parseInt(tahunAjaran.split("/")[0], 10)
            const dstStart = parseInt(copyTargetYear.split("/")[0], 10)
            const computedShift =
                !Number.isNaN(srcStart) && !Number.isNaN(dstStart)
                    ? dstStart - srcStart
                    : 1

            const res = await fetch("/api/kalender/copy", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    sourceTahunAjaran: tahunAjaran,
                    targetTahunAjaran: copyTargetYear.trim(),
                    shiftYears: computedShift,
                }),
            })

            if (res.ok) {
                const result = await res.json()
                toast.success(result.message || "Kalender berhasil disalin")
                setShowCopyModal(false)
                const nextYear = copyTargetYear.trim()
                setTahunAjaran(nextYear)
                jumpCalendarToAcademicYear(nextYear)
                fetchCalendar(nextYear)
            } else {
                const err = await res.json().catch(() => ({}))
                toast.error(err.error || "Gagal menyalin kalender")
            }
        } catch {
            toast.error("Terjadi kesalahan sistem")
        } finally {
            setSaving(false)
        }
    }

    const executeImportPreset = async () => {
        if (importingPreset) return
        setImportingPreset(true)
        try {
            const res = await fetch("/api/kalender/preset", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ tahunAjaran }),
            })
            const data = await res.json().catch(() => ({}))
            if (res.ok) {
                toast.success(
                    data.message ||
                        `Preset SKB 3 Menteri diimpor (${data.created ?? 0} baru, ${data.skipped ?? 0} dilewati)`
                )
                setShowPresetConfirm(false)
                fetchCalendar(tahunAjaran)
            } else {
                toast.error(data.error || "Gagal mengimpor preset libur nasional")
            }
        } catch {
            toast.error("Terjadi kesalahan saat mengimpor preset")
        } finally {
            setImportingPreset(false)
        }
    }

    const handleExportRpeExcel = async () => {
        if (exportingRpe) return
        setExportingRpe(true)
        try {
            const toExcelRow = (semLabel: string, r: MonthlyRpeRow) => ({
                Semester: semLabel,
                Bulan: r.label,
                "Jumlah Pekan": r.totalWeeks,
                "Pekan Tidak Efektif": r.nonEffectiveWeeks,
                "Pekan Efektif": r.effectiveWeeks,
                "Hari Libur": r.holidayDays,
                "Hari Efektif KBM": r.effectiveDays,
            })

            const rows: Array<Record<string, string | number>> = [
                ...rpeData.sem1Rows.map((r) => toExcelRow("Semester 1 (Ganjil)", r)),
                {
                    Semester: "TOTAL SEMESTER 1",
                    Bulan: "-",
                    "Jumlah Pekan": rpeData.sem1Totals.totalWeeks,
                    "Pekan Tidak Efektif": rpeData.sem1Totals.nonEffectiveWeeks,
                    "Pekan Efektif": rpeData.sem1Totals.effectiveWeeks,
                    "Hari Libur": rpeData.sem1Totals.holidayDays,
                    "Hari Efektif KBM": rpeData.sem1Totals.effectiveDays,
                },
                ...rpeData.sem2Rows.map((r) => toExcelRow("Semester 2 (Genap)", r)),
                {
                    Semester: "TOTAL SEMESTER 2",
                    Bulan: "-",
                    "Jumlah Pekan": rpeData.sem2Totals.totalWeeks,
                    "Pekan Tidak Efektif": rpeData.sem2Totals.nonEffectiveWeeks,
                    "Pekan Efektif": rpeData.sem2Totals.effectiveWeeks,
                    "Hari Libur": rpeData.sem2Totals.holidayDays,
                    "Hari Efektif KBM": rpeData.sem2Totals.effectiveDays,
                },
                {
                    Semester: `TOTAL TP ${tahunAjaran}`,
                    Bulan: "-",
                    "Jumlah Pekan":
                        rpeData.sem1Totals.totalWeeks + rpeData.sem2Totals.totalWeeks,
                    "Pekan Tidak Efektif":
                        rpeData.sem1Totals.nonEffectiveWeeks +
                        rpeData.sem2Totals.nonEffectiveWeeks,
                    "Pekan Efektif":
                        rpeData.sem1Totals.effectiveWeeks + rpeData.sem2Totals.effectiveWeeks,
                    "Hari Libur":
                        rpeData.sem1Totals.holidayDays + rpeData.sem2Totals.holidayDays,
                    "Hari Efektif KBM":
                        rpeData.sem1Totals.effectiveDays + rpeData.sem2Totals.effectiveDays,
                },
            ]

            const safeYear = tahunAjaran.replace(/\//g, "-")
            await exportJsonToExcel({
                rows,
                sheetName: `RPE ${safeYear}`,
                fileName: `Rincian_Pekan_Efektif_${safeYear}.xlsx`,
                colWidths: [22, 18, 15, 20, 15, 13, 18],
            })
            toast.success("Rincian Pekan Efektif berhasil diekspor ke Excel!")
        } catch {
            toast.error("Gagal mengekspor RPE ke Excel")
        } finally {
            setExportingRpe(false)
        }
    }

    const stats = useMemo(() => {
        const liburCount = holidays.length
        const examCount = events.filter((e) => e.tipe === "exam").length
        const upcoming = events
            .filter((ev) => (toYMD(ev.tanggalSelesai) || toYMD(ev.tanggalMulai)) >= todayYMD)
            .sort((a, b) => toYMD(a.tanggalMulai).localeCompare(toYMD(b.tanggalMulai)))
        return {
            total: events.length,
            liburCount,
            examCount,
            upcomingCount: upcoming.length,
            upcomingPreview: upcoming.slice(0, 6),
        }
    }, [events, holidays, todayYMD])

    const selectedEvents = selectedDate ? getEventsForDate(selectedDate) : []

    const todayPrintDate = new Date().toLocaleDateString("id-ID", {
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "Asia/Jakarta",
    })

    const renderCalendar = () => {
        const daysInMonth = getDaysInMonth(currentMonth, currentYear)
        const firstDay = getFirstDayOfMonth(currentMonth, currentYear)
        const days = []

        for (let i = 0; i < firstDay; i++) {
            days.push(
                <div
                    key={`empty-${i}`}
                    className="h-16 sm:h-22 bg-slate-50/70 border-b border-r border-[var(--border-subtle)]"
                />
            )
        }

        for (let day = 1; day <= daysInMonth; day++) {
            const dateStr = `${currentYear}-${String(currentMonth + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`
            const holiday = isHoliday(dateStr)
            const weekend = isWeekend(day, currentMonth, currentYear)
            const todayCheck = dateStr === todayYMD
            const isSelected = selectedDate === dateStr
            const dayEvents = getEventsForDate(dateStr)

            days.push(
                <div
                    key={day}
                    className="group relative h-16 sm:h-22 border-b border-r border-[var(--border-subtle)]"
                >
                    <button
                        type="button"
                        onClick={() => setSelectedDate(dateStr)}
                        aria-pressed={isSelected}
                        aria-label={`${day} ${MONTH_NAMES[currentMonth]} ${currentYear}${
                            dayEvents.length > 0 ? `, ${dayEvents.length} agenda` : ""
                        }${holiday ? ", Hari Libur" : ""}`}
                        className={`w-full h-full p-1.5 text-left cursor-pointer transition-colors flex flex-col justify-between focus:outline-none focus:ring-2 focus:ring-inset focus:ring-[var(--brand-primary)] ${
                            holiday || weekend ? "bg-rose-50/45" : "bg-white"
                        } hover:bg-[var(--brand-soft)]/35 ${
                            isSelected
                                ? "ring-2 ring-inset ring-[var(--brand-primary)] bg-[var(--brand-soft)]/40"
                                : todayCheck
                                    ? "ring-2 ring-inset ring-sky-500/80 bg-sky-50/40"
                                    : ""
                        }`}
                    >
                        <div className="flex items-center justify-between pr-5">
                            <span
                                className={`text-xs sm:text-sm font-mono font-semibold tabular-nums leading-none ${
                                    todayCheck
                                        ? "px-1.5 py-0.5 rounded-md bg-[var(--brand-primary)] text-white"
                                        : holiday || weekend
                                            ? "text-rose-600"
                                            : "text-[var(--ink-primary)]"
                                }`}
                            >
                                {day}
                            </span>
                        </div>

                        {dayEvents.length > 0 && (
                            <div className="flex gap-1 flex-wrap mt-auto">
                                {dayEvents.slice(0, 3).map((e) => (
                                    <span
                                        key={e.id}
                                        title={e.judul}
                                        className={`w-2 h-2 rounded-full ${
                                            e.tipe === "holiday"
                                                ? "bg-rose-500"
                                                : e.tipe === "exam"
                                                    ? "bg-amber-500"
                                                    : e.tipe === "semester"
                                                        ? "bg-teal-600"
                                                        : "bg-sky-600"
                                        }`}
                                    />
                                ))}
                                {dayEvents.length > 3 && (
                                    <span className="text-[10px] font-mono text-[var(--ink-muted)] font-bold">
                                        +{dayEvents.length - 3}
                                    </span>
                                )}
                            </div>
                        )}
                    </button>
                    {isAdmin && (
                        <button
                            type="button"
                            onClick={() => handleOpenAddEvent(dateStr)}
                            title="Tambah agenda pada tanggal ini"
                            aria-label={`Tambah agenda pada tanggal ${dateStr}`}
                            className="no-print absolute top-1.5 right-1.5 z-10 opacity-60 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 w-6 h-6 flex items-center justify-center rounded bg-[var(--brand-soft)] text-[var(--brand-primary)] hover:bg-[var(--brand-primary)] hover:text-white text-xs font-bold transition-colors cursor-pointer"
                        >
                            +
                        </button>
                    )}
                </div>
            )
        }

        return days
    }

    return (
        <div className="space-y-6">
            {/* Print-Only Formal School Kop */}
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
                    Kalender Pendidikan &amp; Rincian Pekan Efektif (RPE)
                </h2>
                <p className="text-xs text-slate-700 mt-0.5">Tahun Pelajaran {tahunAjaran}</p>
            </div>

            <div className="no-print">
                <PageHeader
                    eyebrow="Kalender Pendidikan"
                    title="Kalender Akademik"
                    description={`Jadwal kegiatan sekolah, hari libur SKB 3 Menteri, dan Rincian Pekan Efektif ${schoolSettings.namaSekolah}`}
                    actions={
                        <div className="flex flex-wrap items-center gap-2">
                            <div className="inline-flex items-center gap-2 bg-white px-3 py-1.5 rounded-[10px] border border-[var(--border-strong)] shadow-2xs">
                                <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                                    TP
                                </span>
                                <select
                                    aria-label="Pilih tahun ajaran"
                                    value={tahunAjaran}
                                    onChange={(e) => handleYearChange(e.target.value)}
                                    className="bg-transparent text-sm font-mono font-bold text-[var(--ink-primary)] outline-none cursor-pointer"
                                >
                                    {availableYears.map((yr) => (
                                        <option key={yr} value={yr}>
                                            {yr}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <Button
                                variant="outline"
                                size="md"
                                onClick={() => window.print()}
                                icon={
                                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                        <polyline points="6 9 6 2 18 2 18 9" />
                                        <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
                                        <rect x="6" y="14" width="12" height="8" />
                                    </svg>
                                }
                            >
                                Cetak Kalender &amp; RPE
                            </Button>

                            {isAdmin && (
                                <>
                                    <Button
                                        variant="secondary"
                                        size="md"
                                        onClick={() => setShowPresetConfirm(true)}
                                        title="Impor hari libur nasional & cuti bersama SKB 3 Menteri"
                                        icon={
                                            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                                <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                                            </svg>
                                        }
                                    >
                                        Import Preset SKB 3 Menteri
                                    </Button>

                                    <Button
                                        variant="primary"
                                        size="md"
                                        onClick={() => handleOpenAddEvent()}
                                        icon={
                                            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                                <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
                                            </svg>
                                        }
                                    >
                                        Tambah Agenda
                                    </Button>

                                    <Button
                                        variant="outline"
                                        size="md"
                                        onClick={() => setShowConfigModal(true)}
                                        title="Atur tanggal mulai dan selesai semester"
                                        icon={
                                            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                                <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                                            </svg>
                                        }
                                    >
                                        Rentang Semester
                                    </Button>

                                    <Button
                                        variant="success"
                                        size="md"
                                        onClick={() => setShowCopyModal(true)}
                                        title="Salin kalender ke tahun ajaran baru"
                                        icon={
                                            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                                <path strokeLinecap="round" strokeLinejoin="round" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                                            </svg>
                                        }
                                    >
                                        Salin Tahun Baru
                                    </Button>
                                </>
                            )}
                        </div>
                    }
                />
            </div>

            {/* KPI Summary */}
            {loading ? (
                <StatCardSkeleton count={4} />
            ) : (
                <div className="no-print grid grid-cols-2 lg:grid-cols-4 gap-4">
                    <StatCard
                        label="Total Agenda"
                        value={stats.total}
                        hint={`Tahun Ajaran ${tahunAjaran}`}
                        tone="brand"
                        icon={
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                            </svg>
                        }
                    />
                    <StatCard
                        label="Hari Libur KBM"
                        value={stats.liburCount}
                        hint="Total hari libur efektif"
                        tone="danger"
                        icon={
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z" />
                            </svg>
                        }
                    />
                    <StatCard
                        label="Pekan Efektif (Smt 1 / 2)"
                        value={`${rpeData.sem1Totals.effectiveWeeks} / ${rpeData.sem2Totals.effectiveWeeks}`}
                        hint={`${rpeData.sem1Totals.effectiveDays + rpeData.sem2Totals.effectiveDays} hari KBM / tahun`}
                        tone="success"
                        icon={
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
                            </svg>
                        }
                    />
                    <StatCard
                        label="Ujian & Mendatang"
                        value={`${stats.examCount} / ${stats.upcomingCount}`}
                        hint="Ujian terjadwal • Agenda mendatang"
                        tone="warning"
                        icon={
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                            </svg>
                        }
                    />
                </div>
            )}

            {/* Tab Switcher: Kalender Bulanan vs Rincian Pekan Efektif (RPE) */}
            <div className="no-print flex flex-wrap items-center justify-between gap-3">
                <div
                    role="tablist"
                    aria-label="Mode tampilan kalender akademik"
                    className="inline-flex rounded-[12px] border border-[var(--border-strong)] bg-white p-1 shadow-2xs"
                >
                    <button
                        type="button"
                        role="tab"
                        aria-selected={activeTab === "calendar"}
                        onClick={() => setActiveTab("calendar")}
                        className={`px-4 py-2 rounded-[9px] text-xs font-bold transition-colors cursor-pointer ${
                            activeTab === "calendar"
                                ? "bg-[var(--brand-primary)] text-white shadow-2xs"
                                : "text-[var(--ink-secondary)] hover:bg-slate-100"
                        }`}
                    >
                        Kalender Bulanan
                    </button>
                    <button
                        type="button"
                        role="tab"
                        aria-selected={activeTab === "rpe"}
                        onClick={() => setActiveTab("rpe")}
                        className={`px-4 py-2 rounded-[9px] text-xs font-bold transition-colors cursor-pointer inline-flex items-center gap-2 ${
                            activeTab === "rpe"
                                ? "bg-[var(--brand-primary)] text-white shadow-2xs"
                                : "text-[var(--ink-secondary)] hover:bg-slate-100"
                        }`}
                    >
                        <span>Rincian Pekan Efektif (RPE)</span>
                        <span
                            className={`text-[10px] font-mono px-1.5 py-0.5 rounded-full ${
                                activeTab === "rpe"
                                    ? "bg-white/20 text-white"
                                    : "bg-slate-100 text-[var(--ink-muted)]"
                            }`}
                        >
                            {rpeData.sem1Totals.effectiveWeeks + rpeData.sem2Totals.effectiveWeeks} Pkn
                        </span>
                    </button>
                </div>

                {activeTab === "rpe" && (
                    <div className="flex flex-wrap items-center gap-2">
                        <Button
                            variant="success"
                            size="sm"
                            loading={exportingRpe}
                            onClick={handleExportRpeExcel}
                            icon={
                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M7 10l5 5 5-5M12 15V3" />
                                </svg>
                            }
                        >
                            {exportingRpe ? "Mengekspor..." : "Export RPE Excel"}
                        </Button>
                    </div>
                )}
            </div>

            {loading ? (
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                    <div className="lg:col-span-2 surface-card p-6 space-y-4">
                        <Skeleton className="h-8 w-48" />
                        <Skeleton className="h-[420px] w-full" />
                    </div>
                    <div className="space-y-4">
                        <Skeleton className="h-28 w-full rounded-[14px]" />
                        <Skeleton className="h-44 w-full rounded-[14px]" />
                        <Skeleton className="h-52 w-full rounded-[14px]" />
                    </div>
                </div>
            ) : (
                <>
                    {/* Tab 1: Kalender Bulanan */}
                    <div
                        className={
                            activeTab === "calendar"
                                ? "grid grid-cols-1 lg:grid-cols-3 gap-6"
                                : "hidden"
                        }
                    >
                        {/* Calendar Grid */}
                        <div className="lg:col-span-2">
                            <SectionCard noPadding>
                                {/* Month Navigation */}
                                <div className="flex items-center justify-between px-4 py-3.5 border-b border-[var(--border-subtle)] bg-slate-50/70">
                                    <div className="flex items-center gap-1.5 no-print">
                                        <button
                                            type="button"
                                            aria-label="Bulan sebelumnya"
                                            onClick={prevMonth}
                                            className="p-2 hover:bg-slate-200/70 rounded-[8px] transition-colors cursor-pointer text-[var(--ink-secondary)]"
                                        >
                                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2}>
                                                <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
                                            </svg>
                                        </button>
                                        <button
                                            type="button"
                                            aria-label="Bulan berikutnya"
                                            onClick={nextMonth}
                                            className="p-2 hover:bg-slate-200/70 rounded-[8px] transition-colors cursor-pointer text-[var(--ink-secondary)]"
                                        >
                                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2}>
                                                <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                                            </svg>
                                        </button>
                                    </div>

                                    <h2 className="font-display text-base sm:text-lg font-bold text-[var(--ink-primary)]">
                                        {MONTH_NAMES[currentMonth]} {currentYear}
                                    </h2>

                                    <div className="no-print">
                                        <Button variant="secondary" size="sm" onClick={jumpToToday}>
                                            Hari Ini
                                        </Button>
                                    </div>
                                </div>

                                {/* Day Headers */}
                                <div className="grid grid-cols-7 border-b border-[var(--border-subtle)]">
                                    {DAY_NAMES.map((day, i) => (
                                        <div
                                            key={day}
                                            className={`py-2.5 text-center text-[11px] font-bold uppercase tracking-wider border-r last:border-r-0 border-[var(--border-subtle)] ${
                                                i === 0 || i === 6
                                                    ? "text-rose-600 bg-rose-50/50"
                                                    : "text-[var(--ink-muted)] bg-slate-50"
                                            }`}
                                        >
                                            {day}
                                        </div>
                                    ))}
                                </div>

                                {/* Calendar Days */}
                                <div className="grid grid-cols-7">{renderCalendar()}</div>
                            </SectionCard>
                        </div>

                        {/* Sidebar Details */}
                        <div className="space-y-4">
                            {/* Legend */}
                            <SectionCard title="Keterangan Kategori">
                                <div className="grid grid-cols-2 gap-2.5 text-xs">
                                    <StatusBadge tone="danger" dot size="sm">
                                        Hari Libur
                                    </StatusBadge>
                                    <StatusBadge tone="warning" dot size="sm">
                                        Ujian / SAS
                                    </StatusBadge>
                                    <StatusBadge tone="success" dot size="sm">
                                        Awal / Rapor
                                    </StatusBadge>
                                    <StatusBadge tone="info" dot size="sm">
                                        Kegiatan
                                    </StatusBadge>
                                </div>
                            </SectionCard>

                            {/* Semester Range Summary */}
                            {config && (
                                <SectionCard
                                    title="Rentang Semester Aktif"
                                    actions={
                                        isAdmin ? (
                                            <Button
                                                variant="ghost"
                                                size="sm"
                                                onClick={() => setShowConfigModal(true)}
                                            >
                                                Ubah
                                            </Button>
                                        ) : undefined
                                    }
                                >
                                    <div className="space-y-2 text-xs text-[var(--ink-secondary)]">
                                        <div className="p-2.5 rounded-[10px] bg-slate-50 border border-[var(--border-subtle)]">
                                            <p className="font-bold text-[var(--ink-primary)] mb-0.5">
                                                Semester 1 (Ganjil)
                                            </p>
                                            <p className="font-mono tabular-nums text-[var(--ink-muted)]">
                                                {formatYMD(config.semester1Mulai, {
                                                    day: "numeric",
                                                    month: "short",
                                                    year: "numeric",
                                                })}{" "}
                                                s/d{" "}
                                                {formatYMD(config.semester1Selesai, {
                                                    day: "numeric",
                                                    month: "short",
                                                    year: "numeric",
                                                })}
                                            </p>
                                        </div>
                                        <div className="p-2.5 rounded-[10px] bg-slate-50 border border-[var(--border-subtle)]">
                                            <p className="font-bold text-[var(--ink-primary)] mb-0.5">
                                                Semester 2 (Genap)
                                            </p>
                                            <p className="font-mono tabular-nums text-[var(--ink-muted)]">
                                                {formatYMD(config.semester2Mulai, {
                                                    day: "numeric",
                                                    month: "short",
                                                    year: "numeric",
                                                })}{" "}
                                                s/d{" "}
                                                {formatYMD(config.semester2Selesai, {
                                                    day: "numeric",
                                                    month: "short",
                                                    year: "numeric",
                                                })}
                                            </p>
                                        </div>
                                    </div>
                                </SectionCard>
                            )}

                            {/* Selected Date Events */}
                            {selectedDate && (
                                <SectionCard
                                    title={formatYMD(selectedDate, {
                                        weekday: "long",
                                        day: "numeric",
                                        month: "long",
                                        year: "numeric",
                                    })}
                                    actions={
                                        isAdmin ? (
                                            <Button
                                                variant="secondary"
                                                size="sm"
                                                onClick={() => handleOpenAddEvent(selectedDate)}
                                            >
                                                + Tambah
                                            </Button>
                                        ) : undefined
                                    }
                                >
                                    {selectedEvents.length > 0 ? (
                                        <div className="space-y-2.5">
                                            {selectedEvents.map((event) => (
                                                <div
                                                    key={event.id}
                                                    className={`p-3 rounded-[10px] text-xs border border-l-[3px] ${
                                                        event.tipe === "holiday"
                                                            ? "bg-rose-50/70 text-rose-900 border-rose-200 border-l-rose-500"
                                                            : event.tipe === "exam"
                                                                ? "bg-amber-50/70 text-amber-950 border-amber-200 border-l-amber-500"
                                                                : event.tipe === "semester"
                                                                    ? "bg-teal-50/70 text-teal-900 border-teal-200 border-l-teal-600"
                                                                    : "bg-sky-50/70 text-sky-900 border-sky-200 border-l-sky-600"
                                                    }`}
                                                >
                                                    <div className="flex items-start justify-between gap-2">
                                                        <div className="min-w-0">
                                                            <p className="font-bold text-sm leading-snug">
                                                                {event.judul}
                                                            </p>
                                                            {event.deskripsi && (
                                                                <p className="text-[11px] opacity-85 mt-0.5">
                                                                    {event.deskripsi}
                                                                </p>
                                                            )}
                                                            {event.tanggalSelesai && (
                                                                <p className="text-[10.5px] font-mono tabular-nums mt-1 font-semibold">
                                                                    {formatYMD(event.tanggalMulai, {
                                                                        day: "numeric",
                                                                        month: "short",
                                                                        year: "numeric",
                                                                    })}{" "}
                                                                    –{" "}
                                                                    {formatYMD(event.tanggalSelesai, {
                                                                        day: "numeric",
                                                                        month: "short",
                                                                        year: "numeric",
                                                                    })}
                                                                </p>
                                                            )}
                                                            {event.isLibur && (
                                                                <div className="mt-1.5">
                                                                    <StatusBadge tone="danger" size="xs">
                                                                        Libur KBM
                                                                    </StatusBadge>
                                                                </div>
                                                            )}
                                                        </div>

                                                        {isAdmin && (
                                                            <div className="no-print flex items-center gap-1 shrink-0">
                                                                <button
                                                                    type="button"
                                                                    aria-label={`Edit ${event.judul}`}
                                                                    onClick={() =>
                                                                        handleOpenEditEvent(event)
                                                                    }
                                                                    className="p-1.5 hover:bg-black/10 rounded-lg cursor-pointer"
                                                                    title="Edit"
                                                                >
                                                                    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                                                        <path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                                                                    </svg>
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    aria-label={`Hapus ${event.judul}`}
                                                                    onClick={() =>
                                                                        setPendingDeleteEventId(event.id)
                                                                    }
                                                                    className="p-1.5 hover:bg-rose-200/80 text-rose-700 rounded-lg cursor-pointer"
                                                                    title="Hapus"
                                                                >
                                                                    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                                                        <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                                                    </svg>
                                                                </button>
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    ) : (
                                        <p className="text-xs text-[var(--ink-muted)] italic">
                                            {isHoliday(selectedDate)
                                                ? "Hari Libur Nasional / Sekolah"
                                                : "Tidak ada agenda kegiatan khusus pada tanggal ini."}
                                        </p>
                                    )}
                                </SectionCard>
                            )}

                            {/* Upcoming Events */}
                            <SectionCard title={`Agenda Mendatang (${tahunAjaran})`}>
                                {stats.upcomingPreview.length > 0 ? (
                                    <div className="space-y-2 text-xs max-h-64 overflow-y-auto pr-1 print-expand">
                                        {stats.upcomingPreview.map((ev) => (
                                            <button
                                                type="button"
                                                key={ev.id}
                                                onClick={() => {
                                                    const ymd = toYMD(ev.tanggalMulai)
                                                    const [y, m] = ymd.split("-").map(Number)
                                                    if (y && m) {
                                                        setCurrentYear(y)
                                                        setCurrentMonth(m - 1)
                                                        setSelectedDate(ymd)
                                                    }
                                                }}
                                                className={`w-full text-left p-2.5 border-l-[3px] pl-3 rounded-r-[10px] bg-slate-50 hover:bg-slate-100 transition-colors cursor-pointer ${
                                                    ev.tipe === "holiday"
                                                        ? "border-l-rose-500"
                                                        : ev.tipe === "exam"
                                                            ? "border-l-amber-500"
                                                            : ev.tipe === "semester"
                                                                ? "border-l-teal-600"
                                                                : "border-l-sky-600"
                                                }`}
                                            >
                                                <p className="font-bold text-[var(--ink-primary)]">
                                                    {ev.judul}
                                                </p>
                                                <p className="text-[11px] font-mono tabular-nums text-[var(--ink-muted)] mt-0.5">
                                                    {formatYMD(ev.tanggalMulai, {
                                                        day: "numeric",
                                                        month: "long",
                                                        year: "numeric",
                                                    })}
                                                    {ev.tanggalSelesai &&
                                                        ` s/d ${formatYMD(ev.tanggalSelesai, {
                                                            day: "numeric",
                                                            month: "long",
                                                        })}`}
                                                </p>
                                            </button>
                                        ))}
                                    </div>
                                ) : (
                                    <EmptyState
                                        compact
                                        title="Tidak ada agenda mendatang"
                                        description="Semua agenda pada tahun ajaran ini telah lewat atau belum dijadwalkan."
                                    />
                                )}
                            </SectionCard>
                        </div>
                    </div>

                    {/* Tab 2: Rincian Pekan Efektif (RPE) — always included when printing */}
                    <div
                        className={
                            activeTab === "rpe"
                                ? "space-y-6"
                                : "hidden print:block print:space-y-6 print:mt-6"
                        }
                    >
                        {rpeData.usingFallbackBounds && (
                            <div className="no-print p-3.5 rounded-[12px] bg-amber-50/80 border border-amber-200 text-xs text-amber-950 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                <span>
                                    Menggunakan rentang semester standar untuk{" "}
                                    <strong>TP {tahunAjaran}</strong>. Simpan{" "}
                                    <strong>Rentang Semester</strong> agar perhitungan RPE sesuai
                                    kalender dinas daerah Anda.
                                </span>
                                {isAdmin && (
                                    <Button
                                        variant="secondary"
                                        size="sm"
                                        onClick={() => setShowConfigModal(true)}
                                        className="shrink-0"
                                    >
                                        Atur Rentang Semester
                                    </Button>
                                )}
                            </div>
                        )}

                        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 print:grid-cols-1">
                            <RpeSemesterTable
                                title={`Rincian Pekan Efektif — Semester 1 (Ganjil)`}
                                dateRangeLabel={`${formatYMD(rpeData.s1Start, {
                                    day: "numeric",
                                    month: "long",
                                    year: "numeric",
                                })} s/d ${formatYMD(rpeData.s1End, {
                                    day: "numeric",
                                    month: "long",
                                    year: "numeric",
                                })}`}
                                rows={rpeData.sem1Rows}
                                semesterLabel="Semester 1"
                            />

                            <RpeSemesterTable
                                title={`Rincian Pekan Efektif — Semester 2 (Genap)`}
                                dateRangeLabel={`${formatYMD(rpeData.s2Start, {
                                    day: "numeric",
                                    month: "long",
                                    year: "numeric",
                                })} s/d ${formatYMD(rpeData.s2End, {
                                    day: "numeric",
                                    month: "long",
                                    year: "numeric",
                                })}`}
                                rows={rpeData.sem2Rows}
                                semesterLabel="Semester 2"
                            />
                        </div>

                        <p className="text-[11px] text-[var(--ink-muted)] leading-relaxed">
                            Catatan: Perhitungan Rincian Pekan Efektif (RPE) didasarkan pada hari
                            belajar efektif Senin–Jumat dikurangi hari libur KBM yang tercatat pada
                            Kalender Akademik TP {tahunAjaran}. Pekan dengan ≥3 hari libur dalam satu
                            bulan dihitung sebagai pekan tidak efektif (standar Prota/Promes SD).
                        </p>
                    </div>
                </>
            )}

            {/* Print-Only TTD Kepala Sekolah Block */}
            <div className="hidden print:flex justify-end mt-10 pt-4 text-xs text-slate-900 break-inside-avoid">
                <div className="text-center min-w-[220px]">
                    <p>
                        {schoolSettings.kecamatan || schoolSettings.kabupaten || "Purwakarta"},{" "}
                        {todayPrintDate}
                    </p>
                    <p className="font-semibold">Kepala Sekolah</p>
                    <div className="h-16" />
                    <p className="font-bold underline">
                        {schoolSettings.kepalaSekolah || "........................................"}
                    </p>
                    <p>{formatNip(schoolSettings.nipKepsek)}</p>
                </div>
            </div>

            {/* Modal: Tambah / Edit Event */}
            {showEventModal && (
                <KalenderEventModal
                    isEditing={!!editingEvent}
                    eventForm={eventForm}
                    setEventForm={setEventForm}
                    saving={saving}
                    onSubmit={handleSaveEvent}
                    onClose={() => setShowEventModal(false)}
                />
            )}

            {/* Modal: Rentang Semester */}
            {showConfigModal && (
                <KalenderConfigModal
                    tahunAjaran={tahunAjaran}
                    configForm={configForm}
                    setConfigForm={setConfigForm}
                    saving={saving}
                    onSubmit={handleSaveConfig}
                    onClose={() => setShowConfigModal(false)}
                />
            )}

            {/* Modal: Salin ke Tahun Baru */}
            {showCopyModal && (
                <KalenderCopyModal
                    tahunAjaran={tahunAjaran}
                    copyTargetYear={copyTargetYear}
                    setCopyTargetYear={setCopyTargetYear}
                    saving={saving}
                    onSubmit={handleCopyCalendar}
                    onClose={() => setShowCopyModal(false)}
                />
            )}

            <ConfirmDialog
                open={showPresetConfirm}
                title="Import Preset Libur Nasional (SKB 3 Menteri)"
                message={`Tambahkan daftar hari libur nasional dan cuti bersama resmi SKB 3 Menteri ke Kalender Akademik Tahun Ajaran ${tahunAjaran}?\nAgenda yang sudah ada dengan judul & tanggal sama akan dilewati otomatis tanpa duplikasi.`}
                confirmLabel="Ya, Import Preset"
                variant="default"
                loading={importingPreset}
                onConfirm={executeImportPreset}
                onCancel={() => setShowPresetConfirm(false)}
            />

            <ConfirmDialog
                open={pendingDeleteEventId !== null}
                title="Hapus Agenda Kalender"
                message="Apakah Anda yakin ingin menghapus agenda ini dari kalender akademik?"
                confirmLabel="Ya, Hapus Agenda"
                variant="danger"
                loading={deleting}
                onConfirm={executeDeleteEvent}
                onCancel={() => setPendingDeleteEventId(null)}
            />
        </div>
    )
}
