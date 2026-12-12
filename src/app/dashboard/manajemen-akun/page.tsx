"use client"

import { useState, useEffect, useRef } from "react"
import { useSession } from "next-auth/react"
import { useRouter } from "next/navigation"
import toast from "react-hot-toast"
import { useSchoolSettings } from "@/components/SchoolSettingsProvider"
import {
    PageHeader,
    StatCard,
    SectionCard,
    StatusBadge,
    Button,
    ConfirmDialog,
    EmptyState,
    CardGridSkeleton,
    StatCardSkeleton,
} from "@/components/ui"
import type { StatusTone } from "@/components/ui"

interface SpecialAccount {
    id: string
    _tempId?: string
    name: string
    username: string
    password?: string
    role: string
    mapelDiampu?: string
    nip?: string
    kelas?: number | null
    isActive?: boolean
    fotoProfilUrl?: string
}

interface WaliKelasWithAccount {
    kelas: number
    nama: string
    nip: string
    username: string
    password?: string
    fotoProfilUrl?: string
}

interface MapelItem {
    code: string
    name: string
    isCustom: boolean
    kkm?: number | null
}

function normalizeSpecialAccounts(rawData: SpecialAccount[]): SpecialAccount[] {
    const existing = Array.isArray(rawData) ? rawData : []
    const defaultRoles = [
        { role: "kepsek", name: "", username: "" },
        { role: "pengawas", name: "", username: "" },
    ]

    const mergedDefaults: SpecialAccount[] = defaultRoles.map((def) => {
        const found = existing.find((e) => e.role === def.role)
        return found
            ? { ...found, password: "" }
            : { ...def, id: "", _tempId: `default-${def.role}`, password: "", role: def.role, isActive: true }
    })

    const otherAccounts: SpecialAccount[] = existing
        .filter((e) => e.role === "guru_mapel" || (e.role === "guru" && !e.kelas))
        .map((acc) => ({ ...acc, password: "" }))

    return [...mergedDefaults, ...otherAccounts]
}

function getRoleMeta(role: string): { label: string; tone: StatusTone } {
    switch (role) {
        case "kepsek":
            return { label: "Kepala Sekolah", tone: "brand" }
        case "pengawas":
            return { label: "Pengawas", tone: "purple" }
        case "guru_mapel":
            return { label: "Guru Mapel", tone: "success" }
        default:
            return { label: "Staf / Lainnya", tone: "neutral" }
    }
}

