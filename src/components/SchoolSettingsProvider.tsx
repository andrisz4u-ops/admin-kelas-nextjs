"use client"

import React, { createContext, useContext, useState, useEffect, useCallback } from "react"
import { getDefaultAcademicYear } from "@/lib/academicYear"

export interface SchoolSettingsData {
    id: string
    namaSekolah: string
    npsn: string
    alamatSekolah: string
    kabupaten: string
    kecamatan: string
    kepalaSekolah: string
    nipKepsek: string
    logoSekolahUrl: string
    logoPemdaUrl: string
    tahunAjaran: string
    semesterAktif: number
    kkm: number
}

interface SchoolSettingsContextValue {
    settings: SchoolSettingsData
    loading: boolean
    refreshSettings: () => Promise<void>
    customMapelByKelas: Record<number, Record<string, string>>
    getMapelDisplayName: (kelas: number, mapelCode: string) => string
}

const DEFAULT_SETTINGS: SchoolSettingsData = {
    id: "main",
    namaSekolah: "SDN 2 Nangerang",
    npsn: "",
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
}

const SchoolSettingsContext = createContext<SchoolSettingsContextValue>({
    settings: DEFAULT_SETTINGS,
    loading: true,
    refreshSettings: async () => {},
    customMapelByKelas: {},
    getMapelDisplayName: (_kelas: number, mapelCode: string) => mapelCode,
})

export function SchoolSettingsProvider({ children }: { children: React.ReactNode }) {
    const [settings, setSettings] = useState<SchoolSettingsData>(DEFAULT_SETTINGS)
    const [customMapelByKelas, setCustomMapelByKelas] = useState<Record<number, Record<string, string>>>({})
    const [loading, setLoading] = useState(true)

    const refreshSettings = useCallback(async () => {
        try {
            const [res, mapelRes] = await Promise.all([
                fetch("/api/settings/school", { cache: "no-store" }),
                fetch("/api/settings/mapel", { cache: "no-store" }).catch(() => null),
            ])
            if (res.ok) {
                const data = await res.json()
                setSettings({
                    id: data.id || "main",
                    namaSekolah: data.namaSekolah || DEFAULT_SETTINGS.namaSekolah,
                    npsn: data.npsn || "",
                    alamatSekolah: data.alamatSekolah || DEFAULT_SETTINGS.alamatSekolah,
                    kabupaten: data.kabupaten || DEFAULT_SETTINGS.kabupaten,
                    kecamatan: data.kecamatan || DEFAULT_SETTINGS.kecamatan,
                    kepalaSekolah: data.kepalaSekolah || "",
                    nipKepsek: data.nipKepsek || "",
                    logoSekolahUrl: data.logoSekolahUrl || DEFAULT_SETTINGS.logoSekolahUrl,
                    logoPemdaUrl: data.logoPemdaUrl || "",
                    tahunAjaran: data.tahunAjaran || getDefaultAcademicYear(),
                    semesterAktif: Number(data.semesterAktif) || 1,
                    kkm: Number(data.kkm) || DEFAULT_SETTINGS.kkm,
                })
            }
            if (mapelRes && mapelRes.ok) {
                const mapelData = await mapelRes.json()
                if (mapelData && typeof mapelData === "object") {
                    const nextMap: Record<number, Record<string, string>> = {}
                    for (const [kStr, list] of Object.entries(mapelData)) {
                        const k = Number(kStr)
                        if (!Number.isNaN(k) && Array.isArray(list)) {
                            nextMap[k] = {}
                            for (const item of list as Array<{ code?: string; name?: string }>) {
                                if (item?.code && item?.name) {
                                    nextMap[k][item.code] = item.name
                                }
                            }
                        }
                    }
                    setCustomMapelByKelas(nextMap)
                }
            }
        } catch {
            // Keep defaults on transient network error
        } finally {
            setLoading(false)
        }
    }, [])

    const getMapelDisplayName = useCallback(
        (kelas: number, mapelCode: string) => {
            return customMapelByKelas[kelas]?.[mapelCode] || mapelCode
        },
        [customMapelByKelas]
    )

    useEffect(() => {
        refreshSettings()
    }, [refreshSettings])

    return (
        <SchoolSettingsContext.Provider
            value={{ settings, loading, refreshSettings, customMapelByKelas, getMapelDisplayName }}
        >
            {children}
        </SchoolSettingsContext.Provider>
    )
}

export function useSchoolSettings() {
    return useContext(SchoolSettingsContext)
}
