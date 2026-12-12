"use client"

import React from "react"
import { Modal, Button } from "@/components/ui"

export interface EventFormState {
    judul: string
    tanggalMulai: string
    tanggalSelesai: string
    tipe: string
    isLibur: boolean
    semester: number
    deskripsi: string
}

export interface ConfigFormState {
    semester1Mulai: string
    semester1Selesai: string
    semester2Mulai: string
    semester2Selesai: string
}

export function KalenderEventModal({
    isEditing,
    eventForm,
    setEventForm,
    saving,
    onSubmit,
    onClose,
}: {
    isEditing: boolean
    eventForm: EventFormState
    setEventForm: React.Dispatch<React.SetStateAction<EventFormState>>
    saving: boolean
    onSubmit: (e: React.FormEvent) => void
    onClose: () => void
}) {
    return (
        <Modal
            isOpen
            onClose={onClose}
            title={isEditing ? "Edit Agenda Kalender" : "Tambah Agenda Kalender"}
            description="Catat kegiatan sekolah, ujian, atau hari libur pada kalender pendidikan"
            maxWidth="md"
        >
            <form onSubmit={onSubmit} className="space-y-4">
                <div>
                    <label
                        htmlFor="kalender-event-judul"
                        className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1"
                    >
                        Judul Agenda *
                    </label>
                    <input
                        id="kalender-event-judul"
                        type="text"
                        required
                        value={eventForm.judul}
                        onChange={(e) => setEventForm({ ...eventForm, judul: e.target.value })}
                        placeholder="Contoh: Penilaian Tengah Semester / Upacara"
                        className="input-field"
                    />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                        <label
                            htmlFor="kalender-event-tipe"
                            className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1"
                        >
                            Kategori
                        </label>
                        <select
                            id="kalender-event-tipe"
                            value={eventForm.tipe}
                            onChange={(e) => {
                                const nextTipe = e.target.value
                                setEventForm((prev) => ({
                                    ...prev,
                                    tipe: nextTipe,
                                    isLibur: nextTipe === "holiday" ? true : prev.isLibur,
                                }))
                            }}
                            className="input-field cursor-pointer"
                        >
                            <option value="event">Kegiatan Sekolah</option>
                            <option value="holiday">Hari Libur</option>
                            <option value="exam">Ujian / Penilaian</option>
                            <option value="semester">Awal / Rapor Semester</option>
                        </select>
                    </div>
                    <div>
                        <label
                            htmlFor="kalender-event-semester"
                            className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1"
                        >
                            Semester
                        </label>
                        <select
                            id="kalender-event-semester"
                            value={eventForm.semester}
                            onChange={(e) =>
                                setEventForm({ ...eventForm, semester: Number(e.target.value) })
                            }
                            className="input-field cursor-pointer"
                        >
                            <option value={1}>Semester 1 (Ganjil)</option>
                            <option value={2}>Semester 2 (Genap)</option>
                        </select>
                    </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                        <label
                            htmlFor="kalender-event-mulai"
                            className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1"
                        >
                            Tanggal Mulai *
                        </label>
                        <input
                            id="kalender-event-mulai"
                            type="date"
                            required
                            value={eventForm.tanggalMulai}
                            onChange={(e) =>
                                setEventForm({ ...eventForm, tanggalMulai: e.target.value })
                            }
                            className="input-field font-mono tabular-nums"
                        />
                    </div>
                    <div>
                        <label
                            htmlFor="kalender-event-selesai"
                            className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1"
                        >
                            Tanggal Selesai (Opsional)
                        </label>
                        <input
                            id="kalender-event-selesai"
                            type="date"
                            min={eventForm.tanggalMulai || undefined}
                            value={eventForm.tanggalSelesai}
                            onChange={(e) =>
                                setEventForm({ ...eventForm, tanggalSelesai: e.target.value })
                            }
                            className="input-field font-mono tabular-nums"
                        />
                    </div>
                </div>

                <div className="flex items-center gap-2.5 pt-1">
                    <input
                        type="checkbox"
                        id="isLiburCheckbox"
                        checked={eventForm.isLibur}
                        onChange={(e) =>
                            setEventForm({ ...eventForm, isLibur: e.target.checked })
                        }
                        className="w-4 h-4 accent-[var(--brand-primary)] rounded cursor-pointer"
                    />
                    <label
                        htmlFor="isLiburCheckbox"
                        className="text-xs font-semibold text-[var(--ink-primary)] cursor-pointer"
                    >
                        Libur KBM (Siswa tidak belajar efektif)
                    </label>
                </div>

                <div>
                    <label
                        htmlFor="kalender-event-deskripsi"
                        className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1"
                    >
                        Keterangan / Catatan
                    </label>
                    <textarea
                        id="kalender-event-deskripsi"
                        rows={2}
                        value={eventForm.deskripsi}
                        onChange={(e) =>
                            setEventForm({ ...eventForm, deskripsi: e.target.value })
                        }
                        placeholder="Catatan tambahan agenda..."
                        className="input-field"
                    />
                </div>

                <div className="flex justify-end gap-2.5 pt-3 border-t border-[var(--border-subtle)]">
                    <Button variant="outline" onClick={onClose}>
                        Batal
                    </Button>
                    <Button type="submit" variant="primary" loading={saving}>
                        {saving
                            ? "Menyimpan..."
                            : isEditing
                                ? "Simpan Perubahan"
                                : "Tambah Agenda"}
                    </Button>
                </div>
            </form>
        </Modal>
    )
}

