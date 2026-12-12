"use client"

import React, { useState, useEffect, useMemo } from "react"
import toast from "react-hot-toast"
import { KenaikanPreview, SchoolSettings } from "./types"
import { useSchoolSettings } from "@/components/SchoolSettingsProvider"
import { SectionCard, Button, StatusBadge, Modal, ConfirmDialog, StatCardSkeleton } from "@/components/ui"

type StudentDecision = "default" | "retained" | "left"

interface KenaikanKelasSectionProps {
    kenaikanPreview: KenaikanPreview | null
    kenaikanLoading: boolean
    fetchKenaikanPreview: () => void
    setSchool: React.Dispatch<React.SetStateAction<SchoolSettings>>
}

function formatRollbackExpiry(iso?: string): string {
    if (!iso) return "-"
    const dt = new Date(iso)
    if (Number.isNaN(dt.getTime())) return iso
    return dt.toLocaleString("id-ID", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
    })
}

export function KenaikanKelasSection({
    kenaikanPreview,
    kenaikanLoading,
    fetchKenaikanPreview,
    setSchool,
}: KenaikanKelasSectionProps) {
    const { refreshSettings } = useSchoolSettings()
    const [showModal, setShowModal] = useState(false)
    const [tahunAjaranBaru, setTahunAjaranBaru] = useState("")
    const [processing, setProcessing] = useState(false)

    // Kenaikan Kelas v2: Per-student exceptions (Tinggal Kelas / Pindah)
    const [showExceptions, setShowExceptions] = useState(false)
    const [activeExceptionKelas, setActiveExceptionKelas] = useState<number>(1)
    const [studentDecisions, setStudentDecisions] = useState<Record<string, StudentDecision>>({})

    // Kenaikan Kelas v2: 24-Hour Rollback state
    const [confirmRollbackOpen, setConfirmRollbackOpen] = useState(false)
    const [rollingBack, setRollingBack] = useState(false)

    useEffect(() => {
        if (showModal && !tahunAjaranBaru && kenaikanPreview?.tahunAjaranBaru) {
            setTahunAjaranBaru(kenaikanPreview.tahunAjaranBaru)
        }
    }, [showModal, tahunAjaranBaru, kenaikanPreview])

    // Prune stale decision entries whenever preview student list changes
    useEffect(() => {
        if (!kenaikanPreview?.studentsByKelas) return
        const validIds = new Set<string>()
        for (const k of [1, 2, 3, 4, 5, 6]) {
            const list = kenaikanPreview.studentsByKelas[k] || []
            for (const s of list) validIds.add(s.id)
        }
        setStudentDecisions((prev) => {
            const next: Record<string, StudentDecision> = {}
            let changed = false
            for (const [id, decision] of Object.entries(prev)) {
                if (validIds.has(id) && decision !== "default") {
                    next[id] = decision
                } else {
                    changed = true
                }
            }
            return changed ? next : prev
        })
    }, [kenaikanPreview])

    const summary = useMemo(() => {
        const retainedStudentIds: string[] = []
        const leftStudentIds: string[] = []
        const perKelasBreakdown: Record<
            number,
            { total: number; promotedOrGraduated: number; retained: number; left: number }
        > = {
            1: { total: 0, promotedOrGraduated: 0, retained: 0, left: 0 },
            2: { total: 0, promotedOrGraduated: 0, retained: 0, left: 0 },
            3: { total: 0, promotedOrGraduated: 0, retained: 0, left: 0 },
            4: { total: 0, promotedOrGraduated: 0, retained: 0, left: 0 },
            5: { total: 0, promotedOrGraduated: 0, retained: 0, left: 0 },
            6: { total: 0, promotedOrGraduated: 0, retained: 0, left: 0 },
        }

        let totalNaik = 0
        let totalLulus = 0

        for (const k of [1, 2, 3, 4, 5, 6]) {
            const students = kenaikanPreview?.studentsByKelas?.[k]
            if (Array.isArray(students)) {
                let retained = 0
                let left = 0
                for (const s of students) {
                    const decision = studentDecisions[s.id] || "default"
                    if (decision === "retained") {
                        retained++
                        retainedStudentIds.push(s.id)
                    } else if (decision === "left") {
                        left++
                        leftStudentIds.push(s.id)
                    }
                }
                const promotedOrGraduated = students.length - retained - left
                perKelasBreakdown[k] = {
                    total: students.length,
                    promotedOrGraduated,
                    retained,
                    left,
                }
                if (k === 6) totalLulus += promotedOrGraduated
                else totalNaik += promotedOrGraduated
            } else {
                const count = kenaikanPreview?.perKelas?.[k] || 0
                perKelasBreakdown[k] = {
                    total: count,
                    promotedOrGraduated: count,
                    retained: 0,
                    left: 0,
                }
                if (k === 6) totalLulus += count
                else totalNaik += count
            }
        }

        return {
            retainedStudentIds,
            leftStudentIds,
            perKelasBreakdown,
            totalNaik,
            totalLulus,
            totalTinggal: retainedStudentIds.length,
            totalPindah: leftStudentIds.length,
            totalExceptions: retainedStudentIds.length + leftStudentIds.length,
        }
    }, [kenaikanPreview, studentDecisions])

    const handleSetDecision = (studentId: string, decision: StudentDecision) => {
        setStudentDecisions((prev) => {
            if (decision === "default") {
                const next = { ...prev }
                delete next[studentId]
                return next
            }
            return { ...prev, [studentId]: decision }
        })
    }

    const handleResetClassDecisions = (kelasNum: number) => {
        const list = kenaikanPreview?.studentsByKelas?.[kelasNum] || []
        if (list.length === 0) return
        const idsToReset = new Set(list.map((s) => s.id))
        setStudentDecisions((prev) => {
            const next: Record<string, StudentDecision> = {}
            for (const [id, dec] of Object.entries(prev)) {
                if (!idsToReset.has(id)) next[id] = dec
            }
            return next
        })
    }

    const handleOpenModal = () => {
        if (!kenaikanPreview) {
            fetchKenaikanPreview()
            setTahunAjaranBaru("")
        } else {
            setTahunAjaranBaru(kenaikanPreview.tahunAjaranBaru)
        }
        setShowModal(true)
    }

    const closeModal = () => {
        if (processing) return
        setShowModal(false)
        setTahunAjaranBaru("")
    }

    const syncAfterMutation = async () => {
        const schoolRes = await fetch("/api/settings/school", { cache: "no-store" })
        if (schoolRes.ok) {
            const data = await schoolRes.json()
            if (data) setSchool(data)
        }
        await refreshSettings()
        fetchKenaikanPreview()
    }

    const handleKenaikanKelas = async () => {
        if (processing) return
        const trimmed = tahunAjaranBaru.trim()
        if (!trimmed) {
            toast.error("Tahun ajaran baru harus diisi")
            return
        }
        if (!/^\d{4}\/\d{4}$/.test(trimmed)) {
            toast.error("Format Tahun Ajaran baru harus TTTT/TTTT (contoh: 2026/2027)")
            return
        }

        setProcessing(true)
        try {
            const res = await fetch("/api/siswa/kenaikan-kelas", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    tahunAjaranBaru: trimmed,
                    retainedStudentIds: summary.retainedStudentIds,
                    leftStudentIds: summary.leftStudentIds,
                }),
            })
            const result = await res.json().catch(() => ({}))
            if (res.ok) {
                toast.success(result.message || "Kenaikan kelas berhasil diproses!")
                setShowModal(false)
                setTahunAjaranBaru("")
                setStudentDecisions({})
                setShowExceptions(false)
                await syncAfterMutation()
            } else {
                toast.error(result.error || "Gagal memproses kenaikan kelas")
            }
        } catch {
            toast.error("Terjadi kesalahan saat memproses kenaikan kelas")
        } finally {
            setProcessing(false)
        }
    }

    const handleRollback = async () => {
        if (rollingBack) return
        setRollingBack(true)
        try {
            const res = await fetch("/api/siswa/kenaikan-kelas", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action: "rollback" }),
            })
            const result = await res.json().catch(() => ({}))
            if (res.ok) {
                toast.success(result.message || "Kenaikan kelas berhasil dibatalkan!")
                setConfirmRollbackOpen(false)
                setStudentDecisions({})
                await syncAfterMutation()
            } else {
                toast.error(result.error || "Gagal membatalkan kenaikan kelas")
            }
        } catch {
            toast.error("Terjadi kesalahan saat membatalkan kenaikan kelas")
        } finally {
            setRollingBack(false)
        }
    }

    const totalSiswaAktif = kenaikanPreview
        ? Object.values(kenaikanPreview.perKelas).reduce((a, b) => a + b, 0)
        : 0

    const rollbackInfo = kenaikanPreview?.rollback
    const activeStudentsInTab = kenaikanPreview?.studentsByKelas?.[activeExceptionKelas] || []
    const activeTabHasExceptions =
        summary.perKelasBreakdown[activeExceptionKelas].retained > 0 ||
        summary.perKelasBreakdown[activeExceptionKelas].left > 0

    return (
        <>
            <SectionCard
                title="Kenaikan Kelas & Pengarsipan Alumni"
                description="Proses kenaikan kelas massal akhir tahun ajaran secara aman dengan dukungan tinggal kelas, siswa pindah, pengarsipan alumni, dan rollback 24 jam."
                icon={
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M4.26 10.147a60.436 60.436 0 00-.491 6.347A48.627 48.627 0 0112 20.904a48.627 48.627 0 018.232-4.41 60.46 60.46 0 00-.491-6.347m-15.482 0a50.57 50.57 0 00-2.658-.813A59.905 59.905 0 0112 3.493a59.902 59.902 0 0110.399 5.84c-.896.248-1.783.52-2.658.814m-15.482 0A50.697 50.697 0 0112 13.489a50.702 50.702 0 017.74-3.342M6.75 15a.75.75 0 100-1.5.75.75 0 000 1.5zm0 0v-3.675A55.378 55.378 0 0112 8.443m-7.007 11.55A5.981 5.981 0 006.75 15.75v-1.5" />
                    </svg>
                }
                actions={
                    <Button variant="outline" size="sm" loading={kenaikanLoading} onClick={fetchKenaikanPreview}>
                        Muat Ulang Pratinjau
                    </Button>
                }
            >
                <div className="space-y-6">
                    {/* 24-Hour Rollback Banner */}
                    {rollbackInfo?.available && (
                        <div className="p-4 bg-amber-50/90 border border-amber-300 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="flex items-start gap-3">
                                <svg className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 15L3 9m0 0l6-6M3 9h12a6 6 0 010 12h-3" />
                                </svg>
                                <div className="text-xs sm:text-sm text-amber-950 leading-relaxed">
                                    <p className="font-semibold">
                                        Kenaikan kelas <span className="font-mono">{rollbackInfo.fromYear}</span> →{" "}
                                        <span className="font-mono">{rollbackInfo.toYear}</span> dapat dibatalkan hingga{" "}
                                        <strong className="tabular-nums">{formatRollbackExpiry(rollbackInfo.expiresAt)}</strong>
                                    </p>
                                    <p className="text-xs text-amber-800 mt-0.5">
                                        Pembatalan akan memulihkan kelas, status siswa, dan tahun ajaran sekolah ke kondisi sebelum kenaikan.
                                    </p>
                                </div>
                            </div>
                            <Button
                                variant="outline"
                                size="sm"
                                onClick={() => setConfirmRollbackOpen(true)}
                                className="shrink-0 !border-amber-400 !text-amber-900 hover:!bg-amber-100"
                            >
                                Batalkan (Rollback)
                            </Button>
                        </div>
                    )}

                    {/* Info box */}
                    <div className="p-4 bg-teal-50/70 border border-teal-200/90 rounded-xl flex items-start gap-3">
                        <svg className="w-5 h-5 text-teal-700 shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M11.25 11.25l.041-.02a.75.75 0 011.063.852l-.708 2.836a.75.75 0 001.063.853l.041-.021M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9-3.75h.008v.008H12V8.25z" />
                        </svg>
                        <div className="text-xs text-teal-900 leading-relaxed">
                            <p className="font-semibold mb-1">Cara Kerja Kenaikan Kelas Massal</p>
                            <ul className="space-y-0.5 list-disc ml-4">
                                <li>Siswa Kelas 1 → Kelas 2, Kelas 2 → Kelas 3, hingga Kelas 5 → Kelas 6.</li>
                                <li>Siswa Kelas 6 diarsipkan otomatis sebagai <strong>Alumni</strong> (riwayat nilai &amp; absensi tidak dihapus).</li>
                                <li>Anda dapat menandai pengecualian siswa <strong>Tinggal Kelas</strong> atau <strong>Pindah / Keluar</strong> sebelum memproses.</li>
                                <li>Tahun ajaran sekolah diperbarui otomatis dan tersedia fitur <strong>Rollback 24 Jam</strong> jika terjadi kesalahan.</li>
                            </ul>
                        </div>
                    </div>

                    {/* Preview data */}
                    {kenaikanLoading ? (
                        <StatCardSkeleton count={4} />
                    ) : kenaikanPreview ? (
                        <div className="space-y-4">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2 text-sm">
                                    <span className="text-[var(--ink-muted)] font-medium">Tahun Ajaran Sekarang:</span>
                                    <StatusBadge tone="brand" size="md">
                                        <span className="font-mono">{kenaikanPreview.tahunAjaranSekarang}</span>
                                    </StatusBadge>
                                    <span className="text-[var(--ink-subtle)]">→</span>
                                    <StatusBadge tone="success" size="md">
                                        <span className="font-mono">{kenaikanPreview.tahunAjaranBaru}</span>
                                    </StatusBadge>
                                </div>
                                <p className="text-xs text-[var(--ink-muted)] tabular-nums">
                                    Total siswa aktif: <strong className="text-[var(--ink-primary)]">{totalSiswaAktif}</strong> siswa
                                </p>
                            </div>

                            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                                {[1, 2, 3, 4, 5, 6].map((k) => {
                                    const info = summary.perKelasBreakdown[k]
                                    return (
                                        <div
                                            key={k}
                                            className={`p-4 rounded-xl border text-center ${
                                                k === 6
                                                    ? "bg-amber-50/70 border-amber-200/90"
                                                    : "bg-slate-50/80 border-[var(--border-subtle)]"
                                            }`}
                                        >
                                            <p className="text-xs font-semibold text-[var(--ink-muted)]">Kelas {k}</p>
                                            <p className="font-display text-2xl font-bold text-[var(--ink-primary)] tabular-nums my-1">
                                                {info.total}
                                            </p>
                                            <p className="text-xs font-semibold">
                                                {k === 6 ? (
                                                    <span className="text-amber-800">{info.promotedOrGraduated} → Alumni</span>
                                                ) : (
                                                    <span className="text-teal-700">{info.promotedOrGraduated} → Kelas {k + 1}</span>
                                                )}
                                            </p>
                                            {(info.retained > 0 || info.left > 0) && (
                                                <p className="text-[11px] text-[var(--ink-muted)] mt-1 tabular-nums">
                                                    {info.retained > 0 ? `${info.retained} tinggal` : ""}
                                                    {info.retained > 0 && info.left > 0 ? " · " : ""}
                                                    {info.left > 0 ? `${info.left} pindah` : ""}
                                                </p>
                                            )}
                                        </div>
                                    )
                                })}
                            </div>

                            {/* Expandable Per-Student Exception Panel */}
                            {kenaikanPreview.studentsByKelas && totalSiswaAktif > 0 && (
                                <div className="rounded-xl border border-[var(--border-subtle)] bg-white overflow-hidden">
                                    <button
                                        type="button"
                                        onClick={() => setShowExceptions((prev) => !prev)}
                                        aria-expanded={showExceptions}
                                        className="w-full px-4 py-3 flex items-center justify-between gap-3 bg-slate-50/70 hover:bg-slate-100/80 transition-colors text-left cursor-pointer"
                                    >
                                        <div className="flex flex-wrap items-center gap-2">
                                            <svg
                                                className={`w-4 h-4 text-[var(--ink-muted)] transition-transform ${showExceptions ? "rotate-90" : ""}`}
                                                fill="none"
                                                viewBox="0 0 24 24"
                                                stroke="currentColor"
                                                strokeWidth={2}
                                            >
                                                <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                                            </svg>
                                            <span className="text-sm font-semibold text-[var(--ink-primary)]">
                                                Atur Pengecualian Siswa (Tinggal Kelas / Pindah)
                                            </span>
                                            {summary.totalExceptions > 0 && (
                                                <StatusBadge tone="warning" size="xs">
                                                    {summary.totalExceptions} pengecualian
                                                </StatusBadge>
                                            )}
                                        </div>
                                        <span className="text-xs text-[var(--ink-muted)]">
                                            {showExceptions ? "Tutup" : "Buka Pengaturan"}
                                        </span>
                                    </button>

                                    {showExceptions && (
                                        <div className="p-4 space-y-4 border-t border-[var(--border-subtle)]">
                                            {/* Class tabs */}
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Pilih kelas untuk pengecualian siswa">
                                                    {[1, 2, 3, 4, 5, 6].map((k) => {
                                                        const count = kenaikanPreview.studentsByKelas?.[k]?.length || 0
                                                        const excCount =
                                                            summary.perKelasBreakdown[k].retained +
                                                            summary.perKelasBreakdown[k].left
                                                        const isActive = activeExceptionKelas === k
                                                        return (
                                                            <button
                                                                key={k}
                                                                type="button"
                                                                role="tab"
                                                                aria-selected={isActive}
                                                                onClick={() => setActiveExceptionKelas(k)}
                                                                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                                                                    isActive
                                                                        ? "bg-[var(--brand-primary)] text-white border-[var(--brand-primary)]"
                                                                        : "bg-slate-50 text-[var(--ink-secondary)] border-[var(--border-subtle)] hover:bg-slate-100"
                                                                }`}
                                                            >
                                                                <span>Kelas {k}</span>
                                                                <span className={`tabular-nums text-[11px] ${isActive ? "text-white/80" : "text-[var(--ink-muted)]"}`}>
                                                                    ({count})
                                                                </span>
                                                                {excCount > 0 && (
                                                                    <span
                                                                        className={`w-2 h-2 rounded-full ${
                                                                            isActive ? "bg-amber-300" : "bg-amber-500"
                                                                        }`}
                                                                        aria-label={`${excCount} pengecualian`}
                                                                    />
                                                                )}
                                                            </button>
                                                        )
                                                    })}
                                                </div>

                                                {activeTabHasExceptions && (
                                                    <Button
                                                        variant="outline"
                                                        size="sm"
                                                        onClick={() => handleResetClassDecisions(activeExceptionKelas)}
                                                    >
                                                        Reset Kelas {activeExceptionKelas}
                                                    </Button>
                                                )}
                                            </div>

                                            {/* Student list for selected class */}
                                            {activeStudentsInTab.length === 0 ? (
                                                <p className="text-xs text-[var(--ink-muted)] py-6 text-center">
                                                    Tidak ada siswa aktif di Kelas {activeExceptionKelas}.
                                                </p>
                                            ) : (
                                                <div className="max-h-72 overflow-y-auto divide-y divide-[var(--border-subtle)] border border-[var(--border-subtle)] rounded-xl">
                                                    {activeStudentsInTab.map((student, idx) => {
                                                        const currentDecision = studentDecisions[student.id] || "default"
                                                        const defaultLabel = activeExceptionKelas === 6 ? "Lulus" : "Naik"
                                                        return (
                                                            <div
                                                                key={student.id}
                                                                className="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-slate-50/70"
                                                            >
                                                                <div className="min-w-0">
                                                                    <p className="text-sm font-semibold text-[var(--ink-primary)] truncate">
                                                                        <span className="font-mono text-xs text-[var(--ink-muted)] mr-2 tabular-nums">
                                                                            {idx + 1}.
                                                                        </span>
                                                                        {student.nama}
                                                                    </p>
                                                                    <p className="text-xs font-mono text-[var(--ink-muted)] tabular-nums">
                                                                        NIS: {student.nis}
                                                                    </p>
                                                                </div>

                                                                <div
                                                                    className="flex items-center gap-1.5 shrink-0"
                                                                    role="group"
                                                                    aria-label={`Status kenaikan ${student.nama}`}
                                                                >
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => handleSetDecision(student.id, "default")}
                                                                        aria-pressed={currentDecision === "default"}
                                                                        className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                                                                            currentDecision === "default"
                                                                                ? "bg-teal-700 text-white border-teal-700"
                                                                                : "bg-white text-[var(--ink-muted)] border-[var(--border-subtle)] hover:bg-slate-100"
                                                                        }`}
                                                                    >
                                                                        {defaultLabel}
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => handleSetDecision(student.id, "retained")}
                                                                        aria-pressed={currentDecision === "retained"}
                                                                        className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                                                                            currentDecision === "retained"
                                                                                ? "bg-amber-700 text-white border-amber-700"
                                                                                : "bg-white text-[var(--ink-muted)] border-[var(--border-subtle)] hover:bg-amber-50 hover:text-amber-900"
                                                                        }`}
                                                                    >
                                                                        Tinggal Kelas
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => handleSetDecision(student.id, "left")}
                                                                        aria-pressed={currentDecision === "left"}
                                                                        className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                                                                            currentDecision === "left"
                                                                                ? "bg-rose-700 text-white border-rose-700"
                                                                                : "bg-white text-[var(--ink-muted)] border-[var(--border-subtle)] hover:bg-rose-50 hover:text-rose-800"
                                                                        }`}
                                                                    >
                                                                        Pindah / Keluar
                                                                    </button>
                                                                </div>
                                                            </div>
                                                        )
                                                    })}
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    ) : null}

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--border-subtle)]">
                        <div className="flex flex-wrap items-center gap-1.5">
                            <StatusBadge tone="success" size="sm">{summary.totalNaik} Naik</StatusBadge>
                            <StatusBadge tone="brand" size="sm">{summary.totalLulus} Lulus</StatusBadge>
                            <StatusBadge tone="warning" size="sm">{summary.totalTinggal} Tinggal Kelas</StatusBadge>
                            <StatusBadge tone="danger" size="sm">{summary.totalPindah} Pindah</StatusBadge>
                        </div>
                        <Button variant="success" onClick={handleOpenModal}>
                            Proses Kenaikan Kelas
                        </Button>
                    </div>
                </div>
            </SectionCard>

            {/* Modal Konfirmasi Kenaikan Kelas */}
            <Modal
                isOpen={showModal}
                onClose={closeModal}
                title="Konfirmasi Kenaikan Kelas"
                description="Periksa ringkasan perpindahan kelas, pengecualian siswa, dan tentukan tahun ajaran baru."
                maxWidth="lg"
            >
                <div className="space-y-4">
                    {/* Live Summary Badges */}
                    <div className="flex flex-wrap items-center gap-2 p-3 rounded-xl bg-slate-50 border border-[var(--border-subtle)]">
                        <StatusBadge tone="success" size="md">{summary.totalNaik} Naik</StatusBadge>
                        <StatusBadge tone="brand" size="md">{summary.totalLulus} Lulus</StatusBadge>
                        <StatusBadge tone="warning" size="md">{summary.totalTinggal} Tinggal Kelas</StatusBadge>
                        <StatusBadge tone="danger" size="md">{summary.totalPindah} Pindah</StatusBadge>
                    </div>

                    {kenaikanPreview && (
                        <div className="space-y-1.5">
                            <p className="text-xs font-semibold text-[var(--ink-muted)] uppercase tracking-wider mb-2">
                                Rincian Perpindahan Kelas
                            </p>
                            {[1, 2, 3, 4, 5].map((k) => {
                                const info = summary.perKelasBreakdown[k]
                                return (
                                    <div
                                        key={k}
                                        className="flex flex-wrap items-center justify-between gap-2 text-sm py-2 px-3 rounded-lg bg-slate-50 border border-[var(--border-subtle)]"
                                    >
                                        <span className="text-[var(--ink-secondary)] tabular-nums">
                                            Kelas {k} ({info.total} siswa)
                                        </span>
                                        <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
                                            <span className="font-semibold text-teal-700">
                                                {info.promotedOrGraduated} → Kelas {k + 1}
                                            </span>
                                            {info.retained > 0 && (
                                                <span className="font-semibold text-amber-800">
                                                    · {info.retained} tinggal
                                                </span>
                                            )}
                                            {info.left > 0 && (
                                                <span className="font-semibold text-rose-700">
                                                    · {info.left} pindah
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                )
                            })}
                            {(() => {
                                const info6 = summary.perKelasBreakdown[6]
                                return (
                                    <div className="flex flex-wrap items-center justify-between gap-2 text-sm py-2 px-3 rounded-lg bg-amber-50 border border-amber-200">
                                        <span className="text-amber-900 tabular-nums">
                                            Kelas 6 ({info6.total} siswa)
                                        </span>
                                        <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
                                            <span className="font-semibold text-amber-800">
                                                {info6.promotedOrGraduated} → Alumni (diarsipkan)
                                            </span>
                                            {info6.retained > 0 && (
                                                <span className="font-semibold text-amber-900">
                                                    · {info6.retained} tetap Kelas 6
                                                </span>
                                            )}
                                            {info6.left > 0 && (
                                                <span className="font-semibold text-rose-700">
                                                    · {info6.left} pindah
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                )
                            })()}
                        </div>
                    )}

                    <div>
                        <label htmlFor="tahun-ajaran-baru-input" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                            Tahun Ajaran Baru *
                        </label>
                        <input
                            id="tahun-ajaran-baru-input"
                            type="text"
                            value={tahunAjaranBaru}
                            onChange={(e) => setTahunAjaranBaru(e.target.value)}
                            placeholder="Contoh: 2026/2027"
                            className="input-field font-mono tabular-nums"
                        />
                        <p className="text-[11px] text-[var(--ink-muted)] mt-1">
                            Format: TTTT/TTTT (contoh: 2026/2027)
                        </p>
                    </div>

                    <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 leading-relaxed">
                        <strong>Perhatian:</strong> Proses ini mengubah kelas seluruh siswa aktif sekaligus dan memperbarui tahun ajaran sekolah. Pembatalan (rollback) hanya tersedia selama <strong>24 jam</strong> setelah proses dijalankan. Disarankan mengunduh backup JSON terlebih dahulu.
                    </div>

                    <div className="flex justify-end gap-2.5 pt-3 border-t border-[var(--border-subtle)]">
                        <Button variant="outline" disabled={processing} onClick={closeModal}>
                            Batal
                        </Button>
                        <Button
                            variant="success"
                            loading={processing}
                            disabled={!tahunAjaranBaru.trim()}
                            onClick={handleKenaikanKelas}
                        >
                            Ya, Proses Sekarang
                        </Button>
                    </div>
                </div>
            </Modal>

            {/* ConfirmDialog Rollback 24 Jam */}
            <ConfirmDialog
                open={confirmRollbackOpen}
                title="Batalkan Kenaikan Kelas (Rollback)?"
                message={`Semua perubahan kenaikan kelas ${rollbackInfo?.fromYear || ""} → ${rollbackInfo?.toYear || ""} akan dibatalkan.\n\nSeluruh siswa akan dikembalikan ke kelas & status semula, riwayat kelas tahun ${rollbackInfo?.toYear || ""} akan dihapus, dan tahun ajaran sekolah dikembalikan ke ${rollbackInfo?.fromYear || ""}.`}
                confirmLabel="Ya, Batalkan Kenaikan"
                cancelLabel="Tutup"
                variant="warning"
                loading={rollingBack}
                onConfirm={handleRollback}
                onCancel={() => {
                    if (!rollingBack) setConfirmRollbackOpen(false)
                }}
            />
        </>
    )
}
