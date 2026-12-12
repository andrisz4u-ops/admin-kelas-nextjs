"use client"

import { useSession, signOut } from "next-auth/react"
import { SchoolSettingsProvider, useSchoolSettings } from "@/components/SchoolSettingsProvider"
import { useRouter, usePathname } from "next/navigation"
import { useEffect, useState, useRef, useCallback } from "react"
import Link from "next/link"
import { StatusBadge } from "@/components/ui"
import { getDefaultAcademicYear } from "@/lib/academicYear"
import { useDialogA11y } from "@/lib/useDialogA11y"

function SchoolLogoImg({ className }: { className: string }) {
    const { settings } = useSchoolSettings()
    return (
        // eslint-disable-next-line @next/next/no-img-element
        <img
            src={settings.logoSekolahUrl || "/logo-sekolah.png"}
            alt={`Logo ${settings.namaSekolah}`}
            onError={(e) => {
                e.currentTarget.src = "/logo-sekolah.png"
            }}
            className={className}
        />
    )
}

function SidebarBrandTitle({ roleLabel }: { roleLabel: string }) {
    const { settings } = useSchoolSettings()
    return (
        <div className="min-w-0">
            <h1 className="font-display font-bold text-sm text-[var(--ink-primary)] tracking-tight truncate">
                {settings.namaSekolah || "Andris4Edu"}
            </h1>
            <p className="text-[11px] text-[var(--ink-muted)] truncate">{roleLabel}</p>
        </div>
    )
}

function DesktopContextBar({ pageTitle, roleLabel }: { pageTitle: string; roleLabel: string }) {
    const { settings } = useSchoolSettings()
    const tahunAjaran = settings.tahunAjaran || getDefaultAcademicYear()
    const semesterLabel = settings.semesterAktif === 2 ? "Semester 2 (Genap)" : "Semester 1 (Ganjil)"

    return (
        <header className="hidden lg:flex no-print sticky top-0 z-30 h-14 bg-white/90 backdrop-blur-md border-b border-[var(--border-subtle)] px-6 xl:px-8 items-center justify-between gap-4">
            <div className="flex items-center gap-2.5 min-w-0">
                <span className="text-xs font-medium text-[var(--ink-subtle)] truncate">
                    {settings.namaSekolah}
                </span>
                <span className="text-slate-300" aria-hidden="true">/</span>
                <span className="text-sm font-semibold text-[var(--ink-primary)] truncate">
                    {pageTitle}
                </span>
            </div>
            <div className="flex items-center gap-2.5 shrink-0">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 border border-[var(--border-subtle)] text-xs font-medium text-[var(--ink-secondary)] font-mono tabular-nums">
                    TA {tahunAjaran}
                </span>
                <StatusBadge tone="brand" size="sm">
                    {semesterLabel}
                </StatusBadge>
                <span className="sr-only">{roleLabel}</span>
            </div>
        </header>
    )
}

function MobileTopbarBrand({ pageTitle }: { pageTitle: string }) {
    const { settings } = useSchoolSettings()
    return (
        <div className="min-w-0">
            <p className="font-display font-bold text-sm text-[var(--ink-primary)] truncate leading-tight">
                {pageTitle}
            </p>
            <p className="text-[11px] text-[var(--ink-muted)] truncate leading-tight">
                {settings.namaSekolah || "Andris4Edu"}
            </p>
        </div>
    )
}

function KepsekSchoolBadge() {
    const { settings } = useSchoolSettings()
    return (
        <StatusBadge tone="success" dot size="sm" className="max-w-full truncate">
            {settings.namaSekolah}
        </StatusBadge>
    )
}

// Menu items with role permissions
// guruOnly: only for guru (wali kelas)
// adminOnly: only for admin
// kepsekOnly: only for kepsek
interface MenuItem {
    href?: string
    icon?: string
    label: string
    guruOnly?: boolean
    adminOnly?: boolean
    kepsekOnly?: boolean
    managementOnly?: boolean
    allRoles?: boolean
    isHeader?: boolean
}

