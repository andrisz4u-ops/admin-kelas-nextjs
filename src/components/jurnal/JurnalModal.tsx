"use client"

import { useState, useEffect, useMemo } from "react"
import toast from "react-hot-toast"
import { Modal, Button } from "@/components/ui"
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
    const [selectedEntryKelas, setSelectedEntryKelas] = useState<number>(
        jurnal?.kelas || (isModePAI ? 1 : kelas)
    )
    const [form, setForm] = useState({
        tanggal: jurnal?.tanggal ? getItemYMD(jurnal.tanggal) : defaultDate || getTodayYMD(),
        jamKe: jurnal?.jamKe || "1-2",
        mapel:
            jurnal?.mapel ||
            (isModePAI && activeMapel ? activeMapel : mapelList[0]) ||
            "",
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
        if (!y || !m || !d) return "Senin"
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
        let cancelled = false
        fetch(`/api/siswa?kelas=${effectiveKelas}`)
            .then((res) => (res.ok ? res.json() : []))
            .then((data) => {
                if (!cancelled && Array.isArray(data)) setModalTotalSiswa(data.length)
            })
            .catch(() => {})
        return () => {
            cancelled = true
        }
    }, [effectiveKelas, isModePAI, totalSiswa])

    useEffect(() => {
        if (jurnal) return
        let cancelled = false
        fetch(`/api/absensi?kelas=${effectiveKelas}&tanggal=${form.tanggal}`)
            .then((res) => (res.ok ? res.json() : []))
            .then((data) => {
                if (cancelled) return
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
        return () => {
            cancelled = true
        }
    }, [effectiveKelas, form.tanggal, jurnal])

    const tdkHadir = (form.jmlSakit || 0) + (form.jmlIzin || 0) + (form.jmlAlpha || 0)
    const hadir = Math.max(0, modalTotalSiswa - tdkHadir)

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault()
        if (loading) return
        if (!form.mapel.trim() || !form.materi.trim()) {
            toast.error("Mata pelajaran dan materi ajar wajib diisi")
            return
        }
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
                toast.success(
                    jurnal ? "Catatan berhasil diperbarui" : "Catatan berhasil ditambahkan"
                )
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
        "Tujuan Pembelajaran (TP) tercapai optimal",
        "Perlu pendampingan remedial untuk sebagian siswa",
        "Materi dilanjutkan pada pertemuan berikutnya",
        "Asesmen formatif terlaksana dengan baik",
    ]

    return (
        <Modal
            isOpen
            onClose={onClose}
            title={jurnal ? "Edit Agenda Mengajar Guru" : "Tambah Agenda Mengajar Guru"}
            description="Lengkapi informasi jam pelajaran, materi ajar, dan ringkasan kehadiran siswa"
            maxWidth="lg"
        >
            <form onSubmit={handleSubmit} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                        <label
                            htmlFor="jurnal-tanggal"
                            className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1"
                        >
                            Tanggal Pembelajaran
                        </label>
                        <input
                            id="jurnal-tanggal"
                            type="date"
                            value={form.tanggal}
                            onChange={(e) => setForm({ ...form, tanggal: e.target.value })}
                            className="input-field font-mono tabular-nums font-semibold"
                            required
                        />
                    </div>
                    <div>
                        <label
                            htmlFor={isModePAI ? "jurnal-kelas-sasaran" : undefined}
                            className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1"
                        >
                            {isModePAI ? "Kelas Sasaran (Lintas Kelas)" : "Hari / Kelas"}
                        </label>
                        {isModePAI ? (
                            <select
                                id="jurnal-kelas-sasaran"
                                value={selectedEntryKelas}
                                onChange={(e) => setSelectedEntryKelas(Number(e.target.value))}
                                className="input-field font-semibold cursor-pointer"
                            >
                                {[1, 2, 3, 4, 5, 6].map((k) => (
                                    <option key={k} value={k}>
                                        Kelas {toRoman(k)} ({dayName})
                                    </option>
                                ))}
                            </select>
                        ) : (
                            <div className="h-[38px] px-3 flex items-center bg-slate-100 rounded-[10px] text-sm font-semibold text-[var(--ink-primary)] border border-[var(--border-subtle)]">
                                {dayName}, Kelas {toRoman(kelas)}
                            </div>
                        )}
                    </div>
                </div>

                {daySchedule.length > 0 && (
                    <div className="p-3 bg-[var(--brand-soft)]/60 border border-[#cfe0ec] rounded-[10px]">
                        <span className="block text-[11px] font-bold text-[var(--brand-primary)] mb-1.5">
                            Isi cepat dari jadwal hari {dayName}:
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
                                    className="px-2.5 py-1 bg-white border border-[#c9ddea] rounded-[8px] text-[11px] font-semibold text-[var(--brand-primary)] hover:bg-[var(--brand-primary)] hover:text-white transition-colors cursor-pointer"
                                >
                                    {s.jamKeDisplay === "06.25 - 07.00"
                                        ? "06.25"
                                        : `Jam ${s.jamKeDisplay}`}
                                    : {s.mapel}
                                </button>
                            ))}
                        </div>
                    </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                        <label
                            htmlFor="jurnal-jamke"
                            className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1"
                        >
                            Jam Pelajaran Ke-
                        </label>
                        <input
                            id="jurnal-jamke"
                            type="text"
                            value={form.jamKe}
                            onChange={(e) => setForm({ ...form, jamKe: e.target.value })}
                            placeholder="Contoh: 1-2 atau 06.25 - 07.00"
                            className="input-field font-mono"
                            required
                        />
                    </div>
                    <div>
                        <div className="flex justify-between items-center mb-1">
                            <label
                                htmlFor="jurnal-mapel"
                                className="text-xs font-semibold text-[var(--ink-secondary)]"
                            >
                                Mata Pelajaran
                            </label>
                            <button
                                type="button"
                                onClick={() => setCustomMapel(!customMapel)}
                                className="text-[11px] font-semibold text-[var(--brand-primary)] hover:underline cursor-pointer"
                            >
                                {customMapel ? "Pilih dari Daftar" : "Ketik Manual"}
                            </button>
                        </div>
                        {customMapel ? (
                            <input
                                id="jurnal-mapel"
                                type="text"
                                value={form.mapel}
                                onChange={(e) => setForm({ ...form, mapel: e.target.value })}
                                placeholder="Nama Mapel / Kegiatan..."
                                className="input-field"
                                required
                            />
                        ) : (
                            <select
                                id="jurnal-mapel"
                                value={form.mapel}
                                onChange={(e) => setForm({ ...form, mapel: e.target.value })}
                                className="input-field cursor-pointer"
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
                    <label
                        htmlFor="jurnal-materi"
                        className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1"
                    >
                        Materi Ajar / Tujuan Pembelajaran
                    </label>
                    <textarea
                        id="jurnal-materi"
                        value={form.materi}
                        onChange={(e) => setForm({ ...form, materi: e.target.value })}
                        placeholder="Tuliskan materi pokok atau capaian pembelajaran yang diajarkan..."
                        className="input-field"
                        rows={2}
                        required
                    />
                </div>

                <div className="p-3.5 bg-slate-50 border border-[var(--border-subtle)] rounded-[12px] space-y-3">
                    <span className="block text-xs font-bold text-[var(--ink-primary)] uppercase tracking-wider">
                        Kehadiran Siswa
                    </span>
                    <div className="grid grid-cols-3 gap-3">
                        <div>
                            <label
                                htmlFor="jurnal-sakit"
                                className="block text-[11px] font-semibold text-amber-800 mb-1"
                            >
                                Sakit (S)
                            </label>
                            <input
                                id="jurnal-sakit"
                                type="number"
                                min={0}
                                value={form.jmlSakit}
                                onChange={(e) =>
                                    setForm({
                                        ...form,
                                        jmlSakit: Math.max(0, Number(e.target.value) || 0),
                                    })
                                }
                                className="input-field text-center font-mono font-bold tabular-nums text-amber-800"
                            />
                        </div>
                        <div>
                            <label
                                htmlFor="jurnal-izin"
                                className="block text-[11px] font-semibold text-sky-800 mb-1"
                            >
                                Izin (I)
                            </label>
                            <input
                                id="jurnal-izin"
                                type="number"
                                min={0}
                                value={form.jmlIzin}
                                onChange={(e) =>
                                    setForm({
                                        ...form,
                                        jmlIzin: Math.max(0, Number(e.target.value) || 0),
                                    })
                                }
                                className="input-field text-center font-mono font-bold tabular-nums text-sky-800"
                            />
                        </div>
                        <div>
                            <label
                                htmlFor="jurnal-alpha"
                                className="block text-[11px] font-semibold text-rose-800 mb-1"
                            >
                                Alpha (A)
                            </label>
                            <input
                                id="jurnal-alpha"
                                type="number"
                                min={0}
                                value={form.jmlAlpha}
                                onChange={(e) =>
                                    setForm({
                                        ...form,
                                        jmlAlpha: Math.max(0, Number(e.target.value) || 0),
                                    })
                                }
                                className="input-field text-center font-mono font-bold tabular-nums text-rose-800"
                            />
                        </div>
                    </div>

                    <div>
                        <label
                            htmlFor="jurnal-absen"
                            className="block text-[11px] font-semibold text-[var(--ink-secondary)] mb-1"
                        >
                            Rincian Nama Siswa Tidak Hadir (Otomatis dari Presensi)
                        </label>
                        <input
                            id="jurnal-absen"
                            type="text"
                            value={form.siswaAbsen}
                            onChange={(e) => setForm({ ...form, siswaAbsen: e.target.value })}
                            placeholder="Contoh: Sakit: Budi, Siti | Alpa: Rian"
                            className="input-field text-xs"
                        />
                    </div>

                    <div className="pt-2 border-t border-[var(--border-subtle)] grid grid-cols-2 gap-3 text-xs">
                        <div className="bg-teal-50 p-2 rounded-[8px] border border-teal-200/80 text-center">
                            <span className="text-teal-700 block text-[11px] font-medium">
                                Jml Hadir
                            </span>
                            <span className="text-base font-mono font-bold tabular-nums text-teal-900">
                                {hadir} Siswa
                            </span>
                        </div>
                        <div className="bg-rose-50 p-2 rounded-[8px] border border-rose-200/80 text-center">
                            <span className="text-rose-700 block text-[11px] font-medium">
                                Jml Tdk Hadir
                            </span>
                            <span className="text-base font-mono font-bold tabular-nums text-rose-900">
                                {tdkHadir} Siswa
                            </span>
                        </div>
                    </div>
                </div>

                <div>
                    <div className="flex justify-between items-center mb-1">
                        <label
                            htmlFor="jurnal-catatan"
                            className="text-xs font-semibold text-[var(--ink-secondary)]"
                        >
                            Refleksi KBM / Catatan Tindak Lanjut
                        </label>
                        <span className="text-[10px] text-[var(--ink-muted)]">Template cepat:</span>
                    </div>
                    <input
                        id="jurnal-catatan"
                        type="text"
                        value={form.catatan}
                        onChange={(e) => setForm({ ...form, catatan: e.target.value })}
                        placeholder="Catatan hasil KBM / ketercapaian materi..."
                        className="input-field mb-2"
                    />
                    <div className="flex flex-wrap gap-1.5">
                        {quickReflections.map((tmpl, idx) => (
                            <button
                                key={idx}
                                type="button"
                                onClick={() => setForm((f) => ({ ...f, catatan: tmpl }))}
                                className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-[var(--ink-secondary)] rounded-md text-[11px] transition-colors cursor-pointer"
                            >
                                {tmpl}
                            </button>
                        ))}
                    </div>
                </div>

                <div>
                    <label
                        htmlFor="jurnal-paraf"
                        className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1"
                    >
                        Paraf Guru
                    </label>
                    <input
                        id="jurnal-paraf"
                        type="text"
                        value={form.paraf}
                        onChange={(e) => setForm({ ...form, paraf: e.target.value })}
                        placeholder="✓ / Inisial"
                        className="input-field text-center font-bold"
                    />
                </div>

                <div className="flex justify-end gap-2.5 pt-3 border-t border-[var(--border-subtle)]">
                    <Button variant="outline" onClick={onClose}>
                        Batal
                    </Button>
                    <Button type="submit" variant="primary" loading={loading}>
                        {loading
                            ? "Menyimpan..."
                            : jurnal
                                ? "Simpan Perubahan"
                                : "Simpan Agenda"}
                    </Button>
                </div>
            </form>
        </Modal>
    )
}
