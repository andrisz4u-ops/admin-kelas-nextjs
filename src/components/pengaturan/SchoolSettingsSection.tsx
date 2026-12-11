"use client"

import React from "react"
import toast from "react-hot-toast"
import { SchoolSettings } from "./types"
import { getAcademicYearOptions } from "@/lib/academicYear"
import { Chevron, Field } from "./SharedUI"
import { useSchoolSettings } from "@/components/SchoolSettingsProvider"

interface SchoolSettingsSectionProps {
    school: SchoolSettings
    setSchool: React.Dispatch<React.SetStateAction<SchoolSettings>>
    expanded: boolean
    onToggle: () => void
    isAdmin: boolean
    saving: boolean
    setSaving: (saving: boolean) => void
}

export function SchoolSettingsSection({
    school,
    setSchool,
    expanded,
    onToggle,
    isAdmin,
    saving,
    setSaving,
}: SchoolSettingsSectionProps) {
    const { refreshSettings } = useSchoolSettings()
    const academicYearOptions = React.useMemo(() => {
        return getAcademicYearOptions(school.tahunAjaran)
    }, [school.tahunAjaran])

    const handleSaveSchool = async () => {
        if (!isAdmin) return

        const formatRegex = /^\d{4}\/\d{4}$/
        if (!formatRegex.test(school.tahunAjaran.trim())) {
            toast.error("Format Tahun Ajaran harus TTTT/TTTT (contoh: 2026/2027)")
            return
        }

        const parsedKkm = Number(school.kkm ?? 70)
        if (!Number.isInteger(parsedKkm) || parsedKkm < 1 || parsedKkm > 100) {
            toast.error("KKM harus bilangan bulat antara 1 sampai 100")
            return
        }

        setSaving(true)
        try {
            const res = await fetch("/api/settings/school", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ ...school, kkm: parsedKkm }),
            })
            if (res.ok) {
                toast.success("Informasi sekolah berhasil disimpan!")
                await refreshSettings()
            } else {
                const err = await res.json().catch(() => ({}))
                toast.error(err.error || "Gagal menyimpan")
            }
        } catch {
            toast.error("Terjadi kesalahan")
        } finally {
            setSaving(false)
        }
    }

    return (
        <div className="turbo-card overflow-hidden">
            <div
                className="flex justify-between items-center p-5 cursor-pointer hover:bg-[var(--accents-1)] transition-colors"
                onClick={onToggle}
            >
                <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center text-xl border border-blue-100">
                        🏫
                    </div>
                    <div>
                        <h2 className="text-lg font-bold text-[var(--foreground)]">Informasi Sekolah</h2>
                        <p className="text-sm text-[var(--accents-5)]">Data identitas sekolah</p>
                    </div>
                </div>
                <Chevron open={expanded} />
            </div>

            {expanded && (
                <div className="p-6 pt-0 border-t border-[var(--border)]">
                    <div className="pt-6 space-y-6">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <Field
                                label="Nama Sekolah"
                                value={school.namaSekolah}
                                onChange={(v) => setSchool({ ...school, namaSekolah: v })}
                            />
                            <Field
                                label="NPSN (Nomor Pokok Sekolah Nasional)"
                                value={school.npsn || ""}
                                onChange={(v) => setSchool({ ...school, npsn: v })}
                                placeholder="Contoh: 20217500"
                            />
                            <div>
                                <label className="block text-sm font-medium text-[var(--foreground)] mb-2">
                                    Tahun Ajaran
                                </label>
                                <div className="relative">
                                    <select
                                        value={school.tahunAjaran || "2026/2027"}
                                        onChange={(e) => setSchool({ ...school, tahunAjaran: e.target.value })}
                                        className="w-full px-4 py-2.5 bg-white border border-[var(--border)] rounded-lg text-sm outline-none focus:ring-1 focus:ring-black cursor-pointer appearance-none font-medium text-[var(--foreground)]"
                                    >
                                        {academicYearOptions.map((yr) => (
                                            <option key={yr} value={yr}>
                                                {yr}
                                            </option>
                                        ))}
                                    </select>
                                    <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-[var(--accents-5)]">
                                        <svg width="10" height="6" viewBox="0 0 10 6" fill="none">
                                            <path d="M1 1L5 5L9 1" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                                        </svg>
                                    </div>
                                </div>
                                <p className="text-[11px] text-[var(--accents-5)] mt-1">
                                    Tahun ajaran aktif yang menjadi acuan utama seluruh data sekolah
                                </p>
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-[var(--foreground)] mb-2">
                                    Semester Aktif Berjalan
                                </label>
                                <div className="relative">
                                    <select
                                        value={school.semesterAktif || 1}
                                        onChange={(e) => setSchool({ ...school, semesterAktif: Number(e.target.value) })}
                                        className="w-full px-4 py-2.5 bg-white border border-[var(--border)] rounded-lg text-sm outline-none focus:ring-1 focus:ring-black cursor-pointer appearance-none"
                                    >
                                        <option value={1}>Semester 1 (Ganjil)</option>
                                        <option value={2}>Semester 2 (Genap)</option>
                                    </select>
                                    <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-[var(--accents-5)]">
                                        <svg width="10" height="6" viewBox="0 0 10 6" fill="none">
                                            <path d="M1 1L5 5L9 1" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                                        </svg>
                                    </div>
                                </div>
                                <p className="text-[11px] text-[var(--accents-5)] mt-1">
                                    Menentukan semester default saat membuka menu nilai dan rekapitulasi
                                </p>
                            </div>
                            <Field
                                label="Nama Kepala Sekolah"
                                value={school.kepalaSekolah}
                                onChange={(v) => setSchool({ ...school, kepalaSekolah: v })}
                            />
                            <Field
                                label="NIP Kepala Sekolah"
                                value={school.nipKepsek}
                                onChange={(v) => setSchool({ ...school, nipKepsek: v })}
                            />
                            <Field
                                label="Kecamatan (Titimangsa Cetak & Export)"
                                value={school.kecamatan || ""}
                                onChange={(v) => setSchool({ ...school, kecamatan: v })}
                                placeholder="Contoh: Wanayasa"
                            />
                            <Field
                                label="Kabupaten / Kota"
                                value={school.kabupaten || ""}
                                onChange={(v) => setSchool({ ...school, kabupaten: v })}
                                placeholder="Contoh: Purwakarta"
                            />
                            <div>
                                <label htmlFor="school-kkm-input" className="block text-sm font-medium text-[var(--foreground)] mb-2">
                                    KKM (Kriteria Ketuntasan Minimal)
                                </label>
                                <input
                                    id="school-kkm-input"
                                    type="number"
                                    min={1}
                                    max={100}
                                    value={school.kkm ?? 70}
                                    onChange={(e) => setSchool({ ...school, kkm: Number(e.target.value) })}
                                    className="w-full px-4 py-2.5 bg-white border border-[var(--border)] rounded-lg text-sm outline-none focus:ring-1 focus:ring-black"
                                />
                                <p className="text-[11px] text-[var(--accents-5)] mt-1">
                                    Dipakai sebagai ambang ketuntasan pada Input Nilai dan Rekap Nilai
                                </p>
                            </div>
                            <div className="md:col-span-2">
                                <Field
                                    label="Alamat Lengkap Sekolah (Kop Surat & Export)"
                                    value={school.alamatSekolah || ""}
                                    onChange={(v) => setSchool({ ...school, alamatSekolah: v })}
                                    placeholder="Kp. ..., Desa ..., Kec. ..., Kab. ..."
                                />
                            </div>
                            <div className="md:col-span-2 p-4 rounded-xl bg-[var(--accents-1)] border border-[var(--border)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                                <div className="flex items-center gap-3">
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img
                                        src={school.logoSekolahUrl || "/logo-sekolah.png"}
                                        alt="Logo Sekolah"
                                        className="w-12 h-12 rounded-lg bg-white border border-[var(--border)] object-contain p-1"
                                    />
                                    <div>
                                        <p className="text-sm font-semibold text-[var(--foreground)]">Logo Sekolah</p>
                                        <p className="text-xs text-[var(--accents-5)]">Format PNG/JPG/WebP (maks 500 KB), tampil di Login & Sidebar</p>
                                    </div>
                                </div>
                                <div className="flex items-center gap-2">
                                    <label className="px-3 py-1.5 bg-white border border-[var(--border)] rounded-lg text-xs font-medium text-[var(--foreground)] hover:bg-gray-50 cursor-pointer">
                                        Ganti Logo
                                        <input
                                            type="file"
                                            accept="image/png,image/jpeg,image/webp"
                                            className="hidden"
                                            onChange={(e) => {
                                                const file = e.target.files?.[0]
                                                e.target.value = ""
                                                if (!file) return
                                                if (file.size > 500 * 1024) {
                                                    toast.error("Ukuran logo maksimal 500 KB")
                                                    return
                                                }
                                                const reader = new FileReader()
                                                reader.onload = () => {
                                                    if (typeof reader.result === "string") {
                                                        setSchool((prev) => ({ ...prev, logoSekolahUrl: reader.result as string }))
                                                    }
                                                }
                                                reader.readAsDataURL(file)
                                            }}
                                        />
                                    </label>
                                    {school.logoSekolahUrl && school.logoSekolahUrl !== "/logo-sekolah.png" && (
                                        <button
                                            type="button"
                                            onClick={() => setSchool((prev) => ({ ...prev, logoSekolahUrl: "/logo-sekolah.png" }))}
                                            className="px-3 py-1.5 text-xs font-medium text-red-600 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100"
                                        >
                                            Reset Default
                                        </button>
                                    )}
                                </div>
                            </div>
                        </div>

                        <div className="flex justify-end">
                            <button
                                onClick={handleSaveSchool}
                                disabled={saving}
                                className="h-10 px-6 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-50 shadow-md"
                            >
                                {saving ? "Menyimpan..." : "💾 Simpan Informasi Sekolah"}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    )
}