export function KalenderConfigModal({
    tahunAjaran,
    configForm,
    setConfigForm,
    saving,
    onSubmit,
    onClose,
}: {
    tahunAjaran: string
    configForm: ConfigFormState
    setConfigForm: React.Dispatch<React.SetStateAction<ConfigFormState>>
    saving: boolean
    onSubmit: (e: React.FormEvent) => void
    onClose: () => void
}) {
    return (
        <Modal
            isOpen
            onClose={onClose}
            title="Rentang Tanggal Semester"
            description={`Tahun Ajaran ${tahunAjaran}`}
            maxWidth="md"
        >
            <form onSubmit={onSubmit} className="space-y-4">
                <p className="text-xs text-[var(--ink-secondary)] leading-relaxed bg-slate-50 p-3 rounded-[10px] border border-[var(--border-subtle)]">
                    Rentang tanggal ini digunakan untuk menghitung{" "}
                    <strong className="text-[var(--ink-primary)]">Rincian Pekan Efektif (RPE)</strong>{" "}
                    dan hari efektif KBM secara otomatis untuk Semester 1 &amp; Semester 2.
                </p>

                <div className="p-3.5 bg-[var(--brand-soft)]/50 border border-[#cfe0ec] rounded-[12px] space-y-2.5">
                    <p className="text-xs font-bold text-[var(--brand-primary)]">
                        Semester 1 (Ganjil)
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                            <label
                                htmlFor="kalender-sem1-mulai"
                                className="block text-[11px] font-semibold text-[var(--ink-secondary)] mb-1"
                            >
                                Tanggal Mulai
                            </label>
                            <input
                                id="kalender-sem1-mulai"
                                type="date"
                                required
                                value={configForm.semester1Mulai}
                                onChange={(e) =>
                                    setConfigForm({
                                        ...configForm,
                                        semester1Mulai: e.target.value,
                                    })
                                }
                                className="input-field text-xs font-mono tabular-nums"
                            />
                        </div>
                        <div>
                            <label
                                htmlFor="kalender-sem1-selesai"
                                className="block text-[11px] font-semibold text-[var(--ink-secondary)] mb-1"
                            >
                                Tanggal Selesai
                            </label>
                            <input
                                id="kalender-sem1-selesai"
                                type="date"
                                required
                                min={configForm.semester1Mulai || undefined}
                                value={configForm.semester1Selesai}
                                onChange={(e) =>
                                    setConfigForm({
                                        ...configForm,
                                        semester1Selesai: e.target.value,
                                    })
                                }
                                className="input-field text-xs font-mono tabular-nums"
                            />
                        </div>
                    </div>
                </div>

                <div className="p-3.5 bg-teal-50/60 border border-teal-200/80 rounded-[12px] space-y-2.5">
                    <p className="text-xs font-bold text-teal-900">Semester 2 (Genap)</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                            <label
                                htmlFor="kalender-sem2-mulai"
                                className="block text-[11px] font-semibold text-[var(--ink-secondary)] mb-1"
                            >
                                Tanggal Mulai
                            </label>
                            <input
                                id="kalender-sem2-mulai"
                                type="date"
                                required
                                value={configForm.semester2Mulai}
                                onChange={(e) =>
                                    setConfigForm({
                                        ...configForm,
                                        semester2Mulai: e.target.value,
                                    })
                                }
                                className="input-field text-xs font-mono tabular-nums"
                            />
                        </div>
                        <div>
                            <label
                                htmlFor="kalender-sem2-selesai"
                                className="block text-[11px] font-semibold text-[var(--ink-secondary)] mb-1"
                            >
                                Tanggal Selesai
                            </label>
                            <input
                                id="kalender-sem2-selesai"
                                type="date"
                                required
                                min={configForm.semester2Mulai || undefined}
                                value={configForm.semester2Selesai}
                                onChange={(e) =>
                                    setConfigForm({
                                        ...configForm,
                                        semester2Selesai: e.target.value,
                                    })
                                }
                                className="input-field text-xs font-mono tabular-nums"
                            />
                        </div>
                    </div>
                </div>

                <div className="flex justify-end gap-2.5 pt-3 border-t border-[var(--border-subtle)]">
                    <Button variant="outline" onClick={onClose}>
                        Batal
                    </Button>
                    <Button type="submit" variant="primary" loading={saving}>
                        {saving ? "Menyimpan..." : "Simpan Rentang"}
                    </Button>
                </div>
            </form>
        </Modal>
    )
}

