"use client"

import { useState, useEffect, useCallback, useRef } from "react"
import { useSession } from "next-auth/react"
import { useRouter } from "next/navigation"
import toast from "react-hot-toast"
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

interface ActivityLog {
    id: string
    action: string
    details: string
    metadata: string | null
    ipAddress: string | null
    createdAt: string
    user: {
        name: string
        username: string
        role: string
    }
}

interface Pagination {
    total: number
    page: number
    limit: number
    totalPages: number
}

const ACTION_LABELS: Record<string, { label: string; tone: StatusTone }> = {
    LOGIN: { label: "Login", tone: "info" },
    LOGOUT: { label: "Logout", tone: "neutral" },
    CREATE: { label: "Tambah", tone: "success" },
    UPDATE: { label: "Update", tone: "warning" },
    DELETE: { label: "Hapus", tone: "danger" },
    EXPORT: { label: "Export", tone: "purple" },
    EXPORT_BACKUP: { label: "Backup DB", tone: "brand" },
    IMPORT: { label: "Import", tone: "info" },
    IMPORT_SISWA: { label: "Import Siswa", tone: "info" },
    IMPORT_BACKUP: { label: "Import Backup", tone: "brand" },
    RESET: { label: "Reset", tone: "danger" },
    RESET_ABSENSI: { label: "Reset Absensi", tone: "danger" },
    RESET_NILAI: { label: "Reset Nilai", tone: "danger" },
    RESET_JURNAL: { label: "Reset Jurnal", tone: "danger" },
    CLEAR_LOGS: { label: "Bersihkan Log", tone: "danger" },
    BACKUP: { label: "Backup", tone: "brand" },
    RESTORE_BACKUP: { label: "Restore Backup", tone: "brand" },
    KENAIKAN_KELAS: { label: "Kenaikan Kelas", tone: "success" },
}

const FILTER_OPTIONS = [
    { value: "LOGIN", label: "Login" },
    { value: "LOGOUT", label: "Logout" },
    { value: "CREATE", label: "Tambah" },
    { value: "UPDATE", label: "Update" },
    { value: "DELETE", label: "Hapus" },
    { value: "IMPORT", label: "Import" },
    { value: "EXPORT", label: "Export" },
    { value: "BACKUP", label: "Backup DB" },
    { value: "RESTORE_BACKUP", label: "Restore Backup" },
    { value: "RESET", label: "Reset Data" },
    { value: "CLEAR_LOGS", label: "Bersihkan Log" },
    { value: "KENAIKAN_KELAS", label: "Kenaikan Kelas" },
]

function formatRoleLabel(role: string) {
    switch (role) {
        case "admin":
            return "Administrator"
        case "kepsek":
            return "Kepala Sekolah"
        case "pengawas":
            return "Pengawas"
        case "guru_mapel":
            return "Guru Mapel"
        case "guru":
            return "Wali Kelas / Guru"
        default:
            return role
    }
}

