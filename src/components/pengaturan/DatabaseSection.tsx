"use client"

import React, { useState } from "react"
import toast from "react-hot-toast"
import { DbInfo } from "./types"
import { Chevron } from "./SharedUI"
import { ConfirmDialog } from "@/components/ui/ConfirmDialog"

interface DatabaseSectionProps {
    dbInfo: DbInfo | null
    dbLoading: boolean
    expanded: boolean
    onToggle: () => void
    saving: boolean
    setSaving: (saving: boolean) => void
    fetchDbInfo: () => void
    onOpenKenaikanKelas: () => void
}

export function DatabaseSection({
    dbInfo,
    dbLoading,
    expanded,
    onToggle,
    saving,
    setSaving,
    fetchDbInfo,
    onOpenKenaikanKelas,
}: DatabaseSectionProps) {
    const handleExportBackup = async () => {
        try {
            const res = await fetch("/api/settings/database", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action: "export-backup" })
            })
            if (res.ok) {
                const backup = await res.json()
                const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" })
                const url = URL.createObjectURL(blob)
                const a = document.createElement("a")
                a.href = url
                a.download = `backup_admkelas_${new Date().toISOString().split('T')[0]}.json`
                a.click()
                URL.revokeObjectURL(url)
                toast.success("Backup berhasil diunduh!")
            } else {
                const err = await res.json().catch(() => null)
                toast.error(err?.error || "Gagal membuat backup")
            }
        } catch {
            toast.error("Gagal membuat backup")
        }
    }

    const [restorePayload, setRestorePayload] = useState<Record<string, unknown> | null>(null)
    const [restorePreview, setRestorePreview] = useState<{ version: string; exportDate: string | null; counts: Record<string, number> } | null>(null)
    const [restoring, setRestoring] = useState(false)

    const handleSelectRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0]
        e.target.value = ""
        if (!file) return
        if (!file.name.toLowerCase().endsWith(".json")) {
            toast.error("File backup harus berformat .json")
            return
        }
        if (file.size > 15 * 1024 * 1024) {
            toast.error("Ukuran file backup maksimal 15 MB")
            return
        }
        try {
            const text = await file.text()
            const parsed = JSON.parse(text)
            const res = await fetch("/api/settings/database", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action: "restore-backup", backupPayload: parsed, dryRun: true }),
            })
            const result = await res.json()
            if (res.ok && result.preview) {
                setRestorePayload(parsed)
                setRestorePreview(result.preview)
            } else {
                toast.error(result.error || "File backup tidak valid")
            }
        } catch {
            toast.error("Gagal membaca file JSON backup")
        }
    }

    const executeRestore = async () => {
        if (!restorePayload) return
        setRestoring(true)
        try {
            const res = await fetch("/api/settings/database", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action: "restore-backup", backupPayload: restorePayload, dryRun: false }),
            })
            const result = await res.json()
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

    const [pendingAction, setPendingAction] = useState<{ action: string; message: string } | null>(null)

    const handleDbAction = (action: string, confirmMessage: string) => {
        setPendingAction({ action, message: confirmMessage })
    }

    const executeDbAction = async () => {
        if (!pendingAction) return
        const { action } = pendingAction
        setPendingAction(null)

        setSaving(true)
        try {
            const res = await fetch("/api/settings/database", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action })
            })
            const result = await res.json()
            if (res.ok) {
                toast.success(result.message)
                fetchDbInfo()
            } else {
                toast.error(result.error || "Operasi gagal")
            }
        } catch {
            toast.error("Terjadi kesalahan")
        } finally {
            setSaving(false)
        }
    }

    return (
        <div className="turbo-card overflow-hidden border-2 border-dashed border-red-200">
            <div
                className="flex justify-between items-center p-5 cursor-pointer hover:bg-red-50/50 transition-colors"
                onClick={onToggle}
            >
                <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-full bg-red-50 text-red-600 flex items-center justify-center text-xl border border-red-200">
                        🗄️
                    </div>
                    <div>
                        <h2 className="text-lg font-bold text-[var(--foreground)]">Maintenance Database</h2>
                        <p className="text-sm text-[var(--accents-5)]">Backup, reset data, dan proses naik kelas</p>
                    </div>
                </div>
                <div className="flex items-center gap-2">
                    <span className="px-2 py-1 bg-red-100 text-red-700 text-xs font-medium rounded">⚠️ Hati-hati</span>
                    <Chevron open={expanded} />
                </div>
            </div>

            {expanded && (
                <div className="p-6 pt-0 border-t border-[var(--border)] space-y-6">
                    <div className="pt-6">
                        {/* Database Stats */}
                        {dbLoading ? (
                            <div className="text-center py-4 text-[var(--accents-5)]">Memuat statistik...</div>
                        ) : dbInfo ? (
                            <div className="grid grid-cols-3 md:grid-cols-7 gap-2 mb-6">
                                {Object.entries(dbInfo.counts).map(([key, value]) => (
                                    <div key={key} className="p-3 bg-[var(--accents-1)] rounded-lg text-center">
                                        <p className="text-xl font-bold text-[var(--foreground)]">{value}</p>
                                        <p className="text-xs text-[var(--accents-5)] capitalize">{key}</p>
                                    </div>
                                ))}
                            </div>
                        ) : null}

                        {/* Backup & Restore Section */}
                        <div className="p-5 bg-blue-50 rounded-xl border border-blue-200 mb-4 space-y-3">
                            <div>
                                <h3 className="font-semibold text-blue-900 mb-1">💾 Backup & Restore Database</h3>
                                <p className="text-sm text-blue-700">
                                    Unduh seluruh 17 tabel database ke JSON, atau pulihkan data dari file backup (mode aman non-destruktif, tidak menimpa akun user).
                                </p>
                            </div>
                            <div className="flex flex-wrap gap-3">
                                <button
                                    type="button"
                                    onClick={handleExportBackup}
                                    className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700"
                                >
                                    ⬇️ Download Backup (.json)
                                </button>
                                <label className="px-4 py-2 bg-white border border-blue-300 text-blue-800 rounded-lg text-sm font-medium hover:bg-blue-100 cursor-pointer">
                                    ⬆️ Pilih File Restore (.json)
                                    <input
                                        type="file"
                                        accept=".json,application/json"
                                        onChange={handleSelectRestoreFile}
                                        className="hidden"
                                    />
                                </label>
                            </div>
                            {restorePreview && (
                                <div className="p-4 bg-white rounded-lg border border-blue-300 space-y-3">
                                    <div className="flex items-center justify-between">
                                        <p className="text-sm font-bold text-blue-900">
                                            Pratinjau Backup (v{restorePreview.version})
                                        </p>
                                        <span className="text-xs text-gray-500">
                                            {restorePreview.exportDate ? new Date(restorePreview.exportDate).toLocaleString("id-ID") : "-"}
                                        </span>
                                    </div>
                                    <div className="grid grid-cols-3 sm:grid-cols-5 gap-2 text-xs">
                                        {Object.entries(restorePreview.counts).map(([k, v]) => (
                                            <div key={k} className="p-2 bg-gray-50 rounded text-center border border-gray-100">
                                                <div className="font-bold text-gray-900">{v}</div>
                                                <div className="text-gray-500 truncate">{k}</div>
                                            </div>
                                        ))}
                                    </div>
                                    <div className="flex justify-end gap-2">
                                        <button
                                            type="button"
                                            disabled={restoring}
                                            onClick={() => { setRestorePayload(null); setRestorePreview(null) }}
                                            className="px-3 py-1.5 text-xs font-medium bg-gray-100 text-gray-700 rounded hover:bg-gray-200"
                                        >
                                            Batal
                                        </button>
                                        <button
                                            type="button"
                                            disabled={restoring}
                                            onClick={executeRestore}
                                            className="px-4 py-1.5 text-xs font-semibold bg-emerald-600 text-white rounded hover:bg-emerald-700 disabled:opacity-50"
                                        >
                                            {restoring ? "Memulihkan..." : "✓ Jalankan Restore Aman"}
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* Naik Kelas Link */}
                        <div className="p-5 bg-emerald-50 rounded-xl border border-emerald-200 mb-4">
                            <h3 className="font-semibold text-emerald-900 mb-2">🎓 Proses Kenaikan Kelas & Arsip Alumni</h3>
                            <p className="text-sm text-emerald-700 mb-3">
                                Proses kenaikan kelas yang aman dengan pengarsipan otomatis alumni (tanpa menghapus data) dikelola pada tab Kenaikan Kelas.
                            </p>
                            <button
                                onClick={onOpenKenaikanKelas}
                                className="px-4 py-2 bg-emerald-600 text-white rounded-lg text-sm font-medium hover:bg-emerald-700"
                            >
                                Buka Menu Kenaikan Kelas →
                            </button>
                        </div>

                        {/* Danger Zone */}
                        <div className="p-5 bg-red-50 rounded-xl border-2 border-red-300">
                            <h3 className="font-semibold text-red-900 mb-4">⚠️ Zona Bahaya - Reset Data</h3>
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                                <button
                                    onClick={() =>
                                        handleDbAction(
                                            "reset-absensi",
                                            "BAHAYA: Semua data absensi akan dihapus!\n\nApakah Anda yakin?"
                                        )
                                    }
                                    disabled={saving}
                                    className="p-3 bg-white border border-red-200 rounded-lg text-center hover:bg-red-50"
                                >
                                    <p className="font-medium text-red-800 text-sm">Reset Absensi</p>
                                    <p className="text-xs text-red-600">Hapus semua kehadiran</p>
                                </button>
                                <button
                                    onClick={() =>
                                        handleDbAction(
                                            "reset-nilai",
                                            "BAHAYA: Semua data nilai akan dihapus!\n\nApakah Anda yakin?"
                                        )
                                    }
                                    disabled={saving}
                                    className="p-3 bg-white border border-red-200 rounded-lg text-center hover:bg-red-50"
                                >
                                    <p className="font-medium text-red-800 text-sm">Reset Nilai</p>
                                    <p className="text-xs text-red-600">Hapus semua nilai</p>
                                </button>
                                <button
                                    onClick={() =>
                                        handleDbAction(
                                            "reset-jurnal",
                                            "BAHAYA: Semua data jurnal akan dihapus!\n\nApakah Anda yakin?"
                                        )
                                    }
                                    disabled={saving}
                                    className="p-3 bg-white border border-red-200 rounded-lg text-center hover:bg-red-50"
                                >
                                    <p className="font-medium text-red-800 text-sm">Reset Jurnal</p>
                                    <p className="text-xs text-red-600">Hapus semua jurnal</p>
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
            <ConfirmDialog
                open={!!pendingAction}
                title="Konfirmasi Operasi Database"
                message={pendingAction?.message || ""}
                confirmLabel="Ya, Eksekusi"
                variant="danger"
                loading={saving}
                onConfirm={executeDbAction}
                onCancel={() => setPendingAction(null)}
            />
        </div>
    )
}
