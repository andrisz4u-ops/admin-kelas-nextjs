"use client"

import React, { useState, useEffect } from "react"
import toast from "react-hot-toast"
import { KenaikanPreview, SchoolSettings } from "./types"
import { useSchoolSettings } from "@/components/SchoolSettingsProvider"
import { SectionCard, Button, StatusBadge, Modal, StatCardSkeleton } from "@/components/ui"

interface KenaikanKelasSectionProps {
    kenaikanPreview: KenaikanPreview | null
    kenaikanLoading: boolean
    fetchKenaikanPreview: () => void
    setSchool: React.Dispatch<React.SetStateAction<SchoolSettings>>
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

    useEffect(() => {
        if (showModal && !tahunAjaranBaru && kenaikanPreview?.tahunAjaranBaru) {
            setTahunAjaranBaru(kenaikanPreview.tahunAjaranBaru)
        }
    }, [showModal, tahunAjaranBaru, kenaikanPreview])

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
                body: JSON.stringify({ tahunAjaranBaru: trimmed }),
            })
            const result = await res.json().catch(() => ({}))
            if (res.ok) {
                toast.success(result.message || "Kenaikan kelas berhasil diproses!")
                setShowModal(false)
                setTahunAjaranBaru("")
                const schoolRes = await fetch("/api/settings/school", { cache: "no-store" })
                if (schoolRes.ok) {
                    const data = await schoolRes.json()
                    if (data) setSchool(data)
                }
                await refreshSettings()
                fetchKenaikanPreview()
            } else {
                toast.error(result.error || "Gagal memproses kenaikan kelas")
            }
        } catch {
            toast.error("Terjadi kesalahan saat memproses kenaikan kelas")
        } finally {
            setProcessing(false)
        }
    }

    const totalSiswaAktif = kenaikanPreview
        ? Object.values(kenaikanPreview.perKelas).reduce((a, b) => a + b, 0)
        : 0

    return (
        <>
            <SectionCard
                title="Kenaikan Kelas & Pengarsipan Alumni"
                description="Proses kenaikan kelas massal akhir tahun ajaran secara aman dengan pengarsipan otomatis alumni kelas 6."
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
                                <li>Kelas 1 dikosongkan dan siap diisi peserta didik baru.</li>
                                <li>Tahun ajaran sekolah diperbarui otomatis ke tahun ajaran baru.</li>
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
                                {[1, 2, 3, 4, 5, 6].map((k) => (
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
                                            {kenaikanPreview.perKelas[k] || 0}
                                        </p>
                                        <p className="text-xs font-semibold">
                                            {k === 6 ? (
                                                <span className="text-amber-800">→ Alumni</span>
                                            ) : (
                                                <span className="text-teal-700">→ Kelas {k + 1}</span>
                                            )}
                                        </p>
                                    </div>
                                ))}
                            </div>
                        </div>
                    ) : null}

                    <div className="flex justify-end pt-2 border-t border-[var(--border-subtle)]">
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
                description="Periksa rincian perpindahan kelas dan tentukan tahun ajaran baru."
                maxWidth="lg"
            >
                <div className="space-y-4">
                    {kenaikanPreview && (
                        <div className="space-y-1.5">
                            <p className="text-xs font-semibold text-[var(--ink-muted)] uppercase tracking-wider mb-2">
                                Rincian Perpindahan Kelas
                            </p>
                            {[1, 2, 3, 4, 5].map((k) => (
                                <div
                                    key={k}
                                    className="flex items-center justify-between text-sm py-2 px-3 rounded-lg bg-slate-50 border border-[var(--border-subtle)]"
                                >
                                    <span className="text-[var(--ink-secondary)] tabular-nums">
                                        Kelas {k} ({kenaikanPreview.perKelas[k] || 0} siswa)
                                    </span>
                                    <span className="font-semibold text-teal-700">→ Kelas {k + 1}</span>
                                </div>
                            ))}
                            <div className="flex items-center justify-between text-sm py-2 px-3 rounded-lg bg-amber-50 border border-amber-200">
                                <span className="text-amber-900 tabular-nums">
                                    Kelas 6 ({kenaikanPreview.perKelas[6] || 0} siswa)
                                </span>
                                <span className="font-semibold text-amber-800">→ Alumni (diarsipkan)</span>
                            </div>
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
                        <strong>Perhatian:</strong> Proses ini mengubah kelas seluruh siswa aktif sekaligus dan tidak dapat dibatalkan. Disarankan mengunduh backup JSON terlebih dahulu.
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
        </>
    )
}