export default function ActivityLogPage() {
    const { data: session, status: sessionStatus } = useSession()
    const router = useRouter()
    const isAdmin = session?.user?.role === "admin"

    const [logs, setLogs] = useState<ActivityLog[]>([])
    const [pagination, setPagination] = useState<Pagination | null>(null)
    const [loading, setLoading] = useState(true)
    const [page, setPage] = useState(1)
    const [filterAction, setFilterAction] = useState("")
    const [searchQuery, setSearchQuery] = useState("")
    const [debouncedSearch, setDebouncedSearch] = useState("")
    const [showClearMenu, setShowClearMenu] = useState(false)
    const [pendingClearDays, setPendingClearDays] = useState<number | null>(null)
    const [clearing, setClearing] = useState(false)
    const [selectedLog, setSelectedLog] = useState<ActivityLog | null>(null)

    const clearMenuRef = useRef<HTMLDivElement>(null)
    const fetchSeqRef = useRef(0)

    // Debounce search query (350ms) and reset page to 1 when search changes
    useEffect(() => {
        const trimmed = searchQuery.trim()
        const timer = window.setTimeout(() => {
            setDebouncedSearch((prev) => {
                if (prev !== trimmed) {
                    setPage(1)
                }
                return trimmed
            })
        }, 350)
        return () => window.clearTimeout(timer)
    }, [searchQuery])

    useEffect(() => {
        if (sessionStatus === "loading") return
        if (session && !isAdmin) {
            toast.error("Akses ditolak. Hanya admin yang dapat mengakses Log Aktivitas.")
            router.push("/dashboard")
        }
    }, [session, sessionStatus, isAdmin, router])

    // Close clear menu on outside click or Escape
    useEffect(() => {
        if (!showClearMenu) return
        const handleClickOutside = (e: MouseEvent) => {
            if (clearMenuRef.current && !clearMenuRef.current.contains(e.target as Node)) {
                setShowClearMenu(false)
            }
        }
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape") setShowClearMenu(false)
        }
        document.addEventListener("mousedown", handleClickOutside)
        window.addEventListener("keydown", handleKeyDown)
        return () => {
            document.removeEventListener("mousedown", handleClickOutside)
            window.removeEventListener("keydown", handleKeyDown)
        }
    }, [showClearMenu])

    const fetchLogs = useCallback(async () => {
        const seq = ++fetchSeqRef.current
        setLoading(true)
        try {
            const params = new URLSearchParams({ page: page.toString(), limit: "30" })
            if (filterAction) params.set("action", filterAction)
            if (debouncedSearch) params.set("search", debouncedSearch)

            const res = await fetch(`/api/activity-log?${params}`, { cache: "no-store" })
            if (seq !== fetchSeqRef.current) return
            if (res.ok) {
                const data = await res.json()
                setLogs(Array.isArray(data.logs) ? data.logs : [])
                setPagination(data.pagination || null)
            } else {
                toast.error("Gagal memuat log aktivitas")
            }
        } catch {
            if (seq === fetchSeqRef.current) {
                toast.error("Gagal memuat log aktivitas")
            }
        } finally {
            if (seq === fetchSeqRef.current) {
                setLoading(false)
            }
        }
    }, [page, filterAction, debouncedSearch])

    useEffect(() => {
        if (isAdmin) fetchLogs()
    }, [isAdmin, fetchLogs])

    const executeClearOldLogs = async () => {
        if (!pendingClearDays) return
        const days = pendingClearDays
        setClearing(true)
        try {
            const res = await fetch(`/api/activity-log?daysOld=${days}`, { method: "DELETE" })
            const result = await res.json().catch(() => ({}))
            if (res.ok) {
                toast.success(result.message || "Log lama berhasil dibersihkan")
                setPendingClearDays(null)
                setPage(1)
                fetchLogs()
            } else {
                toast.error(result.error || "Gagal menghapus log")
            }
        } catch {
            toast.error("Gagal menghapus log")
        } finally {
            setClearing(false)
        }
    }

    const formatDate = (dateString: string) => {
        const date = new Date(dateString)
        return date.toLocaleString("id-ID", {
            day: "2-digit",
            month: "short",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit",
        })
    }

    const getActionDisplay = (action: string): { label: string; tone: StatusTone } => {
        return ACTION_LABELS[action] || { label: action, tone: "neutral" }
    }

    if (sessionStatus === "loading") {
        return (
            <div className="space-y-6">
                <StatCardSkeleton count={3} />
                <TableSkeleton rows={8} cols={5} />
            </div>
        )
    }

    if (!isAdmin) {
        return (
            <div className="surface-card mt-6">
                <EmptyState
                    title="Akses Ditolak"
                    description="Hanya administrator yang dapat memantau riwayat log aktivitas sistem."
                    icon={
                        <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" />
                        </svg>
                    }
                />
            </div>
        )
    }

    const safeTotalPages = Math.max(1, pagination?.totalPages ?? 1)
    const criticalCountOnPage = logs.filter((l) =>
        l.action.startsWith("DELETE") || l.action.startsWith("RESET") || l.action === "CLEAR_LOGS"
    ).length

    return (
        <div className="space-y-6">
            <PageHeader
                eyebrow="Audit & Keamanan Sistem"
                title="Log Aktivitas"
                description="Jejak audit seluruh aktivitas login, perubahan data, impor/ekspor, backup, dan reset sistem."
                actions={
                    <div className="flex items-center gap-2">
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={fetchLogs}
                            icon={
                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0013.803-3.7M4.031 9.865a8.25 8.25 0 0113.803-3.7l3.181 3.182m0-4.991v4.99" />
                                </svg>
                            }
                        >
                            Muat Ulang
                        </Button>
                        <div className="relative" ref={clearMenuRef}>
                            <Button
                                variant="danger"
                                size="sm"
                                aria-haspopup="menu"
                                aria-expanded={showClearMenu}
                                onClick={() => setShowClearMenu((prev) => !prev)}
                                icon={
                                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0" />
                                    </svg>
                                }
                            >
                                Bersihkan Log
                            </Button>
                            {showClearMenu && (
                                <div
                                    role="menu"
                                    className="absolute right-0 top-full mt-1.5 bg-white border border-[var(--border-subtle)] rounded-xl shadow-[var(--shadow-modal)] p-1.5 z-20 min-w-[180px]"
                                >
                                    {[7, 30, 90].map((days) => (
                                        <button
                                            key={days}
                                            type="button"
                                            role="menuitem"
                                            onClick={() => {
                                                setShowClearMenu(false)
                                                setPendingClearDays(days)
                                            }}
                                            className="w-full text-left px-3 py-2 text-xs font-semibold text-[var(--ink-secondary)] hover:bg-rose-50 hover:text-rose-700 rounded-lg transition-colors cursor-pointer"
                                        >
                                            Hapus log &gt; {days} hari
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>
                    </div>
                }
            />

            {/* Summary StatCards */}
            {loading && !pagination ? (
                <StatCardSkeleton count={3} />
            ) : (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <StatCard
                        label="Total Rekaman Audit"
                        value={pagination?.total ?? logs.length}
                        hint={
                            filterAction && debouncedSearch
                                ? `Aksi: ${getActionDisplay(filterAction).label} • Cari: "${debouncedSearch}"`
                                : filterAction
                                    ? `Difilter: ${getActionDisplay(filterAction).label}`
                                    : debouncedSearch
                                        ? `Hasil pencarian "${debouncedSearch}"`
                                        : "Seluruh aktivitas terekam"
                        }
                        tone="brand"
                        icon={
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h3.75M9 15h3.75M9 18h3.75m3 .75H18a2.25 2.25 0 002.25-2.25V6.108c0-1.135-.845-2.098-1.976-2.192a48.424 48.424 0 00-1.123-.08m-5.801 0c-.065.21-.1.433-.1.664 0 .414.336.75.75.75h4.5a.75.75 0 00.75-.75 2.25 2.25 0 00-.1-.664m-5.8 0A2.251 2.251 0 0113.5 2.25H15c1.012 0 1.867.668 2.15 1.586m-5.8 0c-.376.023-.75.05-1.124.08C9.095 4.01 8.25 4.973 8.25 6.108V8.25m0 0H4.875c-.621 0-1.125.504-1.125 1.125v11.25c0 .621.504 1.125 1.125 1.125h9.75c.621 0 1.125-.504 1.125-1.125V9.375c0-.621-.504-1.125-1.125-1.125H8.25z" />
                            </svg>
                        }
                    />
                    <StatCard
                        label="Halaman Aktif"
                        value={`${pagination?.page ?? page} / ${safeTotalPages}`}
                        hint={`${logs.length} entri pada halaman ini`}
                        tone="info"
                        icon={
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m0 12.75h7.5m-7.5 3H12M10.5 2.25H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z" />
                            </svg>
                        }
                    />
                    <StatCard
                        label="Aksi Sensitif (Halaman Ini)"
                        value={criticalCountOnPage}
                        hint="Hapus data, reset & bersihkan log"
                        tone={criticalCountOnPage > 0 ? "danger" : "success"}
                        icon={
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m0-10.036A11.959 11.959 0 013.598 6 11.99 11.99 0 003 9.75c0 5.592 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.57-.598-3.75h-.152c-3.196 0-6.1-1.249-8.25-3.286zm0 13.036h.008v.008H12v-.008z" />
                            </svg>
                        }
                    />
                </div>
            )}

            {/* Filter & Search Bar */}
            <div className="surface-card p-4">
                <div className="flex flex-col sm:flex-row gap-3 sm:items-center justify-between">
                    <div className="relative flex-1 w-full max-w-md self-start sm:self-center">
                        <svg
                            className="w-4 h-4 text-[var(--ink-subtle)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="currentColor"
                            strokeWidth={2}
                        >
                            <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
                        </svg>
                        <input
                            type="text"
                            aria-label="Cari log aktivitas di seluruh riwayat"
                            placeholder="Cari detail aktivitas di seluruh riwayat..."
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            className="input-field pl-9 pr-8"
                        />
                        {searchQuery && (
                            <button
                                type="button"
                                onClick={() => setSearchQuery("")}
                                aria-label="Hapus filter cepat"
                                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-[var(--ink-primary)] cursor-pointer"
                            >
                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                                </svg>
                            </button>
                        )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                        <select
                            aria-label="Filter jenis aksi log"
                            value={filterAction}
                            onChange={(e) => {
                                setFilterAction(e.target.value)
                                setPage(1)
                            }}
                            className="input-field w-auto min-w-[175px] font-semibold cursor-pointer"
                        >
                            <option value="">Semua Jenis Aksi</option>
                            {FILTER_OPTIONS.map(({ value, label }) => (
                                <option key={value} value={value}>
                                    {label}
                                </option>
                            ))}
                        </select>
                        {(filterAction || searchQuery) && (
                            <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => {
                                    setFilterAction("")
                                    setSearchQuery("")
                                    setPage(1)
                                }}
                            >
                                Reset
                            </Button>
                        )}
                    </div>
                </div>
            </div>

            {/* Scannable Audit Table */}
            {loading ? (
                <TableSkeleton rows={8} cols={5} />
            ) : logs.length === 0 ? (
                <div className="surface-card">
                    <EmptyState
                        title={filterAction || debouncedSearch ? "Tidak ada log yang cocok" : "Belum ada log aktivitas"}
                        description={
                            filterAction || debouncedSearch
                                ? "Coba pilih jenis aksi lain atau hapus kata kunci pencarian."
                                : "Aktivitas pengguna akan tercatat secara otomatis saat sistem digunakan."
                        }
                        action={
                            filterAction || searchQuery ? (
                                <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => {
                                        setFilterAction("")
                                        setSearchQuery("")
                                        setDebouncedSearch("")
                                        setPage(1)
                                    }}
                                >
                                    Reset Filter
                                </Button>
                            ) : undefined
                        }
                    />
                </div>
            ) : (
                <div className="surface-card overflow-hidden">
                    <div className="overflow-x-auto">
                        <table className="table-ledger">
                            <thead>
                                <tr>
                                    <th className="w-40">Waktu</th>
                                    <th className="min-w-[190px]">Pengguna</th>
                                    <th className="w-36">Aksi</th>
                                    <th>Detail Aktivitas</th>
                                    <th className="w-32">Alamat IP</th>
                                </tr>
                            </thead>
                            <tbody>
                                {logs.map((log) => {
                                    const actionDisplay = getActionDisplay(log.action)
                                    return (
                                        <tr key={log.id}>
                                            <td className="font-mono text-xs text-[var(--ink-muted)] whitespace-nowrap tabular-nums">
                                                {formatDate(log.createdAt)}
                                            </td>
                                            <td>
                                                <div className="flex items-center gap-2.5">
                                                    <div className="w-8 h-8 rounded-full bg-[var(--brand-soft)] border border-[#cfe0ec] flex items-center justify-center text-xs font-bold text-[var(--brand-primary)] shrink-0">
                                                        {log.user.name.charAt(0).toUpperCase()}
                                                    </div>
                                                    <div className="min-w-0">
                                                        <p className="font-semibold text-sm text-[var(--ink-primary)] truncate">
                                                            {log.user.name}
                                                        </p>
                                                        <p className="text-[11px] text-[var(--ink-muted)] truncate">
                                                            {formatRoleLabel(log.user.role)}
                                                        </p>
                                                    </div>
                                                </div>
                                            </td>
                                            <td>
                                                <StatusBadge tone={actionDisplay.tone} dot size="xs">
                                                    {actionDisplay.label}
                                                </StatusBadge>
                                            </td>
                                            <td>
                                                <div className="flex items-start justify-between gap-2 max-w-[420px]">
                                                    <p
                                                        className="text-sm text-[var(--ink-secondary)] line-clamp-2 leading-snug"
                                                        title={log.details || ""}
                                                    >
                                                        {log.details || "-"}
                                                    </p>
                                                    {(log.metadata || (log.details && log.details.length > 90)) && (
                                                        <button
                                                            type="button"
                                                            onClick={() => setSelectedLog(log)}
                                                            className="text-[11px] font-semibold text-[var(--brand-primary)] hover:underline shrink-0 cursor-pointer"
                                                        >
                                                            Detail
                                                        </button>
                                                    )}
                                                </div>
                                            </td>
                                            <td className="font-mono text-xs text-[var(--ink-muted)] whitespace-nowrap tabular-nums">
                                                {log.ipAddress || "-"}
                                            </td>
                                        </tr>
                                    )
                                })}
                            </tbody>
                        </table>
                    </div>

                    {pagination && pagination.totalPages > 1 && (
                        <div className="px-5 py-3.5 border-t border-[var(--border-subtle)] bg-slate-50/70 flex flex-col sm:flex-row items-center justify-between gap-3">
                            <p className="text-xs text-[var(--ink-muted)] tabular-nums">
                                Halaman <strong className="text-[var(--ink-primary)]">{pagination.page}</strong> dari{" "}
                                <strong className="text-[var(--ink-primary)]">{safeTotalPages}</strong> ({pagination.total} total log)
                            </p>
                            <div className="flex items-center gap-1.5">
                                <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                                    disabled={page === 1}
                                >
                                    Sebelumnya
                                </Button>
                                {(() => {
                                    const maxVisible = 5
                                    const half = Math.floor(maxVisible / 2)
                                    let startPage = Math.max(1, page - half)
                                    const endPage = Math.min(safeTotalPages, startPage + maxVisible - 1)
                                    startPage = Math.max(1, endPage - maxVisible + 1)
                                    return Array.from({ length: endPage - startPage + 1 }, (_, i) => {
                                        const pageNum = startPage + i
                                        return (
                                            <button
                                                key={pageNum}
                                                type="button"
                                                onClick={() => setPage(pageNum)}
                                                className={`w-8 h-8 rounded-[10px] text-xs font-semibold tabular-nums transition-colors cursor-pointer ${
                                                    page === pageNum
                                                        ? "bg-[var(--brand-primary)] text-white"
                                                        : "bg-white border border-[var(--border-subtle)] text-[var(--ink-secondary)] hover:bg-slate-50"
                                                }`}
                                            >
                                                {pageNum}
                                            </button>
                                        )
                                    })
                                })()}
                                <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => setPage((p) => Math.min(safeTotalPages, p + 1))}
                                    disabled={page >= safeTotalPages}
                                >
                                    Berikutnya
                                </Button>
                            </div>
                        </div>
                    )}
                </div>
            )}

            {/* Log Detail Modal */}
            <Modal
                isOpen={selectedLog !== null}
                onClose={() => setSelectedLog(null)}
                title="Detail Log Aktivitas"
                description={selectedLog ? formatDate(selectedLog.createdAt) : undefined}
                maxWidth="lg"
            >
                {selectedLog && (
                    <div className="space-y-4">
                        <div className="grid grid-cols-2 gap-3 p-3.5 rounded-xl bg-slate-50 border border-[var(--border-subtle)] text-xs">
                            <div>
                                <span className="text-[var(--ink-muted)] block">Pengguna</span>
                                <span className="font-semibold text-[var(--ink-primary)]">
                                    {selectedLog.user.name} ({selectedLog.user.username})
                                </span>
                            </div>
                            <div>
                                <span className="text-[var(--ink-muted)] block">Aksi &amp; IP</span>
                                <div className="flex items-center gap-2 mt-0.5">
                                    <StatusBadge tone={getActionDisplay(selectedLog.action).tone} size="xs">
                                        {getActionDisplay(selectedLog.action).label}
                                    </StatusBadge>
                                    <span className="font-mono text-[var(--ink-muted)]">{selectedLog.ipAddress || "-"}</span>
                                </div>
                            </div>
                        </div>

                        <div>
                            <p className="text-xs font-semibold text-[var(--ink-muted)] uppercase tracking-wider mb-1">
                                Ringkasan Detail
                            </p>
                            <p className="text-sm text-[var(--ink-primary)] leading-relaxed whitespace-pre-wrap">
                                {selectedLog.details || "-"}
                            </p>
                        </div>

                        {selectedLog.metadata && (
                            <div>
                                <p className="text-xs font-semibold text-[var(--ink-muted)] uppercase tracking-wider mb-1">
                                    Metadata
                                </p>
                                <pre className="p-3.5 rounded-xl bg-slate-900 text-slate-100 text-xs font-mono overflow-x-auto max-h-60">
                                    {(() => {
                                        try {
                                            return JSON.stringify(JSON.parse(selectedLog.metadata), null, 2)
                                        } catch {
                                            return selectedLog.metadata
                                        }
                                    })()}
                                </pre>
                            </div>
                        )}

                        <div className="flex justify-end pt-2 border-t border-[var(--border-subtle)]">
                            <Button variant="outline" size="sm" onClick={() => setSelectedLog(null)}>
                                Tutup
                            </Button>
                        </div>
                    </div>
                )}
            </Modal>

            <ConfirmDialog
                open={pendingClearDays !== null}
                title="Bersihkan Log Aktivitas"
                message={`Hapus semua log yang lebih lama dari ${pendingClearDays ?? 30} hari?\n\nAksi ini tidak dapat dibatalkan.`}
                confirmLabel="Ya, Hapus Log"
                variant="danger"
                loading={clearing}
                onConfirm={executeClearOldLogs}
                onCancel={() => setPendingClearDays(null)}
            />
        </div>
    )
}
