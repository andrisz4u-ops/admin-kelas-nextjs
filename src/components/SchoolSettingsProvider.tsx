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
    bobotFormatif: number
    bobotSts: number
    bobotSas: number
}

interface SchoolSettingsContextValue {
    settings: SchoolSettingsData
    loading: boolean
    refreshSettings: () => Promise<void>
    customMapelByKelas: Record<number, Record<string, string>>
    customKkmByKelas: Record<number, Record<string, number>>
    getMapelDisplayName: (kelas: number, mapelCode: string) => string
    getMapelKkm: (kelas: number, mapelCode: string) => number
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
    bobotFormatif: 60,
    bobotSts: 20,
    bobotSas: 20,
}

const SchoolSettingsContext = createContext<SchoolSettingsContextValue>({
    settings: DEFAULT_SETTINGS,
    loading: true,
    refreshSettings: async () => {},
    customMapelByKelas: {},
    customKkmByKelas: {},
    getMapelDisplayName: (_kelas: number, mapelCode: string) => mapelCode,
    getMapelKkm: () => DEFAULT_SETTINGS.kkm,
})

export function SchoolSettingsProvider({ children }: { children: React.ReactNode }) {
    const [settings, setSettings] = useState<SchoolSettingsData>(DEFAULT_SETTINGS)
    const [customMapelByKelas, setCustomMapelByKelas] = useState<Record<number, Record<string, string>>>({})
    const [customKkmByKelas, setCustomKkmByKelas] = useState<Record<number, Record<string, number>>>({})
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
                    bobotFormatif: typeof data.bobotFormatif === "number" ? data.bobotFormatif : DEFAULT_SETTINGS.bobotFormatif,
                    bobotSts: typeof data.bobotSts === "number" ? data.bobotSts : DEFAULT_SETTINGS.bobotSts,
                    bobotSas: typeof data.bobotSas === "number" ? data.bobotSas : DEFAULT_SETTINGS.bobotSas,
                })
            }
            if (mapelRes && mapelRes.ok) {
                const mapelData = await mapelRes.json()
                if (mapelData && typeof mapelData === "object") {
                    const nextMap: Record<number, Record<string, string>> = {}
                    const nextKkm: Record<number, Record<string, number>> = {}
                    for (const [kStr, list] of Object.entries(mapelData)) {
                        const k = Number(kStr)
                        if (!Number.isNaN(k) && Array.isArray(list)) {
                            nextMap[k] = {}
                            nextKkm[k] = {}
                            for (const item of list as Array<{ code?: string; name?: string; kkm?: number | null }>) {
                                if (item?.code && item?.name) {
                                    nextMap[k][item.code] = item.name
                                }
                                if (item?.code && typeof item.kkm === "number" && Number.isFinite(item.kkm)) {
                                    nextKkm[k][item.code] = item.kkm
                                }
                            }
                        }
                    }
                    setCustomMapelByKelas(nextMap)
                    setCustomKkmByKelas(nextKkm)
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

    const getMapelKkm = useCallback(
        (kelas: number, mapelCode: string) => {
            const override = customKkmByKelas[kelas]?.[mapelCode]
            return typeof override === "number" ? override : settings.kkm
        },
        [customKkmByKelas, settings.kkm]
    )

    useEffect(() => {
        refreshSettings()
    }, [refreshSettings])

    return (
        <SchoolSettingsContext.Provider
            value={{ settings, loading, refreshSettings, customMapelByKelas, customKkmByKelas, getMapelDisplayName, getMapelKkm }}
        >
            {children}
        </SchoolSettingsContext.Provider>
    )
}

export function useSchoolSettings() {
    return useContext(SchoolSettingsContext)
}
