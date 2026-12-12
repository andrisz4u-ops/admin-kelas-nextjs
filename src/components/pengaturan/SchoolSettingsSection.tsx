"use client"

import React, { useState, useRef } from "react"
import toast from "react-hot-toast"
import { SchoolSettings } from "./types"
import { getAcademicYearOptions } from "@/lib/academicYear"
import { useUnsavedChanges } from "@/lib/useUnsavedChanges"
import { Field } from "./SharedUI"
import { useSchoolSettings } from "@/components/SchoolSettingsProvider"
import { SectionCard, Button, StatusBadge } from "@/components/ui"

interface SchoolSettingsSectionProps {
    school: SchoolSettings
    setSchool: React.Dispatch<React.SetStateAction<SchoolSettings>>
    isAdmin: boolean
    savedSchool?: SchoolSettings | null
    onSavedSchool?: (saved: SchoolSettings) => void
}

const ALLOWED_LOGO_TYPES = ["image/png", "image/jpeg", "image/webp"]

export function SchoolSettingsSection({
    school,
    setSchool,
    isAdmin,
    savedSchool,
    onSavedSchool,
}: SchoolSettingsSectionProps) {
    const { refreshSettings } = useSchoolSettings()
    const [saving, setSaving] = useState(false)
    const savedSnapshotRef = useRef<string>(JSON.stringify(savedSchool ?? school))
    const logoSekolahInputRef = useRef<HTMLInputElement>(null)
    const logoPemdaInputRef = useRef<HTMLInputElement>(null)
    const baselineSnapshot = savedSchool ? JSON.stringify(savedSchool) : savedSnapshotRef.current
    const isDirty = JSON.stringify(school) !== baselineSnapshot

    useUnsavedChanges(isDirty && isAdmin)

    const academicYearOptions = React.useMemo(() => {
        return getAcademicYearOptions(school.tahunAjaran)
    }, [school.tahunAjaran])

    const bobotFormatifVal = Number(school.bobotFormatif ?? 60)
    const bobotStsVal = Number(school.bobotSts ?? 20)
    const bobotSasVal = Number(school.bobotSas ?? 20)
    const totalBobot =
        (Number.isFinite(bobotFormatifVal) ? bobotFormatifVal : 0) +
        (Number.isFinite(bobotStsVal) ? bobotStsVal : 0) +
        (Number.isFinite(bobotSasVal) ? bobotSasVal : 0)
    const isBobotValid =
        Number.isInteger(bobotFormatifVal) &&
        bobotFormatifVal >= 0 &&
        bobotFormatifVal <= 100 &&
        Number.isInteger(bobotStsVal) &&
        bobotStsVal >= 0 &&
        bobotStsVal <= 100 &&
        Number.isInteger(bobotSasVal) &&
        bobotSasVal >= 0 &&
        bobotSasVal <= 100 &&
        totalBobot === 100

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

        if (!isBobotValid) {
            toast.error(`Total bobot penilaian (Formatif + STS + SAS) harus tepat 100% (saat ini ${totalBobot}%)`)
            return
        }

        setSaving(true)
        try {
            const payload = {
                ...school,
                kkm: parsedKkm,
                bobotFormatif: bobotFormatifVal,
                bobotSts: bobotStsVal,
                bobotSas: bobotSasVal,
            }
            const res = await fetch("/api/settings/school", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload),
            })
            if (res.ok) {
                setSchool(payload)
                savedSnapshotRef.current = JSON.stringify(payload)
                onSavedSchool?.(payload)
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

    const handleLogoUpload = (field: "logoSekolahUrl" | "logoPemdaUrl", label: string) => (e: React.ChangeEvent<HTMLInputElement>) => {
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
                setSchool((prev) => ({ ...prev, [field]: reader.result as string }))
                toast.success(`Pratinjau ${label} diperbarui — klik Simpan untuk menerapkan`)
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
                {/* Logo Sekolah & Logo Pemda Upload & Preview */}
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                    {/* Logo Sekolah */}
                    <div className="p-5 rounded-xl bg-slate-50/80 border border-[var(--border-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div className="flex items-center gap-4 min-w-0">
                            <div className="w-16 h-16 rounded-xl bg-white border border-[var(--border-subtle)] shadow-2xs flex items-center justify-center p-1.5 shrink-0">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                    src={school.logoSekolahUrl || "/logo-sekolah.png"}
                                    alt="Logo Sekolah"
                                    className="w-full h-full object-contain"
                                />
                            </div>
                            <div className="min-w-0">
                                <p className="font-display text-sm font-bold text-[var(--ink-primary)]">Logo Sekolah</p>
                                <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                                    PNG, JPG, atau WebP (maks. 500 KB). Tampil di Login, Sidebar &amp; Kop Surat.
                                </p>
                            </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <input
                                ref={logoSekolahInputRef}
                                id="school-logo-upload"
                                type="file"
                                accept="image/png,image/jpeg,image/webp"
                                className="sr-only"
                                tabIndex={-1}
                                aria-hidden="true"
                                onChange={handleLogoUpload("logoSekolahUrl", "Logo Sekolah")}
                            />
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => logoSekolahInputRef.current?.click()}
                            >
                                Ganti Logo
                            </Button>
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

                    {/* Logo Pemerintah Daerah */}
                    <div className="p-5 rounded-xl bg-slate-50/80 border border-[var(--border-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div className="flex items-center gap-4 min-w-0">
                            <div className="w-16 h-16 rounded-xl bg-white border border-[var(--border-subtle)] shadow-2xs flex items-center justify-center p-1.5 shrink-0">
                                {school.logoPemdaUrl ? (
                                    /* eslint-disable-next-line @next/next/no-img-element */
                                    <img
                                        src={school.logoPemdaUrl}
                                        alt="Logo Pemerintah Daerah"
                                        className="w-full h-full object-contain"
                                    />
                                ) : (
                                    <svg
                                        className="w-7 h-7 text-slate-300"
                                        fill="none"
                                        viewBox="0 0 24 24"
                                        stroke="currentColor"
                                        strokeWidth={1.6}
                                        aria-hidden="true"
                                    >
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 21v-8.25M15.75 21v-8.25M8.25 21v-8.25M3 9l9-6 9 6m-1.5 12V10.332A48.36 48.36 0 0012 9.75c-2.551 0-5.056.2-7.5.582V21M3 21h18" />
                                    </svg>
                                )}
                            </div>
                            <div className="min-w-0">
                                <p className="font-display text-sm font-bold text-[var(--ink-primary)]">Logo Pemerintah Daerah</p>
                                <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                                    PNG, JPG, atau WebP (maks. 500 KB). Tampil di Kop Surat Excel Absensi Guru &amp; resmi.
                                </p>
                            </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <input
                                ref={logoPemdaInputRef}
                                id="school-logo-pemda-upload"
                                type="file"
                                accept="image/png,image/jpeg,image/webp"
                                className="sr-only"
                                tabIndex={-1}
                                aria-hidden="true"
                                onChange={handleLogoUpload("logoPemdaUrl", "Logo Pemda")}
                            />
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => logoPemdaInputRef.current?.click()}
                            >
                                {school.logoPemdaUrl ? "Ganti Logo" : "Unggah Logo"}
                            </Button>
                            {school.logoPemdaUrl && (
                                <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => setSchool((prev) => ({ ...prev, logoPemdaUrl: "" }))}
                                    className="text-rose-700 border-rose-200 hover:bg-rose-50 hover:border-rose-300"
                                >
                                    Hapus Logo
                                </Button>
                            )}
                        </div>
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

                {/* Bobot Penilaian Kurikulum Merdeka */}
                <div
                    className={`p-5 rounded-xl border space-y-4 transition-colors ${
                        isBobotValid
                            ? "bg-slate-50/80 border-[var(--border-subtle)]"
                            : "bg-rose-50/70 border-rose-200"
                    }`}
                >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                            <h3 className="font-display text-sm font-bold text-[var(--ink-primary)]">
                                Bobot Penilaian Kurikulum Merdeka
                            </h3>
                            <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                                Menentukan proporsi nilai akhir rapor per mata pelajaran pada Rekap Nilai, Analitik, dan Leger Excel.
                            </p>
                        </div>
                        <div className="flex items-center gap-2">
                            <StatusBadge tone={isBobotValid ? "success" : "danger"} dot>
                                Total: {totalBobot}% {isBobotValid ? "• Valid" : "• Harus 100%"}
                            </StatusBadge>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <div>
                            <label htmlFor="school-bobot-formatif" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                Formatif / UH (SLM 1–3) (%)
                            </label>
                            <input
                                id="school-bobot-formatif"
                                type="number"
                                min={0}
                                max={100}
                                value={school.bobotFormatif ?? 60}
                                onChange={(e) =>
                                    setSchool((prev) => ({
                                        ...prev,
                                        bobotFormatif: e.target.value === "" ? 0 : Math.max(0, Math.min(100, parseInt(e.target.value, 10) || 0)),
                                    }))
                                }
                                className="input-field font-mono tabular-nums"
                            />
                        </div>
                        <div>
                            <label htmlFor="school-bobot-sts" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                STS / UTS (%)
                            </label>
                            <input
                                id="school-bobot-sts"
                                type="number"
                                min={0}
                                max={100}
                                value={school.bobotSts ?? 20}
                                onChange={(e) =>
                                    setSchool((prev) => ({
                                        ...prev,
                                        bobotSts: e.target.value === "" ? 0 : Math.max(0, Math.min(100, parseInt(e.target.value, 10) || 0)),
                                    }))
                                }
                                className="input-field font-mono tabular-nums"
                            />
                        </div>
                        <div>
                            <label htmlFor="school-bobot-sas" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                SAS / UAS (%)
                            </label>
                            <input
                                id="school-bobot-sas"
                                type="number"
                                min={0}
                                max={100}
                                value={school.bobotSas ?? 20}
                                onChange={(e) =>
                                    setSchool((prev) => ({
                                        ...prev,
                                        bobotSas: e.target.value === "" ? 0 : Math.max(0, Math.min(100, parseInt(e.target.value, 10) || 0)),
                                    }))
                                }
                                className="input-field font-mono tabular-nums"
                            />
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--ink-muted)]">
                            <span className="font-semibold">Preset cepat:</span>
                            <button
                                type="button"
                                onClick={() => setSchool((prev) => ({ ...prev, bobotFormatif: 60, bobotSts: 20, bobotSas: 20 }))}
                                className="px-2 py-0.5 rounded-md bg-white border border-[var(--border-subtle)] hover:border-[var(--brand-primary)] font-mono cursor-pointer transition-colors"
                            >
                                60 / 20 / 20
                            </button>
                            <button
                                type="button"
                                onClick={() => setSchool((prev) => ({ ...prev, bobotFormatif: 50, bobotSts: 25, bobotSas: 25 }))}
                                className="px-2 py-0.5 rounded-md bg-white border border-[var(--border-subtle)] hover:border-[var(--brand-primary)] font-mono cursor-pointer transition-colors"
                            >
                                50 / 25 / 25
                            </button>
                            <button
                                type="button"
                                onClick={() => setSchool((prev) => ({ ...prev, bobotFormatif: 40, bobotSts: 30, bobotSas: 30 }))}
                                className="px-2 py-0.5 rounded-md bg-white border border-[var(--border-subtle)] hover:border-[var(--brand-primary)] font-mono cursor-pointer transition-colors"
                            >
                                40 / 30 / 30
                            </button>
                        </div>
                        {!isBobotValid && (
                            <p className="text-xs font-semibold text-rose-700">
                                {totalBobot > 100
                                    ? `Kelebihan ${totalBobot - 100}% — kurangi salah satu bobot agar tepat 100%.`
                                    : `Kurang ${100 - totalBobot}% — tambahkan bobot agar tepat 100%.`}
                            </p>
                        )}
                    </div>
                </div>

                <div className="flex justify-end pt-2 border-t border-[var(--border-subtle)]">
                    <Button type="submit" variant="primary" loading={saving} disabled={!isBobotValid}>
                        Simpan Informasi Sekolah
                    </Button>
                </div>
            </form>
        </SectionCard>
    )
}
