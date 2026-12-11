"use client"

import { useState, useEffect, useMemo } from "react"
import toast from "react-hot-toast"
import {
    Jurnal,
    JadwalPelajaranItem,
    DAY_NAMES_ID,
    toRoman,
    getItemYMD,
    getTodayYMD,
    groupScheduleForDay,
} from "./types"

export function JurnalModal({
    jurnal,
    kelas,
    isModePAI,
    activeMapel,
    mapelList,
    schedule,
    totalSiswa,
    defaultDate,
    onClose,
    onSave,
}: {
    jurnal: Jurnal | null
    kelas: number
    isModePAI?: boolean
    activeMapel?: string | null
    mapelList: string[]
    schedule: JadwalPelajaranItem[]
    totalSiswa: number
    defaultDate?: string
    onClose: () => void
    onSave: () => void
}) {
    const [selectedEntryKelas, setSelectedEntryKelas] = useState<number>(jurnal?.kelas || (isModePAI ? 1 : kelas))
    const [form, setForm] = useState({
        tanggal: jurnal?.tanggal ? getItemYMD(jurnal.tanggal) : defaultDate || getTodayYMD(),
        jamKe: jurnal?.jamKe || "1-2",
        mapel: jurnal?.mapel || (isModePAI && activeMapel ? activeMapel : mapelList[0]) || "",
        materi: jurnal?.materi || "",
        jmlSakit: jurnal?.jmlSakit ?? 0,
        jmlIzin: jurnal?.jmlIzin ?? 0,
        jmlAlpha: jurnal?.jmlAlpha ?? 0,
        siswaAbsen: jurnal?.siswaAbsen || "",
        paraf: jurnal?.paraf || "✓",
        catatan: jurnal?.catatan || "",
    })

    const [loading, setLoading] = useState(false)
    const [customMapel, setCustomMapel] = useState<boolean>(
        () => !isModePAI && !!jurnal?.mapel && !mapelList.includes(jurnal.mapel)
    )

    const dayName = useMemo(() => {
        const [y, m, d] = form.tanggal.split("-").map(Number)
        const dt = new Date(y, m - 1, d)
        return DAY_NAMES_ID[dt.getDay()] || "Senin"
    }, [form.tanggal])

    const effectiveKelas = isModePAI ? selectedEntryKelas : kelas
    const [modalTotalSiswa, setModalTotalSiswa] = useState<number>(totalSiswa)
    const daySchedule = useMemo(() => {
        return groupScheduleForDay(schedule, dayName, effectiveKelas)
    }, [schedule, dayName, effectiveKelas])

    useEffect(() => {
        if (!isModePAI) {
            setModalTotalSiswa(totalSiswa)
            return
        }
        fetch(`/api/siswa?kelas=${effectiveKelas}`)
            .then((res) => (res.ok ? res.json() : []))
            .then((data) => {
                if (Array.isArray(data)) setModalTotalSiswa(data.length)
            })
            .catch(() => {})
    }, [effectiveKelas, isModePAI, totalSiswa])

    useEffect(() => {
        if (!jurnal) {
            fetch(`/api/absensi?kelas=${effectiveKelas}&tanggal=${form.tanggal}`)
                .then((res) => (res.ok ? res.json() : []))
                .then((data) => {
                    if (Array.isArray(data) && data.length > 0) {
                        const sList = data
                            .filter((x: { status: string; siswa?: { nama?: string } }) => x.status === "S")
                            .map((x: { siswa?: { nama?: string } }) => x.siswa?.nama || "Siswa")
                        const iList = data
                            .filter((x: { status: string; siswa?: { nama?: string } }) => x.status === "I")
                            .map((x: { siswa?: { nama?: string } }) => x.siswa?.nama || "Siswa")
                        const aList = data
                            .filter((x: { status: string; siswa?: { nama?: string } }) => x.status === "A")
                            .map((x: { siswa?: { nama?: string } }) => x.siswa?.nama || "Siswa")

                        const parts: string[] = []
                        if (sList.length > 0) parts.push(`Sakit: ${sList.join(", ")}`)
                        if (iList.length > 0) parts.push(`Izin: ${iList.join(", ")}`)
                        if (aList.length > 0) parts.push(`Alpa: ${aList.join(", ")}`)

                        setForm((f) => ({
                            ...f,
                            jmlSakit: sList.length,
                            jmlIzin: iList.length,
                            jmlAlpha: aList.length,
                            siswaAbsen: parts.join(" | "),
                        }))
                    } else {
                        setForm((f) => ({
                            ...f,
                            jmlSakit: 0,
                            jmlIzin: 0,
                            jmlAlpha: 0,
                            siswaAbsen: "",
                        }))
                    }
                })
                .catch(() => {})
        }
    }, [effectiveKelas, form.tanggal, jurnal])

    const tdkHadir = (form.jmlSakit || 0) + (form.jmlIzin || 0) + (form.jmlAlpha || 0)
    const hadir = Math.max(0, modalTotalSiswa - tdkHadir)

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault()
        setLoading(true)

        try {
            const url = jurnal ? `/api/jurnal/${jurnal.id}` : "/api/jurnal"
            const method = jurnal ? "PUT" : "POST"

            const isAgenda =
                form.jamKe.includes("06.") ||
                form.mapel.toLowerCase().includes("upacara") ||
                form.mapel.toLowerCase().includes("senam") ||
                form.mapel.toLowerCase().includes("literasi")

            const payload = {
                ...form,
                kelas: effectiveKelas,
                metode: jurnal?.metode || "-",
                kategori: isAgenda ? "AGENDA" : "KBM",
                jmlHadir: hadir,
                jmlTdkHadir: tdkHadir,
            }

            const res = await fetch(url, {
                method,
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload),
            })

            if (res.ok) {
                toast.success(jurnal ? "Catatan berhasil diperbarui" : "Catatan berhasil ditambahkan")
                onSave()
            } else {
                const err = await res.json().catch(() => null)
                toast.error(err?.error || "Gagal menyimpan catatan")
            }
        } catch {
            toast.error("Terjadi kesalahan")
        } finally {
            setLoading(false)
        }
    }

    const quickReflections = [
        "✨ Tujuan Pembelajaran (TP) tercapai optimal",
        "🔄 Perlu pendampingan remedial untuk sebagian siswa",
        "⏳ Materi dilanjutkan pada pertemuan berikutnya",
        "🎯 Asesmen formatif terlaksana dengan baik",
    ]

    return (
        <div
            className="fixed inset-0 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 z-50 overflow-y-auto"
            role="dialog"
            aria-modal="true"
        >
            <div className="bg-white border border-[var(--border)] rounded-xl shadow-xl w-full max-w-lg overflow-hidden my-auto">
                <div className="p-4 border-b border-[var(--border)] flex justify-between items-center bg-gray-50">
                    <h2 className="text-base font-bold text-[var(--foreground)]">
                        {jurnal ? "Edit Agenda Mengajar Guru" : "Tambah Agenda Mengajar Guru"}
                    </h2>
                    <button
                        type="button"
                        aria-label="Tutup"
                        onClick={onClose}
                        className="w-7 h-7 flex items-center justify-center rounded-md text-[var(--accents-5)] hover:text-black transition-colors"
                    >
                        ✕
                    </button>
                </div>

                <form onSubmit={handleSubmit} className="p-4 space-y-3.5 max-h-[85vh] overflow-y-auto">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                            <label className="block text-xs font-semibold text-[var(--accents-6)] mb-1">
                                Tanggal Pembelajaran
                            </label>
                            <input
                                type="date"
                                value={form.tanggal}
                                onChange={(e) => setForm({ ...form, tanggal: e.target.value })}
                                className="w-full px-3 py-2 bg-white border border-[var(--border)] rounded-md text-sm outline-none focus:ring-1 focus:ring-black font-semibold"
                                required
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-semibold text-[var(--accents-6)] mb-1">
                                {isModePAI ? "Kelas Sasaran (Lintas Kelas)" : "Hari / Jadwal"}
                            </label>
                            {isModePAI ? (
                                <select
                                    value={selectedEntryKelas}
                                    onChange={(e) => setSelectedEntryKelas(Number(e.target.value))}
                                    className="w-full h-[38px] px-3 bg-white border border-[var(--border)] rounded-md text-sm font-semibold outline-none focus:ring-1 focus:ring-black"
                                >
                                    {[1, 2, 3, 4, 5, 6].map((k) => (
                                        <option key={k} value={k}>
                                            Kelas {toRoman(k)} ({dayName})
                                        </option>
                                    ))}
                                </select>
                            ) : (
                                <div className="h-[38px] px-3 flex items-center bg-gray-100 rounded-md text-sm font-bold text-gray-800 border border-gray-200">
                                    {dayName}, Kelas {toRoman(kelas)}
                                </div>
                            )}
                        </div>
                    </div>

                    {daySchedule.length > 0 && (
                        <div className="p-2.5 bg-blue-50/70 border border-blue-200 rounded-lg">
                            <span className="block text-[11px] font-bold text-blue-900 mb-1.5">
                                💡 Klik Jadwal Hari {dayName} untuk Mengisi Cepat:
                            </span>
                            <div className="flex flex-wrap gap-1.5">
                                {daySchedule.map((s, idx) => (
                                    <button
                                        key={idx}
                                        type="button"
                                        onClick={() => {
                                            setForm((prev) => ({
                                                ...prev,
                                                jamKe: s.jamKeDisplay,
                                                mapel: s.mapel,
                                                materi:
                                                    prev.materi ||
                                                    (s.kategori === "AGENDA"
                                                        ? `Pelaksanaan kegiatan ${s.mapel}`
                                                        : `Pembelajaran ${s.mapel} sesuai tujuan pembelajaran modul ajar`),
                                            }))
                                        }}
                                        className="px-2 py-1 bg-white border border-blue-300 rounded text-[11px] font-medium text-blue-900 hover:bg-blue-600 hover:text-white transition-colors shadow-2xs"
                                    >
                                        {s.jamKeDisplay === "06.25 - 07.00" ? "06.25" : `Jam ${s.jamKeDisplay}`}: {s.mapel}
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                            <label className="block text-xs font-semibold text-[var(--accents-6)] mb-1">
                                Jam Pelajaran Ke-
                            </label>
                            <input
                                type="text"
                                value={form.jamKe}
                                onChange={(e) => setForm({ ...form, jamKe: e.target.value })}
                                placeholder="Contoh: 1-2 atau 06.25 - 07.00"
                                className="w-full px-3 py-2 bg-white border border-[var(--border)] rounded-md text-sm outline-none focus:ring-1 focus:ring-black"
                                required
                            />
                        </div>
                        <div>
                            <div className="flex justify-between items-center mb-1">
                                <label className="text-xs font-semibold text-[var(--accents-6)]">Mata Pelajaran</label>
                                <button
                                    type="button"
                                    onClick={() => setCustomMapel(!customMapel)}
                                    className="text-[11px] text-blue-600 hover:underline"
                                >
                                    {customMapel ? "Pilih dari Daftar" : "Ketik Manual"}
                                </button>
                            </div>
                            {customMapel ? (
                                <input
                                    type="text"
                                    value={form.mapel}
                                    onChange={(e) => setForm({ ...form, mapel: e.target.value })}
                                    placeholder="Nama Mapel / Kegiatan..."
                                    className="w-full px-3 py-2 bg-white border border-[var(--border)] rounded-md text-sm outline-none focus:ring-1 focus:ring-black"
                                    required
                                />
                            ) : (
                                <select
                                    value={form.mapel}
                                    onChange={(e) => setForm({ ...form, mapel: e.target.value })}
                                    className="w-full px-3 py-2 bg-white border border-[var(--border)] rounded-md text-sm outline-none focus:ring-1 focus:ring-black"
                                    required
                                >
                                    {mapelList.map((m) => (
                                        <option key={m} value={m}>
                                            {m}
                                        </option>
                                    ))}
                                </select>
                            )}
                        </div>
                    </div>

                    <div>
                        <label className="block text-xs font-semibold text-[var(--accents-6)] mb-1">
                            Materi Ajar / Tujuan Pembelajaran
                        </label>
                        <textarea
                            value={form.materi}
                            onChange={(e) => setForm({ ...form, materi: e.target.value })}
                            placeholder="Tuliskan materi pokok atau capaian pembelajaran yang diajarkan..."
                            className="w-full px-3 py-2 bg-white border border-[var(--border)] rounded-md text-sm outline-none focus:ring-1 focus:ring-black"
                            rows={2}
                            required
                        />
                    </div>

                    <div className="p-3.5 bg-gray-50 border border-gray-200 rounded-lg space-y-3">
                        <label className="block text-xs font-bold text-gray-800 uppercase tracking-wider">
                            Kehadiran Siswa:
                        </label>
                        <div className="grid grid-cols-3 gap-3">
                            <div>
                                <label className="block text-[11px] font-semibold text-amber-800 mb-1">Sakit (S)</label>
                                <input
                                    type="number"
                                    min={0}
                                    value={form.jmlSakit}
                                    onChange={(e) => setForm({ ...form, jmlSakit: Number(e.target.value) })}
                                    className="w-full px-2.5 py-1.5 bg-white border border-gray-300 rounded text-center text-sm font-bold text-amber-900"
                                />
                            </div>
                            <div>
                                <label className="block text-[11px] font-semibold text-blue-800 mb-1">Izin (I)</label>
                                <input
                                    type="number"
                                    min={0}
                                    value={form.jmlIzin}
                                    onChange={(e) => setForm({ ...form, jmlIzin: Number(e.target.value) })}
                                    className="w-full px-2.5 py-1.5 bg-white border border-gray-300 rounded text-center text-sm font-bold text-blue-900"
                                />
                            </div>
                            <div>
                                <label className="block text-[11px] font-semibold text-red-800 mb-1">Alpha (A)</label>
                                <input
                                    type="number"
                                    min={0}
                                    value={form.jmlAlpha}
                                    onChange={(e) => setForm({ ...form, jmlAlpha: Number(e.target.value) })}
                                    className="w-full px-2.5 py-1.5 bg-white border border-gray-300 rounded text-center text-sm font-bold text-red-900"
                                />
                            </div>
                        </div>

                        <div>
                            <label className="block text-[11px] font-semibold text-gray-700 mb-1">
                                Rincian Nama Siswa Tidak Hadir (Otomatis dari Presensi):
                            </label>
                            <input
                                type="text"
                                value={form.siswaAbsen}
                                onChange={(e) => setForm({ ...form, siswaAbsen: e.target.value })}
                                placeholder="Contoh: Sakit: Budi, Siti | Alpa: Rian"
                                className="w-full px-3 py-1.5 bg-white border border-gray-300 rounded text-xs text-gray-900 outline-none focus:ring-1 focus:ring-black"
                            />
                        </div>

                        <div className="pt-2 border-t border-gray-200 grid grid-cols-2 gap-3 text-xs">
                            <div className="bg-emerald-50 p-2 rounded border border-emerald-200 text-center">
                                <span className="text-emerald-700 block text-[11px] font-medium">Jml Hadir:</span>
                                <span className="text-base font-bold text-emerald-900">{hadir} Siswa</span>
                            </div>
                            <div className="bg-red-50 p-2 rounded border border-red-200 text-center">
                                <span className="text-red-700 block text-[11px] font-medium">Jml Tdk Hadir:</span>
                                <span className="text-base font-bold text-red-900">{tdkHadir} Siswa</span>
                            </div>
                        </div>
                    </div>

                    <div>
                        <div className="flex justify-between items-center mb-1">
                            <label className="text-xs font-semibold text-[var(--accents-6)]">
                                Refleksi KBM / Catatan Tindak Lanjut
                            </label>
                            <span className="text-[10px] text-gray-400">Pilih template cepat di bawah:</span>
                        </div>
                        <input
                            type="text"
                            value={form.catatan}
                            onChange={(e) => setForm({ ...form, catatan: e.target.value })}
                            placeholder="Catatan hasil KBM / ketercapaian materi..."
                            className="w-full px-3 py-2 bg-white border border-[var(--border)] rounded-md text-sm outline-none focus:ring-1 focus:ring-black mb-1.5"
                        />
                        <div className="flex flex-wrap gap-1">
                            {quickReflections.map((tmpl, idx) => (
                                <button
                                    key={idx}
                                    type="button"
                                    onClick={() => setForm((f) => ({ ...f, catatan: tmpl }))}
                                    className="px-2 py-0.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded text-[10px] transition-colors"
                                >
                                    {tmpl}
                                </button>
                            ))}
                        </div>
                    </div>

                    <div>
                        <label className="block text-xs font-semibold text-[var(--accents-6)] mb-1">Paraf Guru</label>
                        <input
                            type="text"
                            value={form.paraf}
                            onChange={(e) => setForm({ ...form, paraf: e.target.value })}
                            placeholder="✓ / Inisial"
                            className="w-full px-3 py-2 bg-white border border-[var(--border)] rounded-md text-sm outline-none focus:ring-1 focus:ring-black text-center font-bold"
                        />
                    </div>

                    <div className="flex gap-3 pt-3 border-t border-[var(--border)]">
                        <button
                            type="button"
                            onClick={onClose}
                            className="flex-1 px-4 py-2 text-sm font-medium text-[var(--accents-6)] hover:text-black border border-[var(--border)] rounded-md transition-colors"
                        >
                            Batal
                        </button>
                        <button
                            type="submit"
                            disabled={loading}
                            className="flex-1 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-md text-sm font-semibold transition-colors disabled:opacity-50"
                        >
                            {loading ? "Menyimpan..." : jurnal ? "Simpan Perubahan" : "Simpan Agenda"}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    )
}