export default function ManajemenAkunPage() {
    const { data: session, status: sessionStatus } = useSession()
    const { settings: schoolSettings, refreshSettings } = useSchoolSettings()
    const router = useRouter()
    const isAdmin = session?.user?.role === "admin"
    const globalKkm = schoolSettings.kkm || 70

    const [activeTab, setActiveTab] = useState<"wali" | "special" | "mapel">("wali")
    const [waliKelas, setWaliKelas] = useState<WaliKelasWithAccount[]>([])
    const [specialAccounts, setSpecialAccounts] = useState<SpecialAccount[]>([])
    const [mapelKelas, setMapelKelas] = useState<number>(1)
    const [mapelList, setMapelList] = useState<MapelItem[]>([])
    const [mapelLoading, setMapelLoading] = useState(false)
    const [loading, setLoading] = useState(true)
    const [saving, setSaving] = useState(false)

    const [deactivateTarget, setDeactivateTarget] = useState<{
        accountIndex: number
        accountId: string
        accountName: string
    } | null>(null)
    const [deactivating, setDeactivating] = useState(false)

    const mapelSeqRef = useRef(0)
    const tempIdCounterRef = useRef(0)

    useEffect(() => {
        if (sessionStatus === "loading") return
        if (session && !isAdmin) {
            toast.error("Akses ditolak. Hanya admin yang dapat mengakses Manajemen Akun.")
            router.push("/dashboard")
        }
    }, [session, sessionStatus, isAdmin, router])

    useEffect(() => {
        const fetchData = async () => {
            try {
                const [waliRes, specialRes] = await Promise.all([
                    fetch("/api/settings/wali-kelas", { cache: "no-store" }),
                    fetch("/api/settings/special-accounts", { cache: "no-store" }),
                ])

                if (waliRes.ok) {
                    const data = await waliRes.json()
                    setWaliKelas(Array.isArray(data) ? data : [])
                }

                if (specialRes.ok) {
                    const data = await specialRes.json()
                    setSpecialAccounts(normalizeSpecialAccounts(data))
                }
            } catch {
                toast.error("Gagal memuat data akun")
            } finally {
                setLoading(false)
            }
        }
        if (isAdmin) fetchData()
    }, [isAdmin])

    useEffect(() => {
        if (activeTab !== "mapel" || !isAdmin) return
        const seq = ++mapelSeqRef.current
        const fetchMapel = async () => {
            setMapelLoading(true)
            try {
                const res = await fetch(`/api/settings/mapel?kelas=${mapelKelas}`, { cache: "no-store" })
                if (res.ok) {
                    const data = await res.json()
                    if (seq === mapelSeqRef.current) {
                        setMapelList(Array.isArray(data) ? data : [])
                    }
                }
            } catch {
                if (seq === mapelSeqRef.current) {
                    toast.error("Gagal memuat daftar mata pelajaran")
                }
            } finally {
                if (seq === mapelSeqRef.current) {
                    setMapelLoading(false)
                }
            }
        }
        fetchMapel()
    }, [mapelKelas, activeTab, isAdmin])

    const updateWali = (kelas: number, field: keyof WaliKelasWithAccount, value: string) => {
        setWaliKelas((prev) => prev.map((w) => (w.kelas === kelas ? { ...w, [field]: value } : w)))
    }

    const handleSaveWali = async () => {
        if (saving) return
        setSaving(true)
        try {
            const res = await fetch("/api/settings/wali-kelas", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ waliKelasData: waliKelas }),
            })
            if (res.ok) {
                toast.success("Data wali kelas berhasil disimpan!")
                setWaliKelas((prev) => prev.map((w) => ({ ...w, password: "" })))
            } else {
                const err = await res.json().catch(() => null)
                toast.error(err?.error || "Gagal menyimpan data wali kelas")
            }
        } catch {
            toast.error("Terjadi kesalahan saat menyimpan")
        } finally {
            setSaving(false)
        }
    }

    const updateSpecialAccount = (index: number, field: string, value: string | boolean) => {
        setSpecialAccounts((prev) => prev.map((acc, i) => (i === index ? { ...acc, [field]: value } : acc)))
    }

    const addSpecialAccount = (role: string) => {
        const tempId = `new-${++tempIdCounterRef.current}`
        setSpecialAccounts((prev) => [
            ...prev,
            {
                id: "",
                _tempId: tempId,
                name: "",
                username: "",
                password: "",
                role,
                isActive: true,
                mapelDiampu: role === "guru_mapel" ? "" : undefined,
            },
        ])
    }

    const removeSpecialAccount = (index: number) => {
        const acc = specialAccounts[index]
        if (!acc) return
        if (acc.role === "kepsek" || acc.role === "pengawas") {
            toast.error("Akun Kepala Sekolah dan Pengawas tidak dapat dinonaktifkan")
            return
        }
        if (acc.id) {
            setDeactivateTarget({
                accountIndex: index,
                accountId: acc.id,
                accountName: acc.name || "(tanpa nama)",
            })
        } else {
            setSpecialAccounts((prev) => prev.filter((_, i) => i !== index))
        }
    }

    const executeDeactivateAccount = async () => {
        if (!deactivateTarget) return
        setDeactivating(true)
        try {
            const res = await fetch("/api/settings/special-accounts", {
                method: "DELETE",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ id: deactivateTarget.accountId }),
            })
            const result = await res.json().catch(() => ({}))
            if (res.ok) {
                toast.success(result.message || "Akun berhasil dinonaktifkan")
                setSpecialAccounts((prev) =>
                    prev.map((acc, i) =>
                        i === deactivateTarget.accountIndex ? { ...acc, isActive: false } : acc
                    )
                )
                setDeactivateTarget(null)
            } else {
                toast.error(result.error || "Gagal menonaktifkan akun")
            }
        } catch {
            toast.error("Terjadi kesalahan saat menonaktifkan akun")
        } finally {
            setDeactivating(false)
        }
    }

    const handleSaveSpecial = async () => {
        if (saving) return
        setSaving(true)
        try {
            const res = await fetch("/api/settings/special-accounts", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ accounts: specialAccounts }),
            })
            if (res.ok) {
                toast.success("Semua akun khusus berhasil disimpan!")
                const refreshRes = await fetch("/api/settings/special-accounts", { cache: "no-store" })
                if (refreshRes.ok) {
                    const refreshed = await refreshRes.json()
                    setSpecialAccounts(normalizeSpecialAccounts(refreshed))
                }
            } else {
                const err = await res.json().catch(() => null)
                toast.error(err?.error || "Gagal menyimpan akun khusus")
            }
        } catch {
            toast.error("Terjadi kesalahan saat menyimpan")
        } finally {
            setSaving(false)
        }
    }

    const handleSaveMapel = async () => {
        if (saving) return
        for (const item of mapelList) {
            if (item.kkm !== undefined && item.kkm !== null) {
                if (!Number.isInteger(item.kkm) || item.kkm < 0 || item.kkm > 100) {
                    toast.error(`KKM/KKTP untuk ${item.code} harus bilangan bulat 0–100`)
                    return
                }
            }
        }
        setSaving(true)
        try {
            const res = await fetch("/api/settings/mapel", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ kelas: mapelKelas, mapelList }),
            })
            if (res.ok) {
                toast.success(`Nama & KKTP mapel Kelas ${mapelKelas} berhasil disimpan!`)
                await refreshSettings()
            } else {
                const err = await res.json().catch(() => null)
                toast.error(err?.error || "Gagal menyimpan nama mapel")
            }
        } catch {
            toast.error("Terjadi kesalahan saat menyimpan")
        } finally {
            setSaving(false)
        }
    }

    if (sessionStatus === "loading") {
        return (
            <div className="space-y-6">
                <StatCardSkeleton count={4} />
                <CardGridSkeleton count={6} />
            </div>
        )
    }

    if (!isAdmin) {
        return (
            <div className="surface-card mt-6">
                <EmptyState
                    title="Akses Ditolak"
                    description="Hanya administrator yang dapat mengelola akun pengguna dan konfigurasi mata pelajaran."
                    icon={
                        <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" />
                        </svg>
                    }
                />
            </div>
        )
    }

    const activeSpecialCount = specialAccounts.filter((a) => a.isActive !== false && a.id).length
    const inactiveSpecialCount = specialAccounts.filter((a) => a.isActive === false).length

    return (
        <div className="space-y-6">
            <PageHeader
                eyebrow="Administrasi Pengguna & Kurikulum"
                title="Manajemen Akun"
                description="Kelola akun wali kelas 1–6, kepala sekolah, pengawas, guru mapel, staf, dan nama mata pelajaran."
            />

            {/* Segmented Tabs */}
            <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100/90 border border-[var(--border-subtle)] rounded-xl w-fit">
                <button
                    type="button"
                    onClick={() => setActiveTab("wali")}
                    className={`inline-flex items-center gap-2 px-4 py-2 rounded-[10px] text-sm font-semibold transition-all cursor-pointer ${
                        activeTab === "wali"
                            ? "bg-white text-[var(--brand-primary)] shadow-xs border border-[var(--border-subtle)]"
                            : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                    }`}
                >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" />
                    </svg>
                    <span>Wali Kelas</span>
                    <StatusBadge tone="brand" size="xs">1–6</StatusBadge>
                </button>
                <button
                    type="button"
                    onClick={() => setActiveTab("special")}
                    className={`inline-flex items-center gap-2 px-4 py-2 rounded-[10px] text-sm font-semibold transition-all cursor-pointer ${
                        activeTab === "special"
                            ? "bg-white text-[var(--brand-primary)] shadow-xs border border-[var(--border-subtle)]"
                            : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                    }`}
                >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M18 18.72a9.094 9.094 0 003.741-.479 3 3 0 00-4.682-2.72m.94 3.198l.001.031c0 .225-.012.447-.037.666A11.944 11.944 0 0112 21c-2.17 0-4.207-.576-5.963-1.584A6.062 6.062 0 016 18.719m12 0a5.971 5.971 0 00-.941-3.197m0 0A5.995 5.995 0 0012 12.75a5.995 5.995 0 00-5.058 2.772m0 0a3 3 0 00-4.681 2.72 8.986 8.986 0 003.74.477m.94-3.197a5.971 5.971 0 00-.94 3.197M15 6.75a3 3 0 11-6 0 3 3 0 016 0z" />
                    </svg>
                    <span>Akun Khusus</span>
                    <StatusBadge tone="neutral" size="xs">{specialAccounts.length}</StatusBadge>
                </button>
                <button
                    type="button"
                    onClick={() => setActiveTab("mapel")}
                    className={`inline-flex items-center gap-2 px-4 py-2 rounded-[10px] text-sm font-semibold transition-all cursor-pointer ${
                        activeTab === "mapel"
                            ? "bg-white text-[var(--brand-primary)] shadow-xs border border-[var(--border-subtle)]"
                            : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                    }`}
                >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 6.042A8.967 8.967 0 006 3.75c-1.052 0-2.062.18-3 .512v14.25A8.987 8.987 0 016 18c2.305 0 4.408.867 6 2.292m0-14.25a8.966 8.966 0 016-2.292c1.052 0 2.062.18 3 .512v14.25A8.987 8.987 0 0018 18a8.967 8.967 0 00-6 2.292m0-14.25v14.25" />
                    </svg>
                    <span>Nama Mapel</span>
                </button>
            </div>

            {loading ? (
                <CardGridSkeleton count={6} />
            ) : activeTab === "wali" ? (
                <div className="space-y-5">
                    <div className="p-4 rounded-[14px] bg-[var(--brand-soft)] border border-[#cfe0ec] flex items-start gap-3">
                        <svg className="w-5 h-5 text-[var(--brand-primary)] shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M11.25 11.25l.041-.02a.75.75 0 011.063.852l-.708 2.836a.75.75 0 001.063.853l.041-.021M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9-3.75h.008v.008H12V8.25z" />
                        </svg>
                        <div className="text-xs text-[var(--ink-secondary)] leading-relaxed">
                            <p className="font-semibold text-[var(--brand-primary)] mb-1">Panduan Pergantian Wali Kelas</p>
                            <ul className="list-disc ml-4 space-y-0.5">
                                <li><strong>Guru Pensiun / Mutasi:</strong> Ganti nama, NIP, dan username pada slot kelas terkait, lalu klik Simpan.</li>
                                <li><strong>Reset Password:</strong> Isi password baru (minimal 6 karakter). Kosongkan kolom password jika tidak ingin mengubahnya.</li>
                            </ul>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                        {waliKelas.map((w) => (
                            <div key={w.kelas} className="surface-card p-5 space-y-4">
                                <div className="flex items-center justify-between gap-3 pb-3 border-b border-[var(--border-subtle)]">
                                    <div className="flex items-center gap-3">
                                        <div className="w-11 h-11 rounded-xl bg-[var(--brand-primary)] text-white flex items-center justify-center font-display font-bold text-lg shadow-xs">
                                            {w.kelas}
                                        </div>
                                        <div>
                                            <h3 className="font-display font-bold text-[var(--ink-primary)]">Kelas {w.kelas}</h3>
                                            <p className="text-xs text-[var(--ink-muted)]">Wali Kelas</p>
                                        </div>
                                    </div>
                                    <StatusBadge tone="brand" size="xs">Aktif</StatusBadge>
                                </div>

                                <div className="space-y-3">
                                    <div>
                                        <label htmlFor={`wali-${w.kelas}-nama`} className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1">Nama Guru</label>
                                        <input
                                            id={`wali-${w.kelas}-nama`}
                                            type="text"
                                            value={w.nama}
                                            onChange={(e) => updateWali(w.kelas, "nama", e.target.value)}
                                            className="input-field"
                                            placeholder="Nama lengkap..."
                                        />
                                    </div>
                                    <div>
                                        <label htmlFor={`wali-${w.kelas}-nip`} className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1">NIP</label>
                                        <input
                                            id={`wali-${w.kelas}-nip`}
                                            type="text"
                                            value={w.nip}
                                            onChange={(e) => updateWali(w.kelas, "nip", e.target.value)}
                                            className="input-field font-mono tabular-nums"
                                            placeholder="NIP..."
                                        />
                                    </div>
                                    <div className="grid grid-cols-2 gap-2.5">
                                        <div>
                                            <label htmlFor={`wali-${w.kelas}-username`} className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1">Username</label>
                                            <input
                                                id={`wali-${w.kelas}-username`}
                                                type="text"
                                                value={w.username}
                                                onChange={(e) => updateWali(w.kelas, "username", e.target.value)}
                                                className="input-field font-mono text-xs"
                                                placeholder="username"
                                            />
                                        </div>
                                        <div>
                                            <label htmlFor={`wali-${w.kelas}-password`} className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1">Password Baru</label>
                                            <input
                                                id={`wali-${w.kelas}-password`}
                                                type="password"
                                                value={w.password || ""}
                                                onChange={(e) => updateWali(w.kelas, "password", e.target.value)}
                                                className="input-field"
                                                placeholder="••••••••"
                                            />
                                        </div>
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>

                    <div className="flex justify-end pt-2">
                        <Button variant="primary" size="lg" loading={saving} onClick={handleSaveWali}>
                            Simpan Semua Wali Kelas
                        </Button>
                    </div>
                </div>
            ) : activeTab === "special" ? (
                <div className="space-y-5">
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                        <StatCard
                            label="Akun Aktif"
                            value={activeSpecialCount}
                            hint="Dapat masuk ke sistem"
                            tone="success"
                            icon={
                                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                                </svg>
                            }
                        />
                        <StatCard
                            label="Guru Mapel"
                            value={specialAccounts.filter((a) => a.role === "guru_mapel").length}
                            hint="PAI, PJOK, AKPK, dll."
                            tone="brand"
                            icon={
                                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M4.26 10.147a60.436 60.436 0 00-.491 6.347A48.627 48.627 0 0112 20.904a48.627 48.627 0 018.232-4.41 60.46 60.46 0 00-.491-6.347m-15.482 0a50.57 50.57 0 00-2.658-.813A59.905 59.905 0 0112 3.493a59.902 59.902 0 0110.399 5.84c-.896.248-1.783.52-2.658.814m-15.482 0A50.697 50.697 0 0112 13.489a50.702 50.702 0 017.74-3.342" />
                                </svg>
                            }
                        />
                        <StatCard
                            label="Staf / Lainnya"
                            value={specialAccounts.filter((a) => a.role === "guru").length}
                            hint="Tenaga kependidikan"
                            tone="info"
                            icon={
                                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 19.128a9.38 9.38 0 002.625.372 9.337 9.337 0 004.121-.952 4.125 4.125 0 00-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 018.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0111.964-3.07M12 6.375a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zm8.25 2.25a2.625 2.625 0 11-5.25 0 2.625 2.625 0 015.25 0z" />
                                </svg>
                            }
                        />
                        <StatCard
                            label="Akun Nonaktif"
                            value={inactiveSpecialCount}
                            hint="Riwayat absensi & audit aman"
                            tone={inactiveSpecialCount > 0 ? "danger" : "neutral"}
                            icon={
                                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636" />
                                </svg>
                            }
                        />
                    </div>

                    <div className="p-4 rounded-[14px] bg-amber-50 border border-amber-200/90 flex items-start gap-3">
                        <svg className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M11.25 11.25l.041-.02a.75.75 0 011.063.852l-.708 2.836a.75.75 0 001.063.853l.041-.021M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9-3.75h.008v.008H12V8.25z" />
                        </svg>
                        <div className="text-xs text-amber-900 leading-relaxed">
                            <p className="font-semibold mb-1">Panduan Akun Khusus (Soft-Delete &amp; Reaktivasi)</p>
                            <ul className="list-disc ml-4 space-y-0.5">
                                <li><strong>Guru Pensiun / Mutasi:</strong> Klik <em>Nonaktifkan</em> — akun diblokir dari login tanpa menghapus riwayat absensi &amp; audit. Dapat diaktifkan kembali kapan saja lalu klik <em>Simpan</em>.</li>
                                <li><strong>Kepala Sekolah / Pengawas:</strong> Slot permanen, cukup perbarui nama, NIP, username, atau password.</li>
                            </ul>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                        {specialAccounts.map((acc, index) => {
                            const roleMeta = getRoleMeta(acc.role)
                            const isInactive = acc.isActive === false
                            const fieldPrefix = `special-${acc.id || acc._tempId || `${acc.role}-${index}`}`
                            return (
                                <div
                                    key={acc.id || acc._tempId || `${acc.role}-${index}`}
                                    className={`surface-card p-5 space-y-4 ${isInactive ? "opacity-75 bg-slate-50/80 border-dashed" : ""}`}
                                >
                                    <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--border-subtle)]">
                                        <div className="flex items-center gap-1.5 flex-wrap">
                                            <StatusBadge tone={roleMeta.tone} dot>
                                                {roleMeta.label}
                                            </StatusBadge>
                                            {isInactive && (
                                                <StatusBadge tone="danger" size="xs">
                                                    Nonaktif
                                                </StatusBadge>
                                            )}
                                            {!acc.id && acc.role !== "kepsek" && acc.role !== "pengawas" && (
                                                <StatusBadge tone="warning" size="xs">
                                                    Baru
                                                </StatusBadge>
                                            )}
                                        </div>

                                        {acc.role !== "kepsek" && acc.role !== "pengawas" && (
                                            isInactive ? (
                                                <button
                                                    type="button"
                                                    onClick={() => updateSpecialAccount(index, "isActive", true)}
                                                    className="px-2.5 py-1 text-xs font-semibold bg-teal-50 border border-teal-200 text-teal-800 rounded-lg hover:bg-teal-100 transition-colors cursor-pointer"
                                                    title="Aktifkan kembali akun ini (lalu klik Simpan)"
                                                >
                                                    Aktifkan
                                                </button>
                                            ) : (
                                                <button
                                                    type="button"
                                                    onClick={() => removeSpecialAccount(index)}
                                                    className="px-2.5 py-1 text-xs font-semibold bg-rose-50 border border-rose-200 text-rose-700 rounded-lg hover:bg-rose-100 transition-colors cursor-pointer"
                                                    title={acc.id ? "Nonaktifkan akun (riwayat absensi & audit tetap aman)" : "Hapus baris belum tersimpan"}
                                                >
                                                    {acc.id ? "Nonaktifkan" : "Hapus Baris"}
                                                </button>
                                            )
                                        )}
                                    </div>

                                    <div className="space-y-3">
                                        <div>
                                            <label htmlFor={`${fieldPrefix}-name`} className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1">Nama Lengkap</label>
                                            <input
                                                id={`${fieldPrefix}-name`}
                                                type="text"
                                                value={acc.name}
                                                onChange={(e) => updateSpecialAccount(index, "name", e.target.value)}
                                                className="input-field"
                                                placeholder="Nama lengkap..."
                                            />
                                        </div>
                                        <div>
                                            <label htmlFor={`${fieldPrefix}-nip`} className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1">NIP / NUPTK</label>
                                            <input
                                                id={`${fieldPrefix}-nip`}
                                                type="text"
                                                value={acc.nip || ""}
                                                onChange={(e) => updateSpecialAccount(index, "nip", e.target.value)}
                                                className="input-field font-mono tabular-nums"
                                                placeholder="NIP (opsional)..."
                                            />
                                        </div>
                                        {acc.role === "guru_mapel" && (
                                            <div>
                                                <label htmlFor={`${fieldPrefix}-mapel`} className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1">Mapel Diampu</label>
                                                <input
                                                    id={`${fieldPrefix}-mapel`}
                                                    type="text"
                                                    value={acc.mapelDiampu || ""}
                                                    onChange={(e) => updateSpecialAccount(index, "mapelDiampu", e.target.value)}
                                                    className="input-field"
                                                    placeholder="PAI, PJOK, AKPK, dll..."
                                                />
                                            </div>
                                        )}
                                        <div className="grid grid-cols-2 gap-2.5">
                                            <div>
                                                <label htmlFor={`${fieldPrefix}-username`} className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1">Username</label>
                                                <input
                                                    id={`${fieldPrefix}-username`}
                                                    type="text"
                                                    value={acc.username}
                                                    onChange={(e) => updateSpecialAccount(index, "username", e.target.value)}
                                                    className="input-field font-mono text-xs"
                                                    placeholder="username"
                                                />
                                            </div>
                                            <div>
                                                <label htmlFor={`${fieldPrefix}-password`} className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1">Password</label>
                                                <input
                                                    id={`${fieldPrefix}-password`}
                                                    type="password"
                                                    value={acc.password || ""}
                                                    onChange={(e) => updateSpecialAccount(index, "password", e.target.value)}
                                                    className="input-field"
                                                    placeholder="••••••••"
                                                />
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            )
                        })}

                        {/* Add New Account Card */}
                        <div className="rounded-[14px] border-2 border-dashed border-[var(--border-strong)] bg-white/70 p-6 flex flex-col items-center justify-center text-center gap-3 min-h-[240px]">
                            <div className="w-11 h-11 rounded-xl bg-[var(--brand-soft)] text-[var(--brand-primary)] flex items-center justify-center">
                                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M19 7.5v3m0 0v3m0-3h3m-3 0h-3m-2.25-4.125a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zM4 19.235v-.11a6.375 6.375 0 0112.75 0v.109A12.318 12.318 0 0110.374 21c-2.331 0-4.512-.645-6.374-1.766z" />
                                </svg>
                            </div>
                            <div>
                                <p className="font-display font-bold text-sm text-[var(--ink-primary)]">Tambah Akun Baru</p>
                                <p className="text-xs text-[var(--ink-muted)] mt-0.5">Pilih jenis akun untuk ditambahkan</p>
                            </div>
                            <div className="flex flex-wrap justify-center gap-2 mt-1">
                                <Button variant="secondary" size="sm" onClick={() => addSpecialAccount("guru_mapel")}>
                                    + Guru Mapel
                                </Button>
                                <Button variant="outline" size="sm" onClick={() => addSpecialAccount("guru")}>
                                    + Staf Sekolah
                                </Button>
                            </div>
                        </div>
                    </div>

                    <div className="flex justify-end pt-2">
                        <Button variant="primary" size="lg" loading={saving} onClick={handleSaveSpecial}>
                            Simpan Semua Akun Khusus
                        </Button>
                    </div>
                </div>
            ) : (
                <div className="space-y-5">
                    <div className="surface-card p-4 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)] mr-1">
                                Pilih Kelas:
                            </span>
                            {[1, 2, 3, 4, 5, 6].map((k) => (
                                <button
                                    key={k}
                                    type="button"
                                    onClick={() => setMapelKelas(k)}
                                    className={`w-10 h-10 rounded-[10px] font-display font-bold text-sm tabular-nums transition-all cursor-pointer ${
                                        mapelKelas === k
                                            ? "bg-[var(--brand-primary)] text-white shadow-xs"
                                            : "bg-slate-50 border border-[var(--border-subtle)] text-[var(--ink-secondary)] hover:bg-slate-100"
                                    }`}
                                >
                                    {k}
                                </button>
                            ))}
                        </div>
                        <StatusBadge tone="brand" size="md">
                            {mapelList.length} Mata Pelajaran
                        </StatusBadge>
                    </div>

                    <SectionCard
                        title={`Daftar Mata Pelajaran Kelas ${mapelKelas}`}
                        description={`Sesuaikan label nama mata pelajaran dan KKTP/KKM khusus per mapel (kosongkan KKM untuk memakai default sekolah: ${globalKkm}).`}
                        footer={
                            <div className="flex justify-end">
                                <Button variant="primary" loading={saving} onClick={handleSaveMapel}>
                                    Simpan Mapel Kelas {mapelKelas}
                                </Button>
                            </div>
                        }
                    >
                        {mapelLoading ? (
                            <CardGridSkeleton count={6} />
                        ) : mapelList.length === 0 ? (
                            <EmptyState compact title="Belum ada daftar mata pelajaran" />
                        ) : (
                            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                                {mapelList.map((m, i) => (
                                    <div
                                        key={m.code}
                                        className="flex items-start gap-3 p-3.5 bg-slate-50/80 border border-[var(--border-subtle)] rounded-xl"
                                    >
                                        <span className="w-8 h-8 rounded-lg bg-white border border-[var(--border-subtle)] flex items-center justify-center text-xs font-mono font-bold text-[var(--ink-muted)] tabular-nums shrink-0 mt-0.5">
                                            {i + 1}
                                        </span>
                                        <div className="flex-1 min-w-0">
                                            <div className="flex items-center justify-between gap-2 mb-1">
                                                <label
                                                    htmlFor={`mapel-${mapelKelas}-${m.code}`}
                                                    className="text-[11px] font-mono font-semibold text-[var(--ink-muted)] truncate"
                                                >
                                                    {m.code}
                                                </label>
                                                <div className="flex items-center gap-1 shrink-0">
                                                    {typeof m.kkm === "number" && (
                                                        <StatusBadge tone="brand" size="xs">
                                                            KKTP {m.kkm}
                                                        </StatusBadge>
                                                    )}
                                                    {m.isCustom && (
                                                        <StatusBadge tone="info" size="xs">
                                                            Kustom
                                                        </StatusBadge>
                                                    )}
                                                </div>
                                            </div>
                                            <div className="flex items-center gap-2">
                                                <input
                                                    id={`mapel-${mapelKelas}-${m.code}`}
                                                    type="text"
                                                    value={m.name}
                                                    onChange={(e) => {
                                                        const val = e.target.value
                                                        setMapelList((prev) =>
                                                            prev.map((item, idx) =>
                                                                idx === i ? { ...item, name: val, isCustom: true } : item
                                                            )
                                                        )
                                                    }}
                                                    className="input-field py-1.5 text-sm flex-1 min-w-0"
                                                    placeholder="Nama tampilan mapel"
                                                />
                                                <div className="w-20 shrink-0">
                                                    <input
                                                        id={`mapel-kkm-${mapelKelas}-${m.code}`}
                                                        type="number"
                                                        min={0}
                                                        max={100}
                                                        aria-label={`KKM/KKTP ${m.code}`}
                                                        title={`KKM / KKTP khusus (kosong = default ${globalKkm})`}
                                                        placeholder={String(globalKkm)}
                                                        value={m.kkm ?? ""}
                                                        onChange={(e) => {
                                                            const raw = e.target.value.trim()
                                                            const nextKkm =
                                                                raw === ""
                                                                    ? null
                                                                    : Math.max(0, Math.min(100, parseInt(raw, 10) || 0))
                                                            setMapelList((prev) =>
                                                                prev.map((item, idx) =>
                                                                    idx === i
                                                                        ? { ...item, kkm: nextKkm, isCustom: true }
                                                                        : item
                                                                )
                                                            )
                                                        }}
                                                        className="input-field py-1.5 px-2 text-center font-mono tabular-nums text-xs"
                                                    />
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </SectionCard>
                </div>
            )}

            <ConfirmDialog
                open={deactivateTarget !== null}
                title="Nonaktifkan Akun Pengguna"
                message={`Nonaktifkan akun "${deactivateTarget?.accountName || ""}"?\n\nAkun tidak dapat lagi login ke sistem, namun seluruh riwayat absensi guru dan log audit tetap tersimpan aman dan dapat diaktifkan kembali kapan saja.`}
                confirmLabel="Ya, Nonaktifkan"
                variant="danger"
                loading={deactivating}
                onConfirm={executeDeactivateAccount}
                onCancel={() => setDeactivateTarget(null)}
            />
        </div>
    )
}