const menuItems: MenuItem[] = [
    // Utama
    { label: "Utama", isHeader: true },
    { href: "/dashboard", icon: "home", label: "Dashboard" },

    // Akademik
    { label: "Akademik", isHeader: true },
    { href: "/dashboard/siswa", icon: "users", label: "Data Siswa", guruOnly: true },
    { href: "/dashboard/absensi", icon: "clipboard-check", label: "Daftar Hadir", guruOnly: true },
    { href: "/dashboard/nilai", icon: "chart-line", label: "Daftar Nilai", guruOnly: true },
    { href: "/dashboard/jurnal", icon: "book", label: "Jurnal & Agenda", guruOnly: true },
    { href: "/dashboard/jadwal", icon: "calendar-days", label: "Jadwal Pelajaran", guruOnly: false, allRoles: true },
    { href: "/dashboard/kalender", icon: "calendar", label: "Kalender Akademik" },

    // Laporan
    { label: "Laporan", isHeader: true },
    { href: "/dashboard/rekap-absensi", icon: "calendar-check", label: "Rekap Kehadiran" },
    { href: "/dashboard/rekap-nilai", icon: "document-report", label: "Rekap Nilai" },
    { href: "/dashboard/analitik-nilai", icon: "analytics", label: "Analitik Nilai" },

    // Sarana & Prasarana
    { label: "Sarana & Prasarana", isHeader: true },
    { href: "/dashboard/perpustakaan", icon: "library", label: "Perpustakaan", allRoles: true },
    { href: "/dashboard/aset", icon: "cube", label: "Data Aset", allRoles: true },

    // Administrasi
    { label: "Administrasi", isHeader: true },
    { href: "/dashboard/absensi-guru", icon: "user-check", label: "Daftar Hadir Guru", managementOnly: true },
    { href: "/dashboard/manajemen-akun", icon: "users-cog", label: "Manajemen Akun", adminOnly: true },
    { href: "/dashboard/activity-log", icon: "activity", label: "Log Aktivitas", adminOnly: true },
    { href: "/dashboard/kepala-sekolah", icon: "school", label: "Monitoring Sekolah", kepsekOnly: true },
    { href: "/dashboard/pengaturan", icon: "cog", label: "Pengaturan", allRoles: true },
]

