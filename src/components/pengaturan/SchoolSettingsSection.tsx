"use client"

import React, { useState } from "react"
import toast from "react-hot-toast"
import { SchoolSettings } from "./types"
import { getAcademicYearOptions } from "@/lib/academicYear"
import { Field } from "./SharedUI"
import { useSchoolSettings } from "@/components/SchoolSettingsProvider"
import { SectionCard, Button } from "@/components/ui"

interface SchoolSettingsSectionProps {
    school: SchoolSettings
    setSchool: React.Dispatch<React.SetStateAction<SchoolSettings>>
    isAdmin: boolean
}

const ALLOWED_LOGO_TYPES = ["image/png", "image/jpeg", "image/webp"]

export function SchoolSettingsSection({
    school,
    setSchool,
    isAdmin,
}: SchoolSettingsSectionProps) {
    const { refreshSettings } = useSchoolSettings()
    const [saving, setSaving] = useState(false)

    const academicYearOptions = React.useMemo(() => {
        return getAcademicYearOptions(school.tahunAjaran)
    }, [school.tahunAjaran])

    const handleSaveSchool = async (e: React.FormEvent) => {
        e.preventDefault()
        if (!isAdmin || saving) return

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
                toast.error(err.error || "Gagal menyimpan informasi sekolah")
            }
        } catch {
            toast.error("Terjadi kesalahan saat menyimpan")
        } finally {
            setSaving(false)
        }
    }

    const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0]
        e.target.value = ""
        if (!file) return
        if (!ALLOWED_LOGO_TYPES.includes(file.type)) {
            toast.error("Format logo harus PNG, JPG, atau WebP")
            return
        }
        if (file.size > 500 * 1024) {
            toast.error("Ukuran logo maksimal 500 KB")
            return
        }
        const reader = new FileReader()
        reader.onload = () => {
            if (typeof reader.result === "string") {
                setSchool((prev) => ({ ...prev, logoSekolahUrl: reader.result as string }))
                toast.success("Pratinjau logo diperbarui — klik Simpan untuk menerapkan")
            }
        }
        reader.readAsDataURL(file)
    }

    return (
        <SectionCard
            title="Identitas & Konfigurasi Sekolah"
            description="Data resmi sekolah yang digunakan pada kop surat, leger rapor, ekspor Excel, login, dan sidebar."
            icon={
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 21v-8.25M15.75 21v-8.25M8.25 21v-8.25M3 9l9-6 9 6m-1.5 12V10.332A48.36 48.36 0 0012 9.75c-2.551 0-5.056.2-7.5.582V21M3 21h18M12 6.75h.008v.008H12V6.75z" />
                </svg>
            }
        >
            <form onSubmit={handleSaveSchool} className="space-y-6">
                {/* Logo Sekolah Upload & Preview */}
                <div className="p-5 rounded-xl bg-slate-50/80 border border-[var(--border-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-center gap-4">
                        <div className="w-16 h-16 rounded-xl bg-white border border-[var(--border-subtle)] shadow-2xs flex items-center justify-center p-1.5 shrink-0">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                                src={school.logoSekolahUrl || "/logo-sekolah.png"}
                                alt="Logo Sekolah"
                                className="w-full h-full object-contain"
                            />
                        </div>
                        <div>
                            <p className="font-display text-sm font-bold text-[var(--ink-primary)]">Logo Sekolah</p>
                            <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                                Format PNG, JPG, atau WebP (maks. 500 KB). Tampil di halaman Login &amp; Sidebar.
                            </p>
                        </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <label className="inline-flex items-center justify-center font-semibold rounded-[10px] transition-all duration-150 border border-[var(--border-strong)] bg-white text-[var(--ink-secondary)] hover:bg-slate-50 hover:text-[var(--ink-primary)] shadow-2xs text-xs px-3 py-1.5 min-h-[32px] cursor-pointer">
                            Ganti Logo
                            <input
                                type="file"
                                accept="image/png,image/jpeg,image/webp"
                                className="hidden"
                                onChange={handleLogoUpload}
                            />
                        </label>
                        {school.logoSekolahUrl && school.logoSekolahUrl !== "/logo-sekolah.png" && (
                            <Button
                                variant="outline"
                                size="sm"
                                onClick={() => setSchool((prev) => ({ ...prev, logoSekolahUrl: "/logo-sekolah.png" }))}
                                className="text-rose-700 border-rose-200 hover:bg-rose-50 hover:border-rose-300"
                            >
                                Reset Default
                            </Button>
                        )}
                    </div>
                </div>

                {/* Form Grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <Field
                        label="Nama Sekolah"
                        value={school.namaSekolah}
                        onChange={(v) => setSchool((prev) => ({ ...prev, namaSekolah: v }))}
                    />
                    <Field
                        label="NPSN (Nomor Pokok Sekolah Nasional)"
                        value={school.npsn || ""}
                        mono
                        onChange={(v) => setSchool((prev) => ({ ...prev, npsn: v }))}
                        placeholder="Contoh: 20217500"
                    />

                    <div>
                        <label htmlFor="school-tahun-ajaran" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                            Tahun Ajaran Aktif
                        </label>
                        <select
                            id="school-tahun-ajaran"
                            value={school.tahunAjaran || "2026/2027"}
                            onChange={(e) => setSchool((prev) => ({ ...prev, tahunAjaran: e.target.value }))}
                            className="input-field font-mono font-semibold cursor-pointer"
                        >
                            {academicYearOptions.map((yr) => (
                                <option key={yr} value={yr}>
                                    {yr}
                                </option>
                            ))}
                        </select>
                        <p className="text-[11px] text-[var(--ink-muted)] mt-1">
                            Acuan utama seluruh rekap akademik, kalender, dan arsip sekolah
                        </p>
                    </div>

                    <div>
                        <label htmlFor="school-semester-aktif" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                            Semester Aktif Berjalan
                        </label>
                        <select
                            id="school-semester-aktif"
                            value={school.semesterAktif || 1}
                            onChange={(e) => setSchool((prev) => ({ ...prev, semesterAktif: Number(e.target.value) }))}
                            className="input-field font-semibold cursor-pointer"
                        >
                            <option value={1}>Semester 1 (Ganjil)</option>
                            <option value={2}>Semester 2 (Genap)</option>
                        </select>
                        <p className="text-[11px] text-[var(--ink-muted)] mt-1">
                            Menentukan semester default saat membuka menu Nilai dan Rekapitulasi
                        </p>
                    </div>

                    <Field
                        label="Nama Kepala Sekolah"
                        value={school.kepalaSekolah}
                        onChange={(v) => setSchool((prev) => ({ ...prev, kepalaSekolah: v }))}
                    />
                    <Field
                        label="NIP Kepala Sekolah"
                        value={school.nipKepsek}
                        mono
                        onChange={(v) => setSchool((prev) => ({ ...prev, nipKepsek: v }))}
                    />
                    <Field
                        label="Kecamatan (Titimangsa Cetak & Export)"
                        value={school.kecamatan || ""}
                        onChange={(v) => setSchool((prev) => ({ ...prev, kecamatan: v }))}
                        placeholder="Contoh: Wanayasa"
                    />
                    <Field
                        label="Kabupaten / Kota"
                        value={school.kabupaten || ""}
                        onChange={(v) => setSchool((prev) => ({ ...prev, kabupaten: v }))}
                        placeholder="Contoh: Purwakarta"
                    />

                    <div>
                        <label htmlFor="school-kkm-input" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                            KKM (Kriteria Ketuntasan Minimal)
                        </label>
                        <input
                            id="school-kkm-input"
                            type="number"
                            min={1}
                            max={100}
                            value={school.kkm ?? 70}
                            onChange={(e) => setSchool((prev) => ({ ...prev, kkm: Number(e.target.value) }))}
                            className="input-field font-mono tabular-nums"
                        />
                        <p className="text-[11px] text-[var(--ink-muted)] mt-1">
                            Dipakai sebagai ambang ketuntasan pada Input Nilai, Rekap Nilai, dan Analitik
                        </p>
                    </div>

                    <div className="md:col-span-2">
                        <Field
                            label="Alamat Lengkap Sekolah (Kop Surat & Export)"
                            value={school.alamatSekolah || ""}
                            onChange={(v) => setSchool((prev) => ({ ...prev, alamatSekolah: v }))}
                            placeholder="Kp. ..., Desa ..., Kec. ..., Kab. ..."
                        />
                    </div>
                </div>

                <div className="flex justify-end pt-2 border-t border-[var(--border-subtle)]">
                    <Button type="submit" variant="primary" loading={saving}>
                        Simpan Informasi Sekolah
                    </Button>
                </div>
            </form>
        </SectionCard>
    )
}