export function KalenderCopyModal({
    tahunAjaran,
    copyTargetYear,
    setCopyTargetYear,
    saving,
    onSubmit,
    onClose,
}: {
    tahunAjaran: string
    copyTargetYear: string
    setCopyTargetYear: (v: string) => void
    saving: boolean
    onSubmit: (e: React.FormEvent) => void
    onClose: () => void
}) {
    return (
        <Modal
            isOpen
            onClose={onClose}
            title="Salin Kalender ke Tahun Baru"
            description="Duplikasi agenda, libur, dan rentang semester ke tahun ajaran berikutnya"
            maxWidth="md"
        >
            <form onSubmit={onSubmit} className="space-y-4">
                <p className="text-xs text-[var(--ink-secondary)] leading-relaxed bg-slate-50 p-3 rounded-[10px] border border-[var(--border-subtle)]">
                    Seluruh agenda, hari libur, dan rentang semester dari{" "}
                    <strong className="font-mono text-[var(--ink-primary)]">{tahunAjaran}</strong>{" "}
                    akan disalin ke tahun ajaran tujuan dengan penyesuaian tahun otomatis. Anda
                    tetap dapat menyunting tanggal agenda setelahnya.
                </p>

                <div>
                    <label
                        htmlFor="kalender-copy-target"
                        className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1"
                    >
                        Tahun Ajaran Tujuan *
                    </label>
                    <input
                        id="kalender-copy-target"
                        type="text"
                        required
                        value={copyTargetYear}
                        onChange={(e) => setCopyTargetYear(e.target.value)}
                        placeholder="Contoh: 2027/2028"
                        className="input-field font-mono font-semibold"
                    />
                </div>

                <div className="flex justify-end gap-2.5 pt-3 border-t border-[var(--border-subtle)]">
                    <Button variant="outline" onClick={onClose}>
                        Batal
                    </Button>
                    <Button type="submit" variant="success" loading={saving}>
                        {saving ? "Menyalin..." : "Salin Semua Agenda"}
                    </Button>
                </div>
            </form>
        </Modal>
    )
}
