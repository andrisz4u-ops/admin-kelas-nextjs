"use client"

import React from "react"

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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
            <div className="bg-white rounded-xl shadow-xl max-w-md w-full p-6 space-y-4">
                <div className="flex items-center justify-between border-b pb-3">
                    <h3 className="text-lg font-bold text-gray-900">
                        {isEditing ? "Edit Agenda Kalender" : "Tambah Agenda Kalender"}
                    </h3>
                    <button
                        type="button"
                        aria-label="Tutup"
                        onClick={onClose}
                        className="text-gray-400 hover:text-gray-600 text-lg font-bold"
                    >
                        ✕
                    </button>
                </div>

                <form onSubmit={onSubmit} className="space-y-3.5">
                    <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">Judul Agenda *</label>
                        <input
                            type="text"
                            required
                            value={eventForm.judul}
                            onChange={(e) => setEventForm({ ...eventForm, judul: e.target.value })}
                            placeholder="Contoh: Penilaian Tengah Semester / Upacara"
                            className="w-full text-sm px-3 py-2 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-blue-500 text-black"
                        />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                            <label className="block text-xs font-semibold text-gray-700 mb-1">Kategori</label>
                            <select
                                value={eventForm.tipe}
                                onChange={(e) =>
                                    setEventForm({
                                        ...eventForm,
                                        tipe: e.target.value,
                                        isLibur: e.target.value === "holiday" ? true : eventForm.isLibur,
                                    })
                                }
                                className="w-full text-sm px-3 py-2 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-blue-500 text-black"
                            >
                                <option value="event">Kegiatan Sekolah</option>
                                <option value="holiday">Hari Libur</option>
                                <option value="exam">Ujian / Penilaian</option>
                                <option value="semester">Awal / Rapor Semester</option>
                            </select>
                        </div>
                        <div>
                            <label className="block text-xs font-semibold text-gray-700 mb-1">Semester</label>
                            <select
                                value={eventForm.semester}
                                onChange={(e) => setEventForm({ ...eventForm, semester: Number(e.target.value) })}
                                className="w-full text-sm px-3 py-2 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-blue-500 text-black"
                            >
                                <option value={1}>Semester 1 (Ganjil)</option>
                                <option value={2}>Semester 2 (Genap)</option>
                            </select>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                            <label className="block text-xs font-semibold text-gray-700 mb-1">Tanggal Mulai *</label>
                            <input
                                type="date"
                                required
                                value={eventForm.tanggalMulai}
                                onChange={(e) => setEventForm({ ...eventForm, tanggalMulai: e.target.value })}
                                className="w-full text-sm px-3 py-2 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-blue-500 text-black"
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-semibold text-gray-700 mb-1">
                                Tanggal Selesai (Opsional)
                            </label>
                            <input
                                type="date"
                                value={eventForm.tanggalSelesai}
                                onChange={(e) => setEventForm({ ...eventForm, tanggalSelesai: e.target.value })}
                                className="w-full text-sm px-3 py-2 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-blue-500 text-black"
                            />
                        </div>
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                        <input
                            type="checkbox"
                            id="isLiburCheckbox"
                            checked={eventForm.isLibur}
                            onChange={(e) => setEventForm({ ...eventForm, isLibur: e.target.checked })}
                            className="w-4 h-4 text-blue-600 rounded border-gray-300 focus:ring-blue-500"
                        />
                        <label htmlFor="isLiburCheckbox" className="text-xs font-semibold text-gray-800 cursor-pointer">
                            Libur KBM (Siswa tidak belajar efektif)
                        </label>
                    </div>

                    <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">Keterangan / Catatan</label>
                        <textarea
                            rows={2}
                            value={eventForm.deskripsi}
                            onChange={(e) => setEventForm({ ...eventForm, deskripsi: e.target.value })}
                            placeholder="Catatan tambahan agenda..."
                            className="w-full text-sm px-3 py-2 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-blue-500 text-black"
                        />
                    </div>

                    <div className="flex justify-end gap-2 pt-3 border-t">
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-4 py-2 text-xs font-semibold text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-lg"
                        >
                            Batal
                        </button>
                        <button
                            type="submit"
                            disabled={saving}
                            className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-50"
                        >
                            {saving ? "Menyimpan..." : isEditing ? "Simpan Perubahan" : "Tambah Agenda"}
                        </button>
                    </div>
                </form>
            </div>
        </div>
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
            <div className="bg-white rounded-xl shadow-xl max-w-md w-full p-6 space-y-4">
                <div className="flex items-center justify-between border-b pb-3">
                    <div>
                        <h3 className="text-lg font-bold text-gray-900">Rentang Tanggal Semester</h3>
                        <p className="text-xs text-gray-500">Tahun Ajaran: {tahunAjaran}</p>
                    </div>
                    <button
                        type="button"
                        aria-label="Tutup"
                        onClick={onClose}
                        className="text-gray-400 hover:text-gray-600 text-lg font-bold"
                    >
                        ✕
                    </button>
                </div>

                <form onSubmit={onSubmit} className="space-y-4">
                    <div className="p-3 bg-blue-50 border border-blue-100 rounded-lg space-y-2">
                        <p className="text-xs font-bold text-blue-900">Semester 1 (Ganjil)</p>
                        <div className="grid grid-cols-2 gap-2">
                            <div>
                                <label className="text-[11px] font-semibold text-gray-600">Tanggal Mulai</label>
                                <input
                                    type="date"
                                    required
                                    value={configForm.semester1Mulai}
                                    onChange={(e) => setConfigForm({ ...configForm, semester1Mulai: e.target.value })}
                                    className="w-full text-xs px-2.5 py-1.5 border rounded outline-none text-black"
                                />
                            </div>
                            <div>
                                <label className="text-[11px] font-semibold text-gray-600">Tanggal Selesai</label>
                                <input
                                    type="date"
                                    required
                                    value={configForm.semester1Selesai}
                                    onChange={(e) => setConfigForm({ ...configForm, semester1Selesai: e.target.value })}
                                    className="w-full text-xs px-2.5 py-1.5 border rounded outline-none text-black"
                                />
                            </div>
                        </div>
                    </div>

                    <div className="p-3 bg-emerald-50 border border-emerald-100 rounded-lg space-y-2">
                        <p className="text-xs font-bold text-emerald-900">Semester 2 (Genap)</p>
                        <div className="grid grid-cols-2 gap-2">
                            <div>
                                <label className="text-[11px] font-semibold text-gray-600">Tanggal Mulai</label>
                                <input
                                    type="date"
                                    required
                                    value={configForm.semester2Mulai}
                                    onChange={(e) => setConfigForm({ ...configForm, semester2Mulai: e.target.value })}
                                    className="w-full text-xs px-2.5 py-1.5 border rounded outline-none text-black"
                                />
                            </div>
                            <div>
                                <label className="text-[11px] font-semibold text-gray-600">Tanggal Selesai</label>
                                <input
                                    type="date"
                                    required
                                    value={configForm.semester2Selesai}
                                    onChange={(e) => setConfigForm({ ...configForm, semester2Selesai: e.target.value })}
                                    className="w-full text-xs px-2.5 py-1.5 border rounded outline-none text-black"
                                />
                            </div>
                        </div>
                    </div>

                    <div className="flex justify-end gap-2 pt-2 border-t">
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-4 py-2 text-xs font-semibold text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-lg"
                        >
                            Batal
                        </button>
                        <button
                            type="submit"
                            disabled={saving}
                            className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-50"
                        >
                            {saving ? "Menyimpan..." : "Simpan Rentang"}
                        </button>
                    </div>
                </form>
            </div>
        </div>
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
            <div className="bg-white rounded-xl shadow-xl max-w-md w-full p-6 space-y-4">
                <div className="flex items-center justify-between border-b pb-3">
                    <h3 className="text-lg font-bold text-gray-900">Salin Kalender ke Tahun Baru</h3>
                    <button
                        type="button"
                        aria-label="Tutup"
                        onClick={onClose}
                        className="text-gray-400 hover:text-gray-600 text-lg font-bold"
                    >
                        ✕
                    </button>
                </div>

                <form onSubmit={onSubmit} className="space-y-4">
                    <p className="text-xs text-gray-600 leading-relaxed">
                        Fitur ini akan menduplikasi seluruh agenda, libur, dan rentang semester dari{" "}
                        <span className="font-bold text-black">{tahunAjaran}</span> ke tahun ajaran baru dengan tanggal otomatis dimajukan 1 tahun. Anda tetap dapat mengedit tanggal agenda setelahnya.
                    </p>

                    <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">Tahun Ajaran Tujuan *</label>
                        <input
                            type="text"
                            required
                            value={copyTargetYear}
                            onChange={(e) => setCopyTargetYear(e.target.value)}
                            placeholder="Contoh: 2027/2028"
                            className="w-full text-sm px-3 py-2 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-blue-500 text-black"
                        />
                    </div>

                    <div className="flex justify-end gap-2 pt-2 border-t">
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-4 py-2 text-xs font-semibold text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-lg"
                        >
                            Batal
                        </button>
                        <button
                            type="submit"
                            disabled={saving}
                            className="px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg disabled:opacity-50"
                        >
                            {saving ? "Menyalin..." : "Salin Semua Agenda"}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    )
}
