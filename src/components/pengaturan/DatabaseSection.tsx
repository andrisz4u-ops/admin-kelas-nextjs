"use client"

import React, { useState, useRef } from "react"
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

const TABLE_LABELS: Record<string, string> = {
    siswa: "Siswa",
    absensi: "Absensi",
    nilai: "Nilai",
    jurnal: "Jurnal",
    buku: "Buku",
    aset: "Aset",
    user: "Akun User",
    schoolSettings: "Profil Sekolah",
    waliKelas: "Wali Kelas",
    mapelKelas: "Mapel & KKTP",
    tujuanPembelajaran: "Tujuan Pemb.",
    riwayatKelas: "Riwayat Kelas",
    nilaiAuditLog: "Audit Nilai",
    jadwalPelajaran: "Jadwal",
    kalenderConfig: "Konfig. Kal.",
    kalenderEvent: "Event Kal.",
    absensiGuru: "Absensi Guru",
    peminjamanBuku: "Pinjam Buku",
    mutasiAset: "Mutasi Aset",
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
    const [restoreMode, setRestoreMode] = useState<"merge" | "overwrite">("merge")
    const [confirmPhrase, setConfirmPhrase] = useState("")
    const [restoring, setRestoring] = useState(false)
    const [pendingAction, setPendingAction] = useState<{ action: string; title: string; message: string } | null>(null)
    const [resetting, setResetting] = useState(false)
    const restoreFileInputRef = useRef<HTMLInputElement>(null)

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
                toast.success("Backup v3.0 (20 tabel) berhasil diunduh!")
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
                setRestoreMode("merge")
                setConfirmPhrase("")
                toast.success("Dry-run valid! Periksa pratinjau dan pilih mode restore sebelum memulihkan.")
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
        if (restoreMode === "overwrite" && confirmPhrase.trim() !== "TIMPA DATA") {
            toast.error('Ketik tepat "TIMPA DATA" untuk konfirmasi mode Timpa Penuh.')
            return
        }
        setRestoring(true)
        try {
            const res = await fetch("/api/settings/database", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    action: "restore-backup",
                    backupPayload: restorePayload,
                    dryRun: false,
                    mode: restoreMode,
                    confirmPhrase: restoreMode === "overwrite" ? confirmPhrase.trim() : undefined,
                }),
            })
            const result = await res.json().catch(() => ({}))
            if (res.ok) {
                toast.success(result.message || "Restore backup berhasil!")
                setRestorePayload(null)
                setRestorePreview(null)
                setRestoreMode("merge")
                setConfirmPhrase("")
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
                description="Statistik tabel, backup v3.0 (20 tabel) ke JSON, dry-run restore (Merge / Timpa Penuh), dan zona reset data."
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
                        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5">
                            {Object.entries(dbInfo.counts).map(([key, value]) => (
                                <div
                                    key={key}
                                    className="p-3 bg-slate-50/90 border border-[var(--border-subtle)] rounded-xl text-center"
                                >
                                    <p className="font-mono text-xl font-bold text-[var(--ink-primary)] tabular-nums">
                                        {value.toLocaleString("id-ID")}
                                    </p>
                                    <p className="text-[11px] font-semibold text-[var(--ink-muted)] mt-0.5 truncate" title={TABLE_LABELS[key] || key}>
                                        {TABLE_LABELS[key] || key}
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
                                        Backup &amp; Restore Database v3.0 (20 Tabel)
                                    </h3>
                                    <StatusBadge tone="brand" size="xs">Merge &amp; DR Ready</StatusBadge>
                                </div>
                                <p className="text-xs text-[var(--ink-secondary)] mt-1 leading-relaxed">
                                    Unduh seluruh 20 tabel database (termasuk TP Kurmer, sirkulasi perpustakaan, mutasi aset, dan audit nilai) ke berkas JSON, atau uji &amp; pulihkan tanpa menghapus akun user maupun log aktivitas.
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

                            <input
                                ref={restoreFileInputRef}
                                id="db-restore-upload"
                                type="file"
                                accept=".json,application/json"
                                onChange={handleSelectRestoreFile}
                                disabled={validatingRestore}
                                className="sr-only"
                                tabIndex={-1}
                                aria-hidden="true"
                            />
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                loading={validatingRestore}
                                onClick={() => restoreFileInputRef.current?.click()}
                                className="text-[var(--brand-primary)]"
                                icon={
                                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5m-13.5-9L12 3m0 0l4.5 4.5M12 3v13.5" />
                                    </svg>
                                }
                            >
                                {validatingRestore ? "Memvalidasi Dry-Run..." : "Pilih File Restore (.json)"}
                            </Button>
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
                                            <div className="font-mono font-bold text-[var(--ink-primary)] tabular-nums">
                                                {v.toLocaleString("id-ID")}
                                            </div>
                                            <div className="text-[11px] text-[var(--ink-muted)] truncate" title={TABLE_LABELS[k] || k}>
                                                {TABLE_LABELS[k] || k}
                                            </div>
                                        </div>
                                    ))}
                                </div>

                                {/* Mode Restore Radio Cards */}
                                <div className="space-y-2.5 pt-2 border-t border-[var(--border-subtle)]">
                                    <p className="text-xs font-bold uppercase tracking-wider text-[var(--ink-muted)]">
                                        Mode Restore
                                    </p>
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                                        <label
                                            className={`p-3 rounded-xl border cursor-pointer transition-all flex items-start gap-2.5 ${
                                                restoreMode === "merge"
                                                    ? "border-teal-600 bg-teal-50/70 ring-1 ring-teal-500/30"
                                                    : "border-[var(--border-subtle)] bg-slate-50/60 hover:bg-slate-50"
                                            }`}
                                        >
                                            <input
                                                type="radio"
                                                name="restore-mode"
                                                value="merge"
                                                checked={restoreMode === "merge"}
                                                onChange={() => {
                                                    setRestoreMode("merge")
                                                    setConfirmPhrase("")
                                                }}
                                                className="mt-0.5 accent-teal-700"
                                            />
                                            <div className="min-w-0">
                                                <p className="text-xs font-bold text-[var(--ink-primary)]">
                                                    Merge Aman (Lewati Duplikat)
                                                </p>
                                                <p className="text-[11px] text-[var(--ink-muted)] mt-0.5 leading-relaxed">
                                                    Menambahkan data yang belum ada tanpa menghapus data operasional saat ini. Direkomendasikan untuk pemulihan parsial.
                                                </p>
                                            </div>
                                        </label>

                                        <label
                                            className={`p-3 rounded-xl border cursor-pointer transition-all flex items-start gap-2.5 ${
                                                restoreMode === "overwrite"
                                                    ? "border-rose-600 bg-rose-50/70 ring-1 ring-rose-500/30"
                                                    : "border-[var(--border-subtle)] bg-slate-50/60 hover:bg-slate-50"
                                            }`}
                                        >
                                            <input
                                                type="radio"
                                                name="restore-mode"
                                                value="overwrite"
                                                checked={restoreMode === "overwrite"}
                                                onChange={() => setRestoreMode("overwrite")}
                                                className="mt-0.5 accent-rose-700"
                                            />
                                            <div className="min-w-0">
                                                <p className="text-xs font-bold text-rose-800">
                                                    Timpa Penuh (Disaster Recovery)
                                                </p>
                                                <p className="text-[11px] text-rose-700/90 mt-0.5 leading-relaxed">
                                                    Mengosongkan 17 tabel operasional lalu menulis ulang dari berkas backup. Akun user &amp; log aktivitas tetap aman.
                                                </p>
                                            </div>
                                        </label>
                                    </div>

                                    {restoreMode === "overwrite" && (
                                        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 space-y-2">
                                            <label
                                                htmlFor="restore-confirm-phrase"
                                                className="block text-xs font-semibold text-rose-900"
                                            >
                                                Konfirmasi Timpa Penuh: ketik tepat{" "}
                                                <span className="font-mono font-bold px-1.5 py-0.5 rounded bg-white border border-rose-300 text-rose-800">
                                                    TIMPA DATA
                                                </span>
                                            </label>
                                            <input
                                                id="restore-confirm-phrase"
                                                type="text"
                                                value={confirmPhrase}
                                                onChange={(e) => setConfirmPhrase(e.target.value)}
                                                placeholder="Ketik TIMPA DATA"
                                                autoComplete="off"
                                                className="input-field font-mono text-xs !border-rose-300 focus:!border-rose-500 bg-white"
                                            />
                                        </div>
                                    )}
                                </div>

                                <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        disabled={restoring}
                                        onClick={() => {
                                            setRestorePayload(null)
                                            setRestorePreview(null)
                                            setRestoreMode("merge")
                                            setConfirmPhrase("")
                                        }}
                                    >
                                        Batal
                                    </Button>
                                    <Button
                                        variant={restoreMode === "overwrite" ? "danger" : "success"}
                                        size="sm"
                                        loading={restoring}
                                        disabled={
                                            restoreMode === "overwrite" && confirmPhrase.trim() !== "TIMPA DATA"
                                        }
                                        onClick={executeRestore}
                                    >
                                        {restoreMode === "overwrite"
                                            ? "Jalankan Timpa Penuh (DR)"
                                            : "Jalankan Restore Aman"}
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
                            <StatusBadge tone="danger" dot size="xs">Permanen</StatusBadge>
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