function Icon({ name, className, strokeWidth = 1.8 }: { name: string; className?: string; strokeWidth?: number }) {
    const icons: Record<string, React.ReactNode> = {
        home: <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={strokeWidth} d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />,
        users: <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={strokeWidth} d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z" />,
        "clipboard-check": <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={strokeWidth} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />,
        "chart-line": <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={strokeWidth} d="M7 12l3-3 3 3 4-4M8 21l4-4 4 4M3 4h18M4 4h16v12a1 1 0 01-1 1H5a1 1 0 01-1-1V4z" />,
        book: <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={strokeWidth} d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.746 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />,
        "calendar-days": <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={strokeWidth} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />,
        "calendar-check": <><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={strokeWidth} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={strokeWidth} d="M9 14l2 2 4-4" /></>,
        "document-report": <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={strokeWidth} d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />,
        calendar: <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={strokeWidth} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />,
        analytics: <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={strokeWidth} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />,
        school: <><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={strokeWidth} d="M12 14l9-5-9-5-9 5 9 5z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={strokeWidth} d="M12 14l6.16-3.422a12.083 12.083 0 01.665 6.479A11.952 11.952 0 0012 20.055a11.952 11.952 0 00-6.824-2.998 12.078 12.078 0 01.665-6.479L12 14z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={strokeWidth} d="M8 20v-7.5l4-2.222" /></>,
        cog: <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={strokeWidth} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />,
        logout: <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={strokeWidth} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />,
        menu: <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={strokeWidth} d="M4 6h16M4 12h16M4 18h16" />,
        close: <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={strokeWidth} d="M6 18L18 6M6 6l12 12" />,
        "user-check": <><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={strokeWidth} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={strokeWidth} d="M16 11l2 2 4-4" /></>,
        library: <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={strokeWidth} d="M8 14v3m4-3v3m4-3v3M3 21h18M3 10h18M3 7l9-4 9 4M4 10h16v11H4V10z" />,
        cube: <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={strokeWidth} d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" />,
        activity: <><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={strokeWidth} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={strokeWidth} d="M9 5a2 2 0 002 2h2a2 2 0 002-2" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={strokeWidth} d="M9 5a2 2 0 012-2h2a2 2 0 012 2" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={strokeWidth} d="M12 12v6m-3-3h6" /></>,
        "users-cog": <><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={strokeWidth} d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={strokeWidth} d="M19.5 12a1.5 1.5 0 100-3 1.5 1.5 0 000 3zm0 0v.5m0 2v-.5m1.5-1.5h-.5m-2 0h-.5" /></>,
    }
    return (
        <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            {icons[name]}
        </svg>
    )
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
    const { data: session, status } = useSession()
    const router = useRouter()
    const pathname = usePathname()
    const [sidebarOpen, setSidebarOpen] = useState(false)
    const [currentKelas, setCurrentKelas] = useState<number>(5)
    const sidebarRef = useRef<HTMLElement>(null)
    const closeSidebar = useCallback(() => setSidebarOpen(false), [])

    useDialogA11y(sidebarOpen, sidebarRef, closeSidebar)

    useEffect(() => {
        if (status === "unauthenticated") {
            router.push("/login")
            return
        }
        if (session?.user) {
            const role = session.user.role
            // 1. Admin-only routes
            if (["/dashboard/manajemen-akun", "/dashboard/activity-log"].some(r => pathname.startsWith(r)) && role !== "admin") {
                router.push("/dashboard")
                return
            }
            // 2. Supervisi & Monitoring routes (Admin / Kepsek / Pengawas)
            if (
                ["/dashboard/kepala-sekolah", "/dashboard/absensi-guru"].some(r => pathname.startsWith(r)) &&
                role !== "kepsek" &&
                role !== "pengawas" &&
                role !== "admin"
            ) {
                router.push("/dashboard")
                return
            }
            // 3. Guru mapel restrictions
            if (
                role === "guru_mapel" &&
                ["/dashboard/siswa", "/dashboard/perpustakaan", "/dashboard/aset", "/dashboard/analitik-nilai"].some(r => pathname.startsWith(r))
            ) {
                router.push("/dashboard")
                return
            }
        }
        if (session?.user?.kelas) {
            setCurrentKelas(session.user.kelas)
        }
    }, [status, session, pathname, router])

    // Close mobile sidebar on navigation
    useEffect(() => {
        setSidebarOpen(false)
    }, [pathname])

    if (status === "loading") {
        return (
            <div className="min-h-screen flex flex-col items-center justify-center gap-3 bg-[var(--surface-canvas)]">
                <div className="w-8 h-8 border-[3px] border-[var(--brand-primary)] border-t-transparent rounded-full animate-spin" />
                <p className="text-xs font-medium text-[var(--ink-muted)]">Memuat ruang kerja...</p>
            </div>
        )
    }

    if (!session?.user) return null

    const userRole = session.user.role
    const isAdmin = userRole === "admin"
    const isKepsek = userRole === "kepsek"
    const isPengawas = userRole === "pengawas"
    const isGuru = userRole === "guru"
    const isGuruMapel = userRole === "guru_mapel"

    const roleLabel = isKepsek
        ? "Kepala Sekolah"
        : isPengawas
            ? "Pengawas Sekolah"
            : isAdmin
                ? "Administrator"
                : isGuruMapel
                    ? "Guru Mata Pelajaran"
                    : "Wali Kelas"

    const resolveMenuLabel = (item: MenuItem) => {
        if (item.href === "/dashboard/pengaturan" && !isAdmin) return "Pengaturan Akun"
        if (item.href === "/dashboard/kepala-sekolah" && isPengawas) return "Monitoring Supervisi"
        return item.label
    }

    const activeMenuItem = menuItems.find(
        (item) =>
            item.href &&
            (pathname === item.href || (item.href !== "/dashboard" && pathname.startsWith(`${item.href}/`)))
    )
    const currentPageTitle = activeMenuItem ? resolveMenuLabel(activeMenuItem) : "Dashboard"

    type MobileNavItem = {
        label: string
        href?: string
        icon: string
        isActive: boolean
        isMenuButton?: boolean
    }

    const mobileNavItems: MobileNavItem[] = isAdmin
        ? [
              {
                  label: "Beranda",
                  href: "/dashboard",
                  icon: "home",
                  isActive: pathname === "/dashboard",
              },
              {
                  label: "Siswa",
                  href: "/dashboard/siswa",
                  icon: "users",
                  isActive: pathname.startsWith("/dashboard/siswa"),
              },
              {
                  label: "Hadir Guru",
                  href: "/dashboard/absensi-guru",
                  icon: "user-check",
                  isActive: pathname.startsWith("/dashboard/absensi-guru"),
              },
              {
                  label: "Akun",
                  href: "/dashboard/manajemen-akun",
                  icon: "users-cog",
                  isActive: pathname.startsWith("/dashboard/manajemen-akun"),
              },
              {
                  label: "Menu",
                  icon: "menu",
                  isActive: sidebarOpen,
                  isMenuButton: true,
              },
          ]
        : isKepsek || isPengawas
          ? [
                {
                    label: "Monitoring",
                    href: "/dashboard/kepala-sekolah",
                    icon: "school",
                    isActive: pathname.startsWith("/dashboard/kepala-sekolah"),
                },
                {
                    label: "Rekap",
                    href: "/dashboard/rekap-absensi",
                    icon: "calendar-check",
                    isActive: pathname.startsWith("/dashboard/rekap-absensi"),
                },
                {
                    label: "Jurnal",
                    href: "/dashboard/jurnal",
                    icon: "book",
                    isActive: pathname.startsWith("/dashboard/jurnal"),
                },
                {
                    label: "Kalender",
                    href: "/dashboard/kalender",
                    icon: "calendar",
                    isActive: pathname.startsWith("/dashboard/kalender"),
                },
                {
                    label: "Menu",
                    icon: "menu",
                    isActive: sidebarOpen,
                    isMenuButton: true,
                },
            ]
          : [
                {
                    label: "Beranda",
                    href: "/dashboard",
                    icon: "home",
                    isActive: pathname === "/dashboard",
                },
                isGuruMapel
                    ? {
                          label: "Rekap",
                          href: "/dashboard/rekap-absensi",
                          icon: "calendar-check",
                          isActive: pathname.startsWith("/dashboard/rekap-absensi"),
                      }
                    : {
                          label: "Hadir",
                          href: "/dashboard/absensi",
                          icon: "clipboard-check",
                          isActive: pathname === "/dashboard/absensi" || pathname.startsWith("/dashboard/rekap-absensi"),
                      },
                {
                    label: "Jurnal",
                    href: "/dashboard/jurnal",
                    icon: "book",
                    isActive: pathname.startsWith("/dashboard/jurnal"),
                },
                {
                    label: "Nilai",
                    href: "/dashboard/nilai",
                    icon: "chart-line",
                    isActive:
                        pathname === "/dashboard/nilai" ||
                        pathname.startsWith("/dashboard/rekap-nilai") ||
                        pathname.startsWith("/dashboard/analitik-nilai"),
                },
                {
                    label: "Menu",
                    icon: "menu",
                    isActive: sidebarOpen,
                    isMenuButton: true,
                },
            ]

    // Function to check if menu item should be shown
    const shouldShowMenuItem = (item: MenuItem, index?: number): boolean => {
        if (item.isHeader) {
            if (index === undefined) return false
            const nextItems: MenuItem[] = []
            for (let i = index + 1; i < menuItems.length; i++) {
                if (menuItems[i].isHeader) break
                nextItems.push(menuItems[i])
            }
            return nextItems.some((child) => shouldShowMenuItem(child))
        }

        if (!item.href) return false

        // Check guru_mapel BEFORE allRoles so forbidden items (Perpustakaan, Data Aset) are never shown
        if (isGuruMapel) {
            return [
                "/dashboard",
                "/dashboard/absensi",
                "/dashboard/rekap-absensi",
                "/dashboard/nilai",
                "/dashboard/rekap-nilai",
                "/dashboard/jurnal",
                "/dashboard/jadwal",
                "/dashboard/kalender",
                "/dashboard/pengaturan",
            ].includes(item.href)
        }

        if (item.allRoles) return true

        if (isAdmin) {
            return true
        }

        if (isKepsek || isPengawas) {
            return [
                "/dashboard/kepala-sekolah",
                "/dashboard/siswa",
                "/dashboard/absensi",
                "/dashboard/nilai",
                "/dashboard/jurnal",
                "/dashboard/jadwal",
                "/dashboard/kalender",
                "/dashboard/rekap-absensi",
                "/dashboard/rekap-nilai",
                "/dashboard/analitik-nilai",
                "/dashboard/perpustakaan",
                "/dashboard/aset",
                "/dashboard/absensi-guru",
                "/dashboard/pengaturan",
            ].includes(item.href)
        }

        if (isGuru) {
            if (item.adminOnly) return false
            if (item.kepsekOnly) return false
            if (item.managementOnly) return false
            return true
        }
        return false
    }

    const userInitials = (session.user.name || "U")
        .split(" ")
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part.charAt(0).toUpperCase())
        .join("")

    return (
        <SchoolSettingsProvider>
            <div className="min-h-screen flex bg-[var(--surface-canvas)]">
                <a
                    href="#main-content"
                    className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:px-4 focus:py-2 focus:rounded-lg focus:bg-[var(--brand-primary)] focus:text-white focus:text-sm focus:font-semibold focus:shadow-lg"
                >
                    Langsung ke konten utama
                </a>
                {/* Sidebar */}
                <aside
                    ref={sidebarRef}
                    id="dashboard-sidebar"
                    role={sidebarOpen ? "dialog" : undefined}
                    aria-modal={sidebarOpen ? true : undefined}
                    tabIndex={sidebarOpen ? -1 : undefined}
                    aria-label="Navigasi Utama"
                    className={`no-print fixed inset-y-0 left-0 w-[264px] bg-white z-[60] border-r border-[var(--border-subtle)] transition-transform duration-200 ease-out lg:translate-x-0 shadow-xl lg:shadow-none focus:outline-none ${
                        sidebarOpen ? "translate-x-0" : "-translate-x-full"
                    }`}
                >
                    <div className="flex flex-col h-full overflow-hidden">
                        {/* Institutional Top Accent Bar */}
                        <div className="h-[3px] bg-[var(--brand-primary)] shrink-0" aria-hidden="true" />

                        {/* Sidebar Header */}
                        <div className="px-4 pt-4 pb-3.5 border-b border-[var(--border-subtle)] shrink-0">
                            <div className="flex items-center justify-between gap-2">
                                <Link
                                    href={(isKepsek || isPengawas) ? "/dashboard/kepala-sekolah" : "/dashboard"}
                                    className="flex items-center gap-3 min-w-0 group"
                                >
                                    <div className="w-9 h-9 rounded-xl bg-slate-50 border border-[var(--border-subtle)] p-1.5 flex items-center justify-center shrink-0 group-hover:border-[var(--border-strong)] transition-colors">
                                        <SchoolLogoImg className="w-full h-full object-contain" />
                                    </div>
                                    <SidebarBrandTitle roleLabel={roleLabel} />
                                </Link>
                                <button
                                    type="button"
                                    onClick={() => setSidebarOpen(false)}
                                    aria-label="Tutup menu navigasi"
                                    className="lg:hidden min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center text-slate-400 hover:text-[var(--ink-primary)] hover:bg-slate-100 rounded-lg transition-colors cursor-pointer shrink-0"
                                >
                                    <Icon name="close" className="w-5 h-5" />
                                </button>
                            </div>

                            {/* Role Context Pill */}
                            <div className="mt-3 flex flex-wrap items-center gap-1.5">
                                {isGuru && (
                                    <StatusBadge tone="brand" dot size="sm">
                                        {session.user.kelas ? `Kelas ${currentKelas}` : "Staf Sekolah"}
                                    </StatusBadge>
                                )}
                                {isGuruMapel && (
                                    <StatusBadge tone="info" dot size="sm" className="max-w-full truncate">
                                        {session.user.mapelDiampu || "Guru Mapel"}
                                    </StatusBadge>
                                )}
                                {isAdmin && (
                                    <StatusBadge tone="brand" dot size="sm">
                                        Operator / Admin
                                    </StatusBadge>
                                )}
                                {isKepsek && <KepsekSchoolBadge />}
                                {isPengawas && (
                                    <StatusBadge tone="purple" dot size="sm">
                                        Pengawas Sekolah
                                    </StatusBadge>
                                )}
                            </div>
                        </div>

                        {/* Navigation Links */}
                        <nav className="flex-1 overflow-y-auto overflow-x-hidden px-3 py-3 pb-16 space-y-0.5">
                            {menuItems.map((item, index) => {
                                if (!shouldShowMenuItem(item, index)) return null

                                if (item.isHeader) {
                                    return (
                                        <p
                                            key={`header-${index}`}
                                            className="px-3 text-[10px] font-bold text-[var(--ink-subtle)] uppercase mb-1.5 mt-5 first:mt-1 tracking-[0.09em]"
                                        >
                                            {item.label}
                                        </p>
                                    )
                                }

                                if (!item.href) return null

                                const isActive =
                                    pathname === item.href ||
                                    (item.href !== "/dashboard" && pathname.startsWith(`${item.href}/`))

                                return (
                                    <Link
                                        key={item.href}
                                        href={item.href}
                                        aria-current={isActive ? "page" : undefined}
                                        onClick={() => setSidebarOpen(false)}
                                        className={`relative flex items-center gap-3 px-3 py-2 rounded-[10px] transition-colors text-[13.5px] ${
                                            isActive
                                                ? "bg-[var(--brand-soft)] text-[var(--brand-primary)] font-semibold"
                                                : "text-[var(--ink-secondary)] hover:bg-slate-100/80 hover:text-[var(--ink-primary)] font-medium"
                                        }`}
                                    >
                                        {isActive && (
                                            <span
                                                className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-[var(--brand-primary)]"
                                                aria-hidden="true"
                                            />
                                        )}
                                        <Icon
                                            name={item.icon || "menu"}
                                            className={`w-[18px] h-[18px] shrink-0 ${
                                                isActive ? "text-[var(--brand-primary)]" : "text-slate-400"
                                            }`}
                                            strokeWidth={isActive ? 2.1 : 1.75}
                                        />
                                        <span className="truncate">{resolveMenuLabel(item)}</span>
                                    </Link>
                                )
                            })}
                        </nav>

                        {/* User Profile Footer */}
                        <div className="p-3.5 bg-slate-50/90 border-t border-[var(--border-subtle)] shrink-0">
                            <div className="flex items-center gap-2.5 mb-2.5">
                                {session.user.fotoProfilUrl ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img
                                        src={session.user.fotoProfilUrl}
                                        alt={session.user.name || "Pengguna"}
                                        className="w-9 h-9 rounded-full object-cover border border-[var(--border-strong)] shrink-0"
                                    />
                                ) : (
                                    <div className="w-9 h-9 rounded-full bg-[var(--brand-soft)] border border-[#c9ddea] flex items-center justify-center text-xs font-bold text-[var(--brand-primary)] shrink-0">
                                        {userInitials}
                                    </div>
                                )}
                                <div className="flex-1 min-w-0">
                                    <p className="text-sm font-semibold text-[var(--ink-primary)] truncate leading-tight">
                                        {session.user.name}
                                    </p>
                                    <p className="text-[11px] text-[var(--ink-muted)] truncate mt-0.5">
                                        {roleLabel}
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => signOut({ callbackUrl: "/login" })}
                                className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-[var(--ink-secondary)] bg-white border border-[var(--border-subtle)] hover:text-rose-700 hover:bg-rose-50 hover:border-rose-200 rounded-[10px] transition-colors cursor-pointer"
                            >
                                <Icon name="logout" className="w-3.5 h-3.5" />
                                Keluar
                            </button>
                        </div>
                    </div>
                </aside>

                {/* Mobile Overlay */}
                {sidebarOpen && (
                    <div
                        className="no-print fixed inset-0 bg-slate-900/45 backdrop-blur-[2px] z-[50] lg:hidden transition-opacity"
                        onClick={() => setSidebarOpen(false)}
                        aria-hidden="true"
                    />
                )}

                {/* Mobile Header */}
                <header
                    className={`no-print fixed top-0 left-0 right-0 h-14 bg-white/95 backdrop-blur-md border-b border-[var(--border-subtle)] z-[40] flex items-center justify-between gap-3 px-4 lg:hidden transition-opacity ${
                        sidebarOpen ? "opacity-40 pointer-events-none" : ""
                    }`}
                >
                    <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-lg bg-slate-50 border border-[var(--border-subtle)] p-1 flex items-center justify-center shrink-0">
                            <SchoolLogoImg className="w-full h-full object-contain" />
                        </div>
                        <MobileTopbarBrand pageTitle={currentPageTitle} />
                    </div>
                    <button
                        type="button"
                        onClick={() => setSidebarOpen(true)}
                        aria-expanded={sidebarOpen}
                        aria-controls="dashboard-sidebar"
                        aria-label="Buka menu navigasi"
                        className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-slate-100 rounded-lg transition-colors cursor-pointer shrink-0"
                    >
                        <Icon name="menu" className="w-5 h-5" />
                    </button>
                </header>

                {/* Main Workspace Area */}
                <div className="flex-1 flex flex-col min-w-0 lg:ml-[264px] print:ml-0 min-h-screen">
                    <DesktopContextBar pageTitle={currentPageTitle} roleLabel={roleLabel} />

                    <main id="main-content" className="flex-1 pt-14 lg:pt-0 pb-20 lg:pb-6 print:pt-0 print:pb-0">
                        <div className="p-4 sm:p-6 xl:p-8 w-full max-w-[1380px] mx-auto print:p-0 print:max-w-none">
                            {children}
                        </div>
                    </main>
                </div>

                {/* Mobile Bottom Navigation Bar */}
                <nav
                    aria-label="Navigasi Bawah Mobile"
                    className="no-print lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-lg border-t border-[var(--border-subtle)] shadow-[0_-4px_20px_rgba(15,23,42,0.06)] px-1.5 pt-1.5 pb-[calc(env(safe-area-inset-bottom,0px)+8px)]"
                >
                    <div className="grid grid-cols-5 items-center max-w-lg mx-auto">
                        {mobileNavItems.map((item, idx) => {
                            const active = item.isActive
                            const content = (
                                <>
                                    <div
                                        className={`relative p-1.5 rounded-xl transition-colors ${
                                            active ? "bg-[var(--brand-soft)]" : ""
                                        }`}
                                    >
                                        <Icon
                                            name={item.icon}
                                            className={`w-5 h-5 ${
                                                active ? "text-[var(--brand-primary)]" : "text-slate-500"
                                            }`}
                                            strokeWidth={active ? 2.2 : 1.75}
                                        />
                                        {active && (
                                            <span
                                                className="absolute -top-0.5 -right-0.5 w-2 h-2 bg-[var(--brand-accent)] rounded-full ring-2 ring-white"
                                                aria-hidden="true"
                                            />
                                        )}
                                    </div>
                                    <span
                                        className={`text-[10px] tracking-tight mt-0.5 truncate max-w-[68px] ${
                                            active ? "font-bold text-[var(--brand-primary)]" : "font-medium text-[var(--ink-muted)]"
                                        }`}
                                    >
                                        {item.label}
                                    </span>
                                </>
                            )

                            const commonClass = `flex flex-col items-center justify-center py-1 px-0.5 rounded-xl transition-colors cursor-pointer ${
                                active
                                    ? "text-[var(--brand-primary)]"
                                    : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                            }`

                            if (item.isMenuButton) {
                                return (
                                    <button
                                        key={idx}
                                        type="button"
                                        onClick={() => setSidebarOpen((prev) => !prev)}
                                        aria-expanded={sidebarOpen}
                                        aria-controls="dashboard-sidebar"
                                        aria-label="Buka menu navigasi"
                                        className={commonClass}
                                    >
                                        {content}
                                    </button>
                                )
                            }

                            return (
                                <Link
                                    key={idx}
                                    href={item.href || "/dashboard"}
                                    aria-current={active ? "page" : undefined}
                                    className={commonClass}
                                >
                                    {content}
                                </Link>
                            )
                        })}
                    </div>
                </nav>
            </div>
        </SchoolSettingsProvider>
    )
}
