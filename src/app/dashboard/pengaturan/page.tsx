"use client"

import { useState, useEffect, useRef, useCallback, useMemo } from "react"
import { getDefaultAcademicYear } from "@/lib/academicYear"
import { useUnsavedChanges } from "@/lib/useUnsavedChanges"
import { useSession } from "next-auth/react"
import toast from "react-hot-toast"
import { SchoolSettings, MyAccount, DbInfo, KenaikanPreview } from "@/components/pengaturan/types"
import { MyAccountSection } from "@/components/pengaturan/MyAccountSection"
import { SchoolSettingsSection } from "@/components/pengaturan/SchoolSettingsSection"
import { DatabaseSection } from "@/components/pengaturan/DatabaseSection"
import { KenaikanKelasSection } from "@/components/pengaturan/KenaikanKelasSection"
import { PageHeader, StatusBadge, CardGridSkeleton, ConfirmDialog } from "@/components/ui"

type SettingsTab = "myAccount" | "school" | "kenaikanKelas" | "database"

export default function PengaturanPage() {
    const { data: session, status: sessionStatus, update } = useSession()
    const isAdmin = session?.user?.role === "admin"
    const userId = session?.user?.id

    const [activeTab, setActiveTab] = useState<SettingsTab>("myAccount")

    const [school, setSchool] = useState<SchoolSettings>({
        namaSekolah: "SDN 2 Nangerang",
        alamatSekolah: "Kp. Peuntas Rt 08/03 Desa Nangerang Kec. Wanayasa Kab. Purwakarta 41174",
        kabupaten: "Purwakarta",
        kecamatan: "Wanayasa",
        kepalaSekolah: "",
        nipKepsek: "",
        logoSekolahUrl: "/logo-sekolah.png",
        logoPemdaUrl: "",
        tahunAjaran: getDefaultAcademicYear(),
        semesterAktif: 1,
        kkm: 70,
        bobotFormatif: 60,
        bobotSts: 20,
        bobotSas: 20,
    })

    const [myAccount, setMyAccount] = useState<MyAccount>({
        name: "",
        username: "",
        currentPassword: "",
        newPassword: "",
        confirmPassword: "",
        fotoProfilUrl: "",
    })

    const [dbInfo, setDbInfo] = useState<DbInfo | null>(null)
    const [loading, setLoading] = useState(true)
    const [dbLoading, setDbLoading] = useState(false)
    const [kenaikanPreview, setKenaikanPreview] = useState<KenaikanPreview | null>(null)
    const [kenaikanLoading, setKenaikanLoading] = useState(false)
    const [savedSchool, setSavedSchool] = useState<SchoolSettings | null>(null)
    const [savedAccount, setSavedAccount] = useState<{ name: string; username: string } | null>(null)
    const [pendingTab, setPendingTab] = useState<SettingsTab | null>(null)

    const myAccountRef = useRef(myAccount)
    myAccountRef.current = myAccount

    // Guard so session updates (e.g. name/photo/tokenVersion) do not wipe unsaved form state
    const loadedUserKeyRef = useRef<string | null>(null)

    useEffect(() => {
        if (sessionStatus === "loading") return
        if (!userId) {
            setLoading(false)
            return
        }
        const loadKey = `${userId}:${isAdmin ? "admin" : "user"}`
        if (loadedUserKeyRef.current === loadKey) return
        loadedUserKeyRef.current = loadKey

        const fetchSettings = async () => {
            setLoading(true)
            try {
                const myAccountRes = await fetch("/api/settings/my-account", { cache: "no-store" })
                if (myAccountRes.ok) {
                    const data = await myAccountRes.json()
                    const loadedName = data.name || ""
                    const loadedUsername = data.username || ""
                    setMyAccount((prev) => ({
                        ...prev,
                        name: loadedName,
                        username: loadedUsername,
                        nip: data.nip || "",
                        role: data.role || "",
                        kelas: data.kelas || null,
                        mapelDiampu: data.mapelDiampu || null,
                        fotoProfilUrl: data.fotoProfilUrl || "",
                    }))
                    setSavedAccount({ name: loadedName, username: loadedUsername })
                }

                if (isAdmin) {
                    const schoolRes = await fetch("/api/settings/school", { cache: "no-store" })
                    if (schoolRes.ok) {
                        const data = await schoolRes.json()
                        if (data) {
                            const normalizedSchool: SchoolSettings = {
                                ...data,
                                bobotFormatif: typeof data.bobotFormatif === "number" ? data.bobotFormatif : 60,
                                bobotSts: typeof data.bobotSts === "number" ? data.bobotSts : 20,
                                bobotSas: typeof data.bobotSas === "number" ? data.bobotSas : 20,
                            }
                            setSchool(normalizedSchool)
                            setSavedSchool(normalizedSchool)
                        }
                    }
                }
            } catch {
                toast.error("Gagal memuat pengaturan")
            } finally {
                setLoading(false)
            }
        }
        fetchSettings()
    }, [sessionStatus, userId, isAdmin])

    const fetchDbInfo = useCallback(async () => {
        setDbLoading(true)
        try {
            const res = await fetch("/api/settings/database", { cache: "no-store" })
            if (res.ok) {
                const data = await res.json()
                setDbInfo(data)
            } else {
                toast.error("Gagal memuat statistik database")
            }
        } catch {
            toast.error("Gagal memuat statistik database")
        } finally {
            setDbLoading(false)
        }
    }, [])

    const fetchKenaikanPreview = useCallback(async () => {
        setKenaikanLoading(true)
        try {
            const res = await fetch("/api/siswa/kenaikan-kelas", { cache: "no-store" })
            if (res.ok) {
                const data = await res.json()
                setKenaikanPreview(data)
            } else {
                toast.error("Gagal memuat pratinjau kenaikan kelas")
            }
        } catch {
            toast.error("Gagal memuat pratinjau kenaikan kelas")
        } finally {
            setKenaikanLoading(false)
        }
    }, [])

    const isSchoolDirty = useMemo(() => {
        if (!isAdmin || !savedSchool) return false
        return JSON.stringify(school) !== JSON.stringify(savedSchool)
    }, [isAdmin, school, savedSchool])

    const isAccountDirty = useMemo(() => {
        if (!savedAccount) return false
        return (
            myAccount.name !== savedAccount.name ||
            (isAdmin && myAccount.username !== savedAccount.username) ||
            Boolean(myAccount.currentPassword || myAccount.newPassword || myAccount.confirmPassword)
        )
    }, [myAccount, savedAccount, isAdmin])

    useUnsavedChanges(isAccountDirty || isSchoolDirty)

    const handleUpdateSession = useCallback(
        async (data?: Record<string, unknown>) => {
            if (data && typeof data.name === "string") {
                setSavedAccount({
                    name: data.name,
                    username: myAccountRef.current.username,
                })
            }
            return update(data)
        },
        [update]
    )

    const handleKenaikanSetSchool: React.Dispatch<React.SetStateAction<SchoolSettings>> = useCallback((updater) => {
        setSchool((prev) => {
            const next = typeof updater === "function" ? updater(prev) : updater
            setSavedSchool(next)
            return next
        })
    }, [])

    const applyTabSwitch = useCallback(
        (tab: SettingsTab) => {
            setActiveTab(tab)
            if (tab === "database" && !dbInfo && !dbLoading) {
                fetchDbInfo()
            }
            if (tab === "kenaikanKelas" && !kenaikanPreview && !kenaikanLoading) {
                fetchKenaikanPreview()
            }
        },
        [dbInfo, dbLoading, fetchDbInfo, kenaikanPreview, kenaikanLoading, fetchKenaikanPreview]
    )

    const handleTabSelect = (tab: SettingsTab) => {
        if (tab === activeTab) return
        const currentTabDirty =
            (activeTab === "myAccount" && isAccountDirty) ||
            (activeTab === "school" && isSchoolDirty)
        if (currentTabDirty) {
            setPendingTab(tab)
            return
        }
        applyTabSwitch(tab)
    }

    if (sessionStatus === "loading" || loading) {
        return (
            <div className="space-y-6">
                <CardGridSkeleton count={2} />
            </div>
        )
    }

    return (
        <div className="space-y-6">
            <PageHeader
                eyebrow={isAdmin ? "Konfigurasi Sistem" : "Akun Pribadi"}
                title={isAdmin ? "Pengaturan Sistem & Akun" : "Pengaturan Profil & Akun"}
                description={
                    isAdmin
                        ? "Kelola profil administrator, identitas & logo sekolah, kenaikan kelas, serta backup/restore database."
                        : "Kelola foto profil, identitas akun, dan kata sandi Anda."
                }
                badge={
                    isAdmin ? (
                        <StatusBadge tone="brand" dot>
                            TA {school.tahunAjaran} • Smt {school.semesterAktif}
                        </StatusBadge>
                    ) : undefined
                }
            />

            {/* Clean Tab Bar for Admin */}
            {isAdmin && (
                <div
                    role="tablist"
                    aria-label="Menu pengaturan sistem"
                    className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100/90 border border-[var(--border-subtle)] rounded-xl w-fit"
                >
                    <button
                        type="button"
                        role="tab"
                        aria-selected={activeTab === "myAccount"}
                        onClick={() => handleTabSelect("myAccount")}
                        className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-[10px] text-sm font-semibold transition-all cursor-pointer ${
                            activeTab === "myAccount"
                                ? "bg-white text-[var(--brand-primary)] shadow-xs border border-[var(--border-subtle)]"
                                : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                        }`}
                    >
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" />
                        </svg>
                        <span>Profil &amp; Akun</span>
                        {isAccountDirty && (
                            <span className="w-2 h-2 rounded-full bg-amber-500" title="Ada perubahan belum disimpan" aria-label="Perubahan belum disimpan" />
                        )}
                    </button>

                    <button
                        type="button"
                        role="tab"
                        aria-selected={activeTab === "school"}
                        onClick={() => handleTabSelect("school")}
                        className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-[10px] text-sm font-semibold transition-all cursor-pointer ${
                            activeTab === "school"
                                ? "bg-white text-[var(--brand-primary)] shadow-xs border border-[var(--border-subtle)]"
                                : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                        }`}
                    >
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M12 21v-8.25M15.75 21v-8.25M8.25 21v-8.25M3 9l9-6 9 6m-1.5 12V10.332A48.36 48.36 0 0012 9.75c-2.551 0-5.056.2-7.5.582V21M3 21h18" />
                        </svg>
                        <span>Identitas Sekolah</span>
                        {isSchoolDirty && (
                            <span className="w-2 h-2 rounded-full bg-amber-500" title="Ada perubahan belum disimpan" aria-label="Perubahan belum disimpan" />
                        )}
                    </button>

                    <button
                        type="button"
                        role="tab"
                        aria-selected={activeTab === "kenaikanKelas"}
                        onClick={() => handleTabSelect("kenaikanKelas")}
                        className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-[10px] text-sm font-semibold transition-all cursor-pointer ${
                            activeTab === "kenaikanKelas"
                                ? "bg-white text-teal-800 shadow-xs border border-teal-200/80"
                                : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                        }`}
                    >
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M4.26 10.147a60.436 60.436 0 00-.491 6.347A48.627 48.627 0 0112 20.904a48.627 48.627 0 018.232-4.41 60.46 60.46 0 00-.491-6.347m-15.482 0a50.57 50.57 0 00-2.658-.813A59.905 59.905 0 0112 3.493a59.902 59.902 0 0110.399 5.84c-.896.248-1.783.52-2.658.814" />
                        </svg>
                        <span>Kenaikan Kelas</span>
                    </button>

                    <button
                        type="button"
                        role="tab"
                        aria-selected={activeTab === "database"}
                        onClick={() => handleTabSelect("database")}
                        className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-[10px] text-sm font-semibold transition-all cursor-pointer ${
                            activeTab === "database"
                                ? "bg-white text-rose-700 shadow-xs border border-rose-200/80"
                                : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                        }`}
                    >
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M20.25 6.375c0 2.278-3.694 4.125-8.25 4.125S3.75 8.653 3.75 6.375m16.5 0c0-2.278-3.694-4.125-8.25-4.125S3.75 4.097 3.75 6.375m16.5 0v11.25c0 2.278-3.694 4.125-8.25 4.125s-8.25-1.847-8.25-4.125V6.375" />
                        </svg>
                        <span>Database</span>
                    </button>
                </div>
            )}

            {/* Active Tab Content */}
            {(!isAdmin || activeTab === "myAccount") && (
                <MyAccountSection
                    myAccount={myAccount}
                    setMyAccount={setMyAccount}
                    isAdmin={isAdmin}
                    updateSession={handleUpdateSession}
                />
            )}

            {isAdmin && activeTab === "school" && (
                <SchoolSettingsSection
                    school={school}
                    setSchool={setSchool}
                    isAdmin={isAdmin}
                    savedSchool={savedSchool}
                    onSavedSchool={setSavedSchool}
                />
            )}

            {isAdmin && activeTab === "kenaikanKelas" && (
                <KenaikanKelasSection
                    kenaikanPreview={kenaikanPreview}
                    kenaikanLoading={kenaikanLoading}
                    fetchKenaikanPreview={fetchKenaikanPreview}
                    setSchool={handleKenaikanSetSchool}
                />
            )}

            {isAdmin && activeTab === "database" && (
                <DatabaseSection
                    dbInfo={dbInfo}
                    dbLoading={dbLoading}
                    fetchDbInfo={fetchDbInfo}
                    onOpenKenaikanKelas={() => handleTabSelect("kenaikanKelas")}
                />
            )}

            <ConfirmDialog
                open={pendingTab !== null}
                title="Perubahan Belum Disimpan"
                message="Anda memiliki perubahan pengaturan yang belum disimpan pada tab ini. Tetap berpindah tab sekarang?"
                confirmLabel="Tetap Pindah Tab"
                cancelLabel="Kembali & Simpan"
                variant="warning"
                onConfirm={() => {
                    if (pendingTab) {
                        applyTabSwitch(pendingTab)
                    }
                    setPendingTab(null)
                }}
                onCancel={() => setPendingTab(null)}
            />
        </div>
    )
}
