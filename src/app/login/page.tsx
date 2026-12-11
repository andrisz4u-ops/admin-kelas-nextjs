"use client"

import { useState, useEffect } from "react"
import { signIn } from "next-auth/react"
import toast from "react-hot-toast"
import { Button } from "@/components/ui"

export const dynamic = "force-dynamic"

interface SchoolPublicInfo {
    namaSekolah: string
    logoSekolahUrl: string
    tahunAjaran: string
    alamatSekolah: string
    kecamatan: string
    kabupaten: string
}

export default function LoginPage() {
    const [loading, setLoading] = useState(false)
    const [username, setUsername] = useState("")
    const [password, setPassword] = useState("")
    const [showPassword, setShowPassword] = useState(false)
    const [errorMessage, setErrorMessage] = useState<string | null>(null)
    const [school, setSchool] = useState<SchoolPublicInfo>({
        namaSekolah: "SDN 2 Nangerang",
        logoSekolahUrl: "/logo-sekolah.png",
        tahunAjaran: "",
        alamatSekolah: "",
        kecamatan: "Wanayasa",
        kabupaten: "Purwakarta",
    })

    useEffect(() => {
        fetch("/api/settings/school")
            .then((res) => (res.ok ? res.json() : null))
            .then((data) => {
                if (!data) return
                setSchool((prev) => ({
                    namaSekolah: data.namaSekolah || prev.namaSekolah,
                    logoSekolahUrl: data.logoSekolahUrl || prev.logoSekolahUrl,
                    tahunAjaran: data.tahunAjaran || prev.tahunAjaran,
                    alamatSekolah: data.alamatSekolah || prev.alamatSekolah,
                    kecamatan: data.kecamatan || prev.kecamatan,
                    kabupaten: data.kabupaten || prev.kabupaten,
                }))
            })
            .catch(() => {})
    }, [])

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault()
        setErrorMessage(null)
        setLoading(true)

        try {
            const res = await signIn("credentials", {
                username: username.trim(),
                password,
                redirect: false,
            })

            if (res?.error) {
                const msg =
                    res.error === "CredentialsSignin"
                        ? "Username atau password tidak sesuai. Periksa kembali lalu coba lagi."
                        : res.error
                setErrorMessage(msg)
                toast.error(msg)
            } else {
                toast.success("Berhasil masuk")
                let targetUrl = "/dashboard"
                if (typeof window !== "undefined") {
                    const params = new URLSearchParams(window.location.search)
                    const cb = params.get("callbackUrl")
                    // Only allow strict relative single-slash paths (blocks //evil.com and /\evil.com)
                    if (cb && /^\/[^/\\]/.test(cb)) {
                        targetUrl = cb
                    }
                }
                window.location.href = targetUrl
            }
        } catch {
            const msg = "Tidak dapat terhubung ke server. Periksa koneksi lalu coba lagi."
            setErrorMessage(msg)
            toast.error(msg)
        } finally {
            setLoading(false)
        }
    }

    const isRateLimited = Boolean(
        errorMessage &&
            /terlalu banyak|tunggu|rate|limit|menit/i.test(errorMessage)
    )

    const locationLine = [
        school.kecamatan ? `Kec. ${school.kecamatan}` : "",
        school.kabupaten ? `Kab. ${school.kabupaten}` : "",
    ]
        .filter(Boolean)
        .join(", ")

    return (
        <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-[var(--surface-canvas)]">
            {/* Left Institutional Panel (Desktop) */}
            <aside className="hidden lg:flex lg:col-span-5 relative overflow-hidden bg-[var(--brand-primary)] text-white flex-col justify-between p-10 xl:p-12">
                {/* Architectural Ledger Grid & Subtle Glow */}
                <div className="absolute inset-0 bg-ledger-grid opacity-80 pointer-events-none" aria-hidden="true" />
                <div
                    className="absolute -bottom-32 -left-24 w-96 h-96 rounded-full bg-teal-400/15 blur-3xl pointer-events-none"
                    aria-hidden="true"
                />
                <div
                    className="absolute -top-24 -right-24 w-80 h-80 rounded-full bg-sky-300/10 blur-3xl pointer-events-none"
                    aria-hidden="true"
                />

                {/* Top Brand & Academic Year */}
                <div className="relative z-10 flex items-center justify-between gap-3">
                    <div className="inline-flex items-center gap-2.5">
                        <span className="w-2.5 h-2.5 rounded-full bg-teal-400" aria-hidden="true" />
                        <span className="text-xs font-semibold uppercase tracking-[0.14em] text-sky-100/90">
                            Portal Administrasi Sekolah
                        </span>
                    </div>
                    {school.tahunAjaran && (
                        <span className="px-3 py-1 rounded-full text-xs font-semibold font-mono bg-white/12 text-sky-50 border border-white/15 tabular-nums">
                            TA {school.tahunAjaran}
                        </span>
                    )}
                </div>

                {/* Center Institutional Identity */}
                <div className="relative z-10 my-auto py-10 space-y-6">
                    <div className="inline-flex items-center justify-center w-20 h-20 rounded-2xl bg-white p-2.5 shadow-lg ring-4 ring-white/15">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                            src={school.logoSekolahUrl}
                            alt={`Logo ${school.namaSekolah}`}
                            onError={(e) => {
                                e.currentTarget.src = "/logo-sekolah.png"
                            }}
                            className="w-full h-full object-contain"
                        />
                    </div>

                    <div className="space-y-2.5">
                        <h1 className="font-display text-3xl xl:text-4xl font-extrabold tracking-tight leading-tight text-white">
                            {school.namaSekolah}
                        </h1>
                        <p className="text-sm xl:text-base text-sky-100/85 leading-relaxed max-w-md">
                            Buku induk digital untuk pengelolaan presensi harian, daftar nilai, jurnal pembelajaran, dan supervisi kelas terpadu.
                        </p>
                    </div>

                    {/* Institutional Pillars */}
                    <div className="pt-4 border-t border-white/15 space-y-3 max-w-md">
                        <div className="flex items-start gap-3">
                            <span className="w-7 h-7 rounded-lg bg-white/10 border border-white/15 flex items-center justify-center shrink-0 mt-0.5 text-teal-300">
                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
                                </svg>
                            </span>
                            <div>
                                <p className="text-sm font-semibold text-white">Presensi &amp; Rekap Otomatis</p>
                                <p className="text-xs text-sky-100/75">Pencatatan kehadiran harian siswa dan guru secara real-time.</p>
                            </div>
                        </div>
                        <div className="flex items-start gap-3">
                            <span className="w-7 h-7 rounded-lg bg-white/10 border border-white/15 flex items-center justify-center shrink-0 mt-0.5 text-teal-300">
                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                                </svg>
                            </span>
                            <div>
                                <p className="text-sm font-semibold text-white">Penilaian &amp; Leger Resmi</p>
                                <p className="text-xs text-sky-100/75">Analisis ketuntasan KKM dan ekspor laporan siap cetak.</p>
                            </div>
                        </div>
                        <div className="flex items-start gap-3">
                            <span className="w-7 h-7 rounded-lg bg-white/10 border border-white/15 flex items-center justify-center shrink-0 mt-0.5 text-teal-300">
                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.746 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
                                </svg>
                            </span>
                            <div>
                                <p className="text-sm font-semibold text-white">Jurnal &amp; Supervisi Terpadu</p>
                                <p className="text-xs text-sky-100/75">Pemantauan kegiatan kelas langsung oleh Kepala Sekolah &amp; Pengawas.</p>
                            </div>
                        </div>
                    </div>
                </div>

                {/* Bottom Footer Metadata */}
                <div className="relative z-10 flex items-center justify-between text-xs text-sky-100/70 border-t border-white/15 pt-5">
                    <span className="truncate">{locationLine || "Sistem Administrasi Sekolah"}</span>
                    <span className="font-semibold text-sky-100 shrink-0 ml-4">Andris4Edu</span>
                </div>
            </aside>

            {/* Right Login Surface */}
            <main className="lg:col-span-7 flex flex-col justify-center items-center px-4 py-10 sm:px-8">
                <div className="w-full max-w-[430px]">
                    {/* Mobile-only School Identity Header */}
                    <div className="lg:hidden text-center mb-7">
                        <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-white p-2 mb-3.5 shadow-sm border border-[var(--border-subtle)]">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                                src={school.logoSekolahUrl}
                                alt={`Logo ${school.namaSekolah}`}
                                onError={(e) => {
                                    e.currentTarget.src = "/logo-sekolah.png"
                                }}
                                className="w-full h-full object-contain"
                            />
                        </div>
                        <h1 className="font-display text-xl font-bold text-[var(--ink-primary)] tracking-tight">
                            {school.namaSekolah}
                        </h1>
                        <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                            Sistem Administrasi Kelas{school.tahunAjaran ? ` • TA ${school.tahunAjaran}` : ""}
                        </p>
                    </div>

                    {/* Sign-In Card */}
                    <div className="bg-white rounded-2xl border border-[var(--border-subtle)] shadow-[var(--shadow-card)] overflow-hidden">
                        <div className="h-1 bg-[var(--brand-primary)]" aria-hidden="true" />
                        <div className="p-6 sm:p-8">
                            <div className="mb-6">
                                <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-[var(--brand-primary)]">
                                    Akses Pengguna
                                </p>
                                <h2 className="font-display text-2xl font-bold text-[var(--ink-primary)] tracking-tight mt-1">
                                    Masuk ke Portal
                                </h2>
                                <p className="text-sm text-[var(--ink-muted)] mt-1">
                                    Gunakan username dan password akun sekolah Anda.
                                </p>
                            </div>

                            {/* Inline Error / Rate-Limit Alert */}
                            {errorMessage && (
                                <div
                                    role="alert"
                                    className={`mb-5 rounded-xl border px-4 py-3 text-sm flex items-start gap-2.5 ${
                                        isRateLimited
                                            ? "bg-amber-50 border-amber-200 text-amber-900"
                                            : "bg-rose-50 border-rose-200 text-rose-800"
                                    }`}
                                >
                                    <svg
                                        className={`w-4 h-4 mt-0.5 shrink-0 ${
                                            isRateLimited ? "text-amber-600" : "text-rose-600"
                                        }`}
                                        fill="none"
                                        viewBox="0 0 24 24"
                                        stroke="currentColor"
                                        strokeWidth={2}
                                        aria-hidden="true"
                                    >
                                        <path
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                            d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z"
                                        />
                                    </svg>
                                    <div className="min-w-0 leading-snug">
                                        <p className="font-semibold text-xs uppercase tracking-wide mb-0.5">
                                            {isRateLimited ? "Akses Dibatasi Sementara" : "Gagal Masuk"}
                                        </p>
                                        <p className="text-xs leading-relaxed">{errorMessage}</p>
                                    </div>
                                </div>
                            )}

                            <form onSubmit={handleSubmit} className="space-y-4">
                                <div>
                                    <label
                                        htmlFor="login-username"
                                        className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5"
                                    >
                                        Username
                                    </label>
                                    <input
                                        id="login-username"
                                        type="text"
                                        autoComplete="username"
                                        value={username}
                                        onChange={(e) => {
                                            setUsername(e.target.value)
                                            if (errorMessage) setErrorMessage(null)
                                        }}
                                        placeholder="Masukkan username"
                                        required
                                        disabled={loading}
                                        className="input-field py-2.5"
                                    />
                                </div>

                                <div>
                                    <label
                                        htmlFor="login-password"
                                        className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5"
                                    >
                                        Password
                                    </label>
                                    <div className="relative">
                                        <input
                                            id="login-password"
                                            type={showPassword ? "text" : "password"}
                                            autoComplete="current-password"
                                            value={password}
                                            onChange={(e) => {
                                                setPassword(e.target.value)
                                                if (errorMessage) setErrorMessage(null)
                                            }}
                                            placeholder="Masukkan password"
                                            required
                                            disabled={loading}
                                            className="input-field py-2.5 pr-11"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setShowPassword((prev) => !prev)}
                                            aria-label={showPassword ? "Sembunyikan password" : "Tampilkan password"}
                                            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-[var(--ink-primary)] rounded-lg transition-colors cursor-pointer"
                                        >
                                            {showPassword ? (
                                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                                    <path strokeLinecap="round" strokeLinejoin="round" d="M3.98 8.223A10.477 10.477 0 001.934 12C3.226 16.338 7.244 19.5 12 19.5c.993 0 1.953-.138 2.863-.395M6.228 6.228A10.45 10.45 0 0112 4.5c4.756 0 8.773 3.162 10.065 7.498a10.523 10.523 0 01-4.293 5.774M6.228 6.228L3 3m3.228 3.228l3.65 3.65m7.894 7.894L21 21m-3.228-3.228l-3.65-3.65m0 0a3 3 0 10-4.243-4.243m4.242 4.242L9.88 9.88" />
                                                </svg>
                                            ) : (
                                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                                    <path strokeLinecap="round" strokeLinejoin="round" d="M2.036 12.322a1.012 1.012 0 010-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178z" />
                                                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                                                </svg>
                                            )}
                                        </button>
                                    </div>
                                </div>

                                <div className="pt-1">
                                    <Button
                                        type="submit"
                                        variant="primary"
                                        size="lg"
                                        loading={loading}
                                        className="w-full"
                                    >
                                        {loading ? "Memverifikasi..." : "Masuk"}
                                    </Button>
                                </div>
                            </form>
                        </div>

                        <div className="px-6 sm:px-8 py-3.5 bg-slate-50 border-t border-[var(--border-subtle)] flex items-center justify-between text-xs text-[var(--ink-muted)]">
                            <span>Kendala akses? Hubungi Admin Sekolah.</span>
                        </div>
                    </div>

                    {/* Footer Year (Mobile / Compact) */}
                    {school.tahunAjaran && (
                        <p className="text-center text-xs text-[var(--ink-subtle)] mt-5 font-mono tabular-nums">
                            {school.namaSekolah} &bull; Tahun Ajaran {school.tahunAjaran}
                        </p>
                    )}
                </div>
            </main>
        </div>
    )
}
