"use client"

import React, { createContext, useContext, useState, useEffect, useCallback } from "react"
import { getDefaultAcademicYear } from "@/lib/academicYear"

export interface SchoolSettingsData {
    id: string
    namaSekolah: string
    alamatSekolah: string
    kabupaten: string
    kecamatan: string
    kepalaSekolah: string
    nipKepsek: string
    tahunAjaran: string
    semesterAktif: number
    kkm: number
}

interface SchoolSettingsContextValue {
    settings: SchoolSettingsData
    loading: boolean
    refreshSettings: () => Promise<void>
}

const DEFAULT_SETTINGS: SchoolSettingsData = {
    id: "main",
    namaSekolah: "SDN 2 Nangerang",
    alamatSekolah: "Kp. Peuntas Rt 08/03 Desa Nangerang Kec. Wanayasa Kab. Purwakarta 41174",
    kabupaten: "Purwakarta",
    kecamatan: "Wanayasa",
    kepalaSekolah: "",
    nipKepsek: "",
    tahunAjaran: getDefaultAcademicYear(),
    semesterAktif: 1,
    kkm: 70,
}

const SchoolSettingsContext = createContext<SchoolSettingsContextValue>({
    settings: DEFAULT_SETTINGS,
    loading: true,
    refreshSettings: async () => {},
})

export function SchoolSettingsProvider({ children }: { children: React.ReactNode }) {
    const [settings, setSettings] = useState<SchoolSettingsData>(DEFAULT_SETTINGS)
    const [loading, setLoading] = useState(true)

    const refreshSettings = useCallback(async () => {
        try {
            const res = await fetch("/api/settings/school", { cache: "no-store" })
            if (res.ok) {
                const data = await res.json()
                setSettings({
                    id: data.id || "main",
                    namaSekolah: data.namaSekolah || DEFAULT_SETTINGS.namaSekolah,
                    alamatSekolah: data.alamatSekolah || DEFAULT_SETTINGS.alamatSekolah,
                    kabupaten: data.kabupaten || DEFAULT_SETTINGS.kabupaten,
                    kecamatan: data.kecamatan || DEFAULT_SETTINGS.kecamatan,
                    kepalaSekolah: data.kepalaSekolah || "",
                    nipKepsek: data.nipKepsek || "",
                    tahunAjaran: data.tahunAjaran || getDefaultAcademicYear(),
                    semesterAktif: Number(data.semesterAktif) || 1,
                    kkm: Number(data.kkm) || DEFAULT_SETTINGS.kkm,
                })
            }
        } catch {
            // Keep defaults on transient network error
        } finally {
            setLoading(false)
        }
    }, [])

    useEffect(() => {
        refreshSettings()
    }, [refreshSettings])

    return (
        <SchoolSettingsContext.Provider value={{ settings, loading, refreshSettings }}>
            {children}
        </SchoolSettingsContext.Provider>
    )
}

export function useSchoolSettings() {
    return useContext(SchoolSettingsContext)
}
