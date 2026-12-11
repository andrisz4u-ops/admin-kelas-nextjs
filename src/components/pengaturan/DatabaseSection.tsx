"use client"

import React, { useState } from "react"
import toast from "react-hot-toast"
import { DbInfo } from "./types"
import { getWIBDateString } from "@/lib/dateUtils"
import { SectionCard, Button, StatusBadge, ConfirmDialog, StatCardSkeleton } from "@/components/ui"

interface DatabaseSectionProps {
    dbInfo: DbInfo | null
    dbLoading: boolean
    fetchDbInfo: () => void
    onOpenKenaikanKelas: () => void
}

export function DatabaseSection({
    dbInfo,
    dbLoading,
    fetchDbInfo,
    onOpenKenaikanKelas,
}: DatabaseSectionProps) {
    const [exporting, setExporting] = useState(false)
    const [validatingRestore, setValidatingRestore] = useState(false)
    const [restorePayload, setRestorePayload] = useState<Record<string, unknown> | null>(null)
    const [restorePreview, setRestorePreview] = useState<{
        version: string
        exportDate: string | null
        counts: Record<string, number>
    } | null>(null)
    const [restoring, setRestoring] = useState(false)
    const [pendingAction, setPendingAction] = useState<{ action: string; title: string; message: string } | null>(null)
    const [resetting, setResetting] = useState(false)

    const handleExportBackup = async () => {
        if (exporting) return
        setExporting(true)
        try {
            const res = await fetch("/api/settings/database", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action: "export-backup" }),
            })
            if (res.ok) {
                const backup = await res.json()
                const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" })
                const url = URL.createObjectURL(blob)
                const a = document.createElement("a")
                a.href = url
                a.download = `backup_admkelas_${getWIBDateString()}.json`
                document.body.appendChild(a)
                a.click()
                URL.revokeObjectURL(url)
                document.body.removeChild(a)
                toast.success("Backup 17 tabel berhasil diunduh!")
            } else {
                const err = await res.json().catch(() => null)
                toast.error(err?.error || "Gagal membuat backup")
            }
        } catch {
            toast.error("Gagal membuat backup")
        } finally {
            setExporting(false)
        }
    }

    const handleSelectRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0]
        e.target.value = ""
        if (!file || validatingRestore) return
        if (!file.name.toLowerCase().endsWith(".json")) {
            toast.error("File backup harus berformat .json")
            return
        }
        if (file.size > 15 * 1024 * 1024) {
            toast.error("Ukuran file backup maksimal 15 MB")
            return
        }
        setValidatingRestore(true)
        try {
            const text = await file.text()
            const parsed = JSON.parse(text)
            const res = await fetch("/api/settings/database", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action: "restore-backup", backupPayload: parsed, dryRun: true }),
            })
            const result = await res.json().catch(() => ({}))
            if (res.ok && result.preview) {
                setRestorePayload(parsed)
                setRestorePreview(result.preview)
                toast.success("Dry-run valid! Periksa pratinjau sebelum memulihkan.")
            } else {
                toast.error(result.error || "File backup tidak valid")
            }
        } catch {
            toast.error("Gagal membaca file JSON backup")
        } finally {
            setValidatingRestore(false)
        }
    }

    const executeRestore = async () => {
        if (!restorePayload || restoring) return
        setRestoring(true)
        try {
            const res = await fetch("/api/settings/database", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action: "restore-backup", backupPayload: restorePayload, dryRun: false }),
            })
            const result = await res.json().catch(() => ({}))
            if (res.ok) {
                toast.success(result.message || "Restore backup berhasil!")
                setRestorePayload(null)
                setRestorePreview(null)
                fetchDbInfo()
            } else {
                toast.error(result.error || "Restore backup gagal")
            }
        } catch {
            toast.error("Terjadi kesalahan saat memulihkan backup")
        } finally {
            setRestoring(false)
        }
    }

    const executeDbAction = async () => {
        if (!pendingAction || resetting) return
        const { action } = pendingAction
        setResetting(true)
        try {
            const res = await fetch("/api/settings/database", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action }),
            })
            const result = await res.json().catch(() => ({}))
            if (res.ok) {
                toast.success(result.message || "Operasi database berhasil")
                setPendingAction(null)
                fetchDbInfo()
            } else {
                toast.error(result.error || "Operasi gagal")
            }
        } catch {
            toast.error("Terjadi kesalahan saat menjalankan operasi database")
        } finally {
            setResetting(false)
        }
    }

    return (
        <>
            <SectionCard
                title="Maintenance & Backup Database"
                description="Statistik tabel, backup 17 tabel ke JSON, dry-run restore aman, dan zona reset data."
                icon={
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M20.25 6.375c0 2.278-3.694 4.125-8.25 4.125S3.75 8.653 3.75 6.375m16.5 0c0-2.278-3.694-4.125-8.25-4.125S3.75 4.097 3.75 6.375m16.5 0v11.25c0 2.278-3.694 4.125-8.25 4.125s-8.25-1.847-8.25-4.125V6.375m16.5 0v3.75m-16.5-3.75v3.75m16.5 0v3.75C20.25 16.153 16.556 18 12 18s-8.25-1.847-8.25-4.125v-3.75m16.5 0c0 2.278-3.694 4.125-8.25 4.125s-8.25-1.847-8.25-4.125" />
                    </svg>
                }
                actions={
                    <Button variant="outline" size="sm" loading={dbLoading} onClick={fetchDbInfo}>
                        Refresh Statistik
                    </Button>
                }
            >
                <div className="space-y-6">
                    {/* Database Stats */}
                    {dbLoading ? (
                        <StatCardSkeleton count={4} />
                    ) : dbInfo ? (
                        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
                            {Object.entries(dbInfo.counts).map(([key, value]) => (
                                <div
                                    key={key}
                                    className="p-3 bg-slate-50/90 border border-[var(--border-subtle)] rounded-xl text-center"
                                >
                                    <p className="font-mono text-xl font-bold text-[var(--ink-primary)] tabular-nums">
                                        {value.toLocaleString("id-ID")}
                                    </p>
                                    <p className="text-[11px] font-semibold text-[var(--ink-muted)] capitalize mt-0.5">
                                        {key}
                                    </p>
                                </div>
                            ))}
                        </div>
                    ) : null}

                    {/* Backup & Restore Card */}
                    <div className="p-5 bg-[var(--brand-soft)]/70 rounded-xl border border-[#cfe0ec] space-y-4">
                        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                            <div>
                                <div className="flex items-center gap-2">
                                    <h3 className="font-display text-sm font-bold text-[var(--brand-primary)]">
                                        Backup &amp; Restore Database (17 Tabel)
                                    </h3>
                                    <StatusBadge tone="brand" size="xs">Non-Destruktif</StatusBadge>
                                </div>
                                <p className="text-xs text-[var(--ink-secondary)] mt-1 leading-relaxed">
                                    Unduh seluruh 17 tabel database ke berkas JSON, atau uji &amp; pulihkan dari berkas backup secara aman tanpa menimpa akun user.
                                </p>
                            </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2.5">
                            <Button
                                variant="primary"
                                size="sm"
                                loading={exporting}
                                onClick={handleExportBackup}
                                icon={
                                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" />
                                    </svg>
                                }
                            >
                                Download Backup (.json)
                            </Button>

                            <label
                                className={`inline-flex items-center justify-center font-semibold rounded-[10px] transition-all duration-150 border border-[var(--border-strong)] bg-white text-[var(--brand-primary)] hover:bg-slate-50 shadow-2xs text-xs px-3 py-1.5 gap-1.5 min-h-[32px] ${
                                    validatingRestore ? "opacity-50 pointer-events-none" : "cursor-pointer"
                                }`}
                            >
                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5m-13.5-9L12 3m0 0l4.5 4.5M12 3v13.5" />
                                </svg>
                                <span>{validatingRestore ? "Memvalidasi Dry-Run..." : "Pilih File Restore (.json)"}</span>
                                <input
                                    type="file"
                                    accept=".json,application/json"
                                    onChange={handleSelectRestoreFile}
                                    disabled={validatingRestore}
                                    className="hidden"
                                />
                            </label>
                        </div>

                        {restorePreview && (
                            <div className="p-4 bg-white rounded-xl border border-[#b9d4e6] space-y-3 shadow-xs">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex items-center gap-2">
                                        <p className="text-sm font-bold text-[var(--ink-primary)]">
                                            Pratinjau Dry-Run Backup
                                        </p>
                                        <StatusBadge tone="info" size="xs">v{restorePreview.version}</StatusBadge>
                                    </div>
                                    <span className="font-mono text-xs text-[var(--ink-muted)] tabular-nums">
                                        {restorePreview.exportDate
                                            ? new Date(restorePreview.exportDate).toLocaleString("id-ID")
                                            : "-"}
                                    </span>
                                </div>
                                <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-6 gap-2 text-xs">
                                    {Object.entries(restorePreview.counts).map(([k, v]) => (
                                        <div key={k} className="p-2 bg-slate-50 rounded-lg text-center border border-[var(--border-subtle)]">
                                            <div className="font-mono font-bold text-[var(--ink-primary)] tabular-nums">{v}</div>
                                            <div className="text-[11px] text-[var(--ink-muted)] truncate">{k}</div>
                                        </div>
                                    ))}
                                </div>
                                <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        disabled={restoring}
                                        onClick={() => {
                                            setRestorePayload(null)
                                            setRestorePreview(null)
                                        }}
                                    >
                                        Batal
                                    </Button>
                                    <Button
                                        variant="success"
                                        size="sm"
                                        loading={restoring}
                                        onClick={executeRestore}
                                    >
                                        Jalankan Restore Aman
                                    </Button>
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Kenaikan Kelas Link Card */}
                    <div className="p-5 bg-teal-50/70 rounded-xl border border-teal-200/90 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div>
                            <h3 className="font-display text-sm font-bold text-teal-900">
                                Proses Kenaikan Kelas &amp; Arsip Alumni
                            </h3>
                            <p className="text-xs text-teal-800 mt-1">
                                Naikkan kelas secara massal dengan pengarsipan otomatis alumni kelas 6 tanpa menghapus data historis.
                            </p>
                        </div>
                        <Button variant="success" size="sm" onClick={onOpenKenaikanKelas} className="shrink-0">
                            Buka Tab Kenaikan Kelas →
                        </Button>
                    </div>

                    {/* Danger Zone */}
                    <div className="p-5 bg-rose-50/70 rounded-xl border border-rose-200 space-y-4">
                        <div className="flex items-center justify-between gap-2">
                            <div>
                                <h3 className="font-display text-sm font-bold text-rose-900">
                                    Zona Bahaya — Reset Data Operasional
                                </h3>
                                <p className="text-xs text-rose-700 mt-0.5">
                                    Unduh backup terlebih dahulu sebelum menghapus data secara permanen.
                                </p>
                            </div>
                            <StatusBadge tone="danger" dot size="xs">Irreversible</StatusBadge>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                            <button
                                type="button"
                                disabled={resetting}
                                onClick={() =>
                                    setPendingAction({
                                        action: "reset-absensi",
                                        title: "Reset Semua Data Absensi",
                                        message: "BAHAYA: Seluruh rekaman absensi siswa akan dihapus permanen!\n\nPastikan Anda sudah mengunduh backup JSON. Lanjutkan?",
                                    })
                                }
                                className="p-3.5 bg-white border border-rose-200 rounded-xl text-left hover:bg-rose-50 hover:border-rose-300 transition-colors cursor-pointer disabled:opacity-50"
                            >
                                <p className="font-semibold text-rose-800 text-sm">Reset Absensi</p>
                                <p className="text-xs text-rose-600 mt-0.5">Hapus semua catatan kehadiran siswa</p>
                            </button>

                            <button
                                type="button"
                                disabled={resetting}
                                onClick={() =>
                                    setPendingAction({
                                        action: "reset-nilai",
                                        title: "Reset Semua Data Nilai",
                                        message: "BAHAYA: Seluruh data nilai siswa akan dihapus permanen!\n\nPastikan Anda sudah mengunduh backup JSON. Lanjutkan?",
                                    })
                                }
                                className="p-3.5 bg-white border border-rose-200 rounded-xl text-left hover:bg-rose-50 hover:border-rose-300 transition-colors cursor-pointer disabled:opacity-50"
                            >
                                <p className="font-semibold text-rose-800 text-sm">Reset Nilai</p>
                                <p className="text-xs text-rose-600 mt-0.5">Hapus semua nilai &amp; rekap ujian</p>
                            </button>

                            <button
                                type="button"
                                disabled={resetting}
                                onClick={() =>
                                    setPendingAction({
                                        action: "reset-jurnal",
                                        title: "Reset Semua Data Jurnal",
                                        message: "BAHAYA: Seluruh data jurnal mengajar akan dihapus permanen!\n\nPastikan Anda sudah mengunduh backup JSON. Lanjutkan?",
                                    })
                                }
                                className="p-3.5 bg-white border border-rose-200 rounded-xl text-left hover:bg-rose-50 hover:border-rose-300 transition-colors cursor-pointer disabled:opacity-50"
                            >
                                <p className="font-semibold text-rose-800 text-sm">Reset Jurnal</p>
                                <p className="text-xs text-rose-600 mt-0.5">Hapus semua jurnal mengajar harian</p>
                            </button>
                        </div>
                    </div>
                </div>
            </SectionCard>

            <ConfirmDialog
                open={pendingAction !== null}
                title={pendingAction?.title || "Konfirmasi Operasi Database"}
                message={pendingAction?.message || ""}
                confirmLabel="Ya, Eksekusi Reset"
                variant="danger"
                loading={resetting}
                onConfirm={executeDbAction}
                onCancel={() => setPendingAction(null)}
            />
        </>
    )
}
