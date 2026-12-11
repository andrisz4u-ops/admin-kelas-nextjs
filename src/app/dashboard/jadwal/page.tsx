"use client"

import { useState, useEffect, useCallback, useMemo, Fragment, useRef } from "react"
import { useSession } from "next-auth/react"
import toast from "react-hot-toast"
import {
    PageHeader,
    SectionCard,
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

interface ScheduleItem {
    id: string
    kelas: number
    hari: string
    jamKe: number
    waktu: string
    mapel: string
    guru: string | null
    semester: number
}

const DAYS = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat"]

function getSubjectCardStyle(mapel: string): string {
    const m = mapel.toLowerCase()
    if (m.includes("upacara")) return "bg-slate-100 text-slate-800 border-l-slate-500 border-slate-200"
    if (m.includes("indonesia")) return "bg-sky-50 text-sky-900 border-l-sky-600 border-sky-200"
    if (m.includes("ipas")) return "bg-teal-50 text-teal-900 border-l-teal-600 border-teal-200"
    if (m.includes("mtk") || m.includes("matematika")) return "bg-rose-50 text-rose-900 border-l-rose-600 border-rose-200"
    if (m.includes("pancasila")) return "bg-amber-50 text-amber-950 border-l-amber-500 border-amber-200"
    if (m.includes("seni")) return "bg-pink-50 text-pink-900 border-l-pink-600 border-pink-200"
    if (m.includes("sunda")) return "bg-cyan-50 text-cyan-900 border-l-cyan-600 border-cyan-200"
    if (m.includes("pai")) return "bg-emerald-50 text-emerald-900 border-l-emerald-600 border-emerald-200"
    if (m.includes("pjok") || m.includes("senam")) return "bg-orange-50 text-orange-900 border-l-orange-500 border-orange-200"
    if (m.includes("inggris")) return "bg-indigo-50 text-indigo-900 border-l-indigo-600 border-indigo-200"
    if (m.includes("p5")) return "bg-lime-50 text-lime-950 border-l-lime-600 border-lime-200"
    if (m.includes("kaulinan")) return "bg-yellow-50 text-yellow-950 border-l-yellow-500 border-yellow-200"
    if (m.includes("koding")) return "bg-violet-50 text-violet-900 border-l-violet-600 border-violet-200"
    if (m.includes("literasi")) return "bg-[var(--brand-soft)] text-[var(--brand-primary)] border-l-[var(--brand-primary)] border-[#c9ddea]"
    return "bg-white text-[var(--ink-primary)] border-l-slate-400 border-[var(--border-subtle)]"
}

export default function JadwalPage() {
    const { data: session } = useSession()
    const isAdmin = session?.user?.role === "admin"
    const isGuruMapel = session?.user?.role === "guru_mapel"
    const isPengawas = session?.user?.role === "pengawas"
    const isKepsek = session?.user?.role === "kepsek"
    const isGuru = session?.user?.role === "guru" || isGuruMapel
    const canSelectKelas = isAdmin || isGuruMapel || isPengawas || isKepsek
    const isReadOnly = isPengawas || isKepsek
    const canEdit = !isReadOnly && (isAdmin || isGuru)
    const userKelas = session?.user?.kelas

    const [kelas, setKelas] = useState<number>(userKelas || 1)
    const [semester, setSemester] = useState<number>(1)
    const [copying, setCopying] = useState(false)
    const [saving, setSaving] = useState(false)
    const [deleting, setDeleting] = useState(false)
    const initializedSemesterRef = useRef(false)

    // Load active semester from master settings
    useEffect(() => {
        if (initializedSemesterRef.current) return
        initializedSemesterRef.current = true
        fetch("/api/settings/school")
            .then((res) => (res.ok ? res.json() : null))
            .then((data) => {
                if (data?.semesterAktif) {
                    setSemester(Number(data.semesterAktif))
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
    const [loading, setLoading] = useState(true)
    const [isModalOpen, setIsModalOpen] = useState(false)
    const [editingItem, setEditingItem] = useState<Partial<ScheduleItem> | null>(null)

    // Delete confirmation
    const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false)
    const [itemToDelete, setItemToDelete] = useState<string | null>(null)
    const [pendingCopyFromSem, setPendingCopyFromSem] = useState<number | null>(null)

    const fetchSchedule = useCallback(
        async (signal?: AbortSignal) => {
            try {
                setLoading(true)
                const res = await fetch(
                    `/api/jadwal?kelas=${kelas}&semester=${semester}`,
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
            } catch (err) {
                if (err instanceof DOMException && err.name === "AbortError") return
                toast.error("Gagal memuat jadwal")
            } finally {
                if (!signal?.aborted) setLoading(false)
            }
        },
        [kelas, semester]
    )

    useEffect(() => {
        if (!kelas) return
        const controller = new AbortController()
        fetchSchedule(controller.signal)
        return () => controller.abort()
    }, [fetchSchedule, kelas])

    const scheduleMap = useMemo(() => {
        const map = new Map<string, ScheduleItem>()
        for (const item of schedule) {
            map.set(`${item.hari}-${item.jamKe}`, item)
        }
        return map
    }, [schedule])

    const getScheduleItem = (day: string, jam: number) => scheduleMap.get(`${day}-${jam}`)

    const getTimeForRow = (jam: number) => {
        const preset = PRESET_TIMES.find((p) => p.jam === jam)
        if (preset) return preset.waktu
        const item = schedule.find((s) => s.jamKe === jam && s.waktu)
        return item ? item.waktu : ""
    }

    const handleCellClick = (day: string, jam: number) => {
        if (!canEdit) return

        const existing = getScheduleItem(day, jam)
        if (existing) {
            setEditingItem(existing)
        } else {
            const existingTime = getTimeForRow(jam)
            setEditingItem({
                kelas,
                hari: day,
                jamKe: jam,
                waktu: existingTime,
                mapel: "",
                guru: "",
                semester,
            })
        }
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
        try {
            const payload = {
                ...editingItem,
                mapel: editingItem.mapel.trim(),
                waktu: editingItem.waktu?.trim() || "",
                guru: editingItem.guru?.trim() || null,
                kelas,
                semester,
            }

            const res = await fetch("/api/jadwal", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload),
            })

            if (res.ok) {
                toast.success("Jadwal berhasil disimpan")
                setIsModalOpen(false)
                setEditingItem(null)
                fetchSchedule()
            } else {
                const err = await res.json().catch(() => null)
                toast.error(err?.error || "Gagal menyimpan jadwal")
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
                setIsModalOpen(false)
                setEditingItem(null)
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

    const handleCopyFromSemester = (fromSem: number) => {
        if (!canEdit) return
        setPendingCopyFromSem(fromSem)
    }

    const executeCopyFromSemester = async () => {
        if (pendingCopyFromSem === null || copying) return
        const fromSem = pendingCopyFromSem
        try {
            setCopying(true)
            const res = await fetch("/api/jadwal", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    action: "copy_semester",
                    fromSemester: fromSem,
                    toSemester: semester,
                    kelas,
                }),
            })
            const data = await res.json().catch(() => ({}))
            if (res.ok) {
                toast.success(data.message || "Jadwal berhasil disalin")
                setPendingCopyFromSem(null)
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

    const handleExport = () => {
        window.open(`/api/jadwal/export?kelas=${kelas}&semester=${semester}`, "_blank")
    }

    return (
        <div className="space-y-6">
            <PageHeader
                eyebrow="Penjadwalan KBM"
                title={`Jadwal Pelajaran Kelas ${kelas}`}
                description={
                    isReadOnly
                        ? "Pemantauan jadwal mata pelajaran mingguan (Senin – Jumat)"
                        : "Klik slot mana saja pada matriks jadwal untuk menambah atau mengubah mata pelajaran"
                }
                badge={
                    <div className="flex flex-wrap items-center gap-1.5">
                        <StatusBadge tone="brand" dot>
                            Semester {semester}
                        </StatusBadge>
                        {!loading && (
                            <StatusBadge tone="neutral">
                                {schedule.length} slot terisi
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
                        <SelectKelas
                            value={kelas}
                            onChange={setKelas}
                            disabled={!canSelectKelas}
                            label=""
                        />

                        {/* Semester Switcher */}
                        <div className="inline-flex rounded-[10px] border border-[var(--border-strong)] bg-white p-0.5 shadow-2xs">
                            <button
                                type="button"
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
                            variant="success"
                            onClick={handleExport}
                            icon={
                                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                                    <polyline points="7 10 12 15 17 10" />
                                    <line x1="12" y1="15" x2="12" y2="3" />
                                </svg>
                            }
                        >
                            Export Excel
                        </Button>
                    </div>
                }
            />

            {/* Empty Semester Notification & Copy Action */}
            {schedule.length === 0 && !loading && (
                <div className="p-4 rounded-[14px] bg-amber-50/80 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-amber-950 text-sm">
                    <div className="flex items-start gap-2.5">
                        <svg className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                        </svg>
                        <span>
                            Belum ada jadwal pelajaran untuk{" "}
                            <strong>
                                Kelas {kelas} – Semester {semester}
                            </strong>
                            . Klik slot kosong di tabel atau salin dari semester lain.
                        </span>
                    </div>
                    {canEdit && !isGuruMapel && (
                        <Button
                            variant="secondary"
                            size="sm"
                            loading={copying}
                            onClick={() => handleCopyFromSemester(semester === 1 ? 2 : 1)}
                            className="shrink-0"
                        >
                            {copying
                                ? "Menyalin..."
                                : `Salin dari Semester ${semester === 1 ? 2 : 1}`}
                        </Button>
                    )}
                </div>
            )}

            {/* Schedule Matrix */}
            <SectionCard
                title={`Matriks Jadwal Mingguan — Kelas ${kelas} (Semester ${semester})`}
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
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm border-collapse">
                            <thead>
                                <tr className="bg-slate-50 border-b border-[var(--border-subtle)]">
                                    <th className="border-r border-[var(--border-subtle)] px-2.5 py-3 font-bold text-[11px] uppercase tracking-wider text-[var(--ink-muted)] w-12 text-center">
                                        Jam
                                    </th>
                                    <th className="border-r border-[var(--border-subtle)] px-3 py-3 font-bold text-[11px] uppercase tracking-wider text-[var(--ink-muted)] w-28 text-center">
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
                                {PRESET_TIMES.map((row) => (
                                    <Fragment key={row.jam}>
                                        {row.jam === 5 && (
                                            <tr className="bg-slate-100/90">
                                                <td
                                                    className="border-r border-[var(--border-subtle)] px-2 py-2 text-center font-mono text-xs font-bold tabular-nums text-[var(--ink-secondary)]"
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
                                            <td className="border-r border-[var(--border-subtle)] px-2 py-2 text-center font-mono font-bold tabular-nums text-xs text-[var(--ink-muted)]">
                                                {row.jam === 0 ? "0" : row.jam}
                                            </td>
                                            <td className="border-r border-[var(--border-subtle)] px-2 py-2 text-center font-mono tabular-nums text-xs text-[var(--ink-secondary)] whitespace-nowrap">
                                                {row.waktu}
                                            </td>
                                            {DAYS.map((day) => {
                                                const item = getScheduleItem(day, row.jam)
                                                return (
                                                    <td
                                                        key={day}
                                                        onClick={
                                                            canEdit
                                                                ? () => handleCellClick(day, row.jam)
                                                                : undefined
                                                        }
                                                        className={`border-r last:border-r-0 border-[var(--border-subtle)] p-1.5 align-middle h-[72px] group ${
                                                            canEdit
                                                                ? "cursor-pointer hover:bg-slate-50"
                                                                : "cursor-default"
                                                        }`}
                                                    >
                                                        {item ? (
                                                            <div
                                                                className={`h-full min-h-[58px] px-2.5 py-2 rounded-[9px] border border-l-[3px] flex flex-col justify-center text-left transition-all ${getSubjectCardStyle(
                                                                    item.mapel
                                                                )} ${
                                                                    canEdit
                                                                        ? "group-hover:shadow-xs group-hover:brightness-[0.98]"
                                                                        : ""
                                                                }`}
                                                            >
                                                                <span className="text-xs font-bold leading-snug line-clamp-2">
                                                                    {item.mapel}
                                                                </span>
                                                                {item.guru && (
                                                                    <span className="text-[10.5px] opacity-80 truncate mt-0.5">
                                                                        {item.guru}
                                                                    </span>
                                                                )}
                                                            </div>
                                                        ) : canEdit ? (
                                                            <div className="w-full h-full min-h-[58px] rounded-[9px] border border-dashed border-transparent group-hover:border-[var(--border-strong)] group-hover:bg-slate-50/80 flex items-center justify-center transition-all">
                                                                <span
                                                                    className="text-xs font-semibold text-slate-300 group-hover:text-[var(--brand-primary)] transition-colors"
                                                                    aria-hidden="true"
                                                                >
                                                                    + Tambah
                                                                </span>
                                                            </div>
                                                        ) : (
                                                            <div className="w-full h-full min-h-[58px] flex items-center justify-center text-slate-200 text-xs">
                                                                —
                                                            </div>
                                                        )}
                                                    </td>
                                                )
                                            })}
                                        </tr>
                                    </Fragment>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </SectionCard>

            {/* Edit / Add Modal */}
            <Modal
                isOpen={isModalOpen && Boolean(editingItem)}
                onClose={() => {
                    setIsModalOpen(false)
                    setEditingItem(null)
                }}
                title={editingItem?.id ? "Edit Slot Jadwal" : "Tambah Slot Jadwal"}
                description={`Kelas ${kelas} • Semester ${semester}`}
                maxWidth="md"
            >
                {editingItem && (
                    <form onSubmit={handleSave} className="space-y-4">
                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1">
                                    Hari
                                </label>
                                <input
                                    type="text"
                                    value={editingItem.hari || ""}
                                    disabled
                                    className="input-field bg-slate-100 text-[var(--ink-muted)] font-semibold"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1">
                                    Jam Ke (0–9)
                                </label>
                                <input
                                    type="number"
                                    min={0}
                                    max={9}
                                    value={editingItem.jamKe ?? 0}
                                    onChange={(e) =>
                                        setEditingItem({
                                            ...editingItem,
                                            jamKe: Math.min(9, Math.max(0, Number(e.target.value) || 0)),
                                        })
                                    }
                                    className="input-field font-mono tabular-nums"
                                />
                            </div>
                        </div>

                        <div>
                            <label className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1">
                                Waktu (Contoh: 07.00 - 07.35)
                            </label>
                            <input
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
                            <label className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1">
                                Mata Pelajaran
                            </label>
                            <input
                                type="text"
                                value={editingItem.mapel || ""}
                                onChange={(e) =>
                                    setEditingItem({ ...editingItem, mapel: e.target.value })
                                }
                                className="input-field"
                                placeholder="Contoh: Matematika"
                                required
                            />
                        </div>

                        <div>
                            <label className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1">
                                Guru Pengampu (Opsional)
                            </label>
                            <input
                                type="text"
                                value={editingItem.guru || ""}
                                onChange={(e) =>
                                    setEditingItem({ ...editingItem, guru: e.target.value })
                                }
                                className="input-field"
                                placeholder="Nama Guru Pengampu"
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
                                <Button
                                    variant="outline"
                                    onClick={() => {
                                        setIsModalOpen(false)
                                        setEditingItem(null)
                                    }}
                                >
                                    Batal
                                </Button>
                                <Button type="submit" variant="primary" loading={saving}>
                                    {saving ? "Menyimpan..." : "Simpan"}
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
                open={pendingCopyFromSem !== null}
                title="Salin Jadwal Antar Semester"
                message={`Salin semua jadwal dari Semester ${pendingCopyFromSem ?? ""} ke Semester ${semester}?\nJadwal di Semester ${semester} yang bertabrakan akan ditimpa.`}
                confirmLabel="Ya, Salin Jadwal"
                variant="warning"
                loading={copying}
                onConfirm={executeCopyFromSemester}
                onCancel={() => setPendingCopyFromSem(null)}
            />
        </div>
    )
}
