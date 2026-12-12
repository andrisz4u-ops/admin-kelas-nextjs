"use client"

import { useState, useEffect, useCallback, useMemo, useRef } from "react"
import { useSession } from "next-auth/react"
import toast from "react-hot-toast"
import { exportJsonToExcel, exportLegerNilaiToExcel } from "@/lib/browserExcel"
import { getAcademicYearOptions } from "@/lib/academicYear"
import { getMapelShortLabel } from "@/lib/mapelConfig"
import { JENIS_NILAI_KURMER_LABELS } from "@/lib/gradeCalculation"
import { useSchoolSettings } from "@/components/SchoolSettingsProvider"
import {
    PageHeader,
    StatCard,
    SectionCard,
    StatusBadge,
    Button,
    SelectKelas,
    EmptyState,
    TableSkeleton,
    StatCardSkeleton,
} from "@/components/ui"

interface NilaiByMapel {
    [mapel: string]: { [jenis: string]: number }
}

interface MapelAverages {
    [mapel: string]: number
}

interface RekapSiswa {
    id: string
    nis: string
    nama: string
    nilaiByMapel: NilaiByMapel
    mapelAverages: MapelAverages
    deskripsiByMapel?: Record<string, string>
    overallAverage: number
}

interface RekapMeta {
    kelas: number
    semester: number
    mapelList: string[]
    jenisNilaiList: string[]
    selectedMapel: string
    weights?: { bobotFormatif: number; bobotSts: number; bobotSas: number }
    kkmByMapel?: Record<string, number>
    tpByMapel?: Record<string, Array<{ id: string; kode: string; deskripsi: string }>>
}

export default function RekapNilaiPage() {
    const { data: session } = useSession()
    const { settings: schoolSettings, getMapelDisplayName, getMapelKkm } = useSchoolSettings()
    const KKM = schoolSettings.kkm || 70
    const isAdmin = session?.user?.role === "admin"
    const isPengawas = session?.user?.role === "pengawas"
    const isKepsek = session?.user?.role === "kepsek"
    const isGuruMapel = session?.user?.role === "guru_mapel"
    const canSelectKelas = isAdmin || isPengawas || isKepsek || isGuruMapel
    const userKelas = session?.user?.kelas

    const [recap, setRecap] = useState<RekapSiswa[]>([])
    const [meta, setMeta] = useState<RekapMeta | null>(null)
    const [loading, setLoading] = useState(true)
    const [exportingLeger, setExportingLeger] = useState(false)
    const [kelas, setKelas] = useState(userKelas || 1)
    const [semester, setSemester] = useState(1)
    const [tahunAjaran, setTahunAjaran] = useState(schoolSettings.tahunAjaran || "2026/2027")
    const [selectedMapel, setSelectedMapel] = useState("")
    const [viewMode, setViewMode] = useState<"summary" | "detail" | "deskripsi">("summary")
    const [copiedSiswaId, setCopiedSiswaId] = useState<string | null>(null)
    const [waliInfo, setWaliInfo] = useState<{ nama: string; nip: string } | null>(null)
    const initializedSettingsRef = useRef(false)

    const activeWeights = useMemo(
        () =>
            meta?.weights || {
                bobotFormatif: schoolSettings.bobotFormatif ?? 60,
                bobotSts: schoolSettings.bobotSts ?? 20,
                bobotSas: schoolSettings.bobotSas ?? 20,
            },
        [meta?.weights, schoolSettings.bobotFormatif, schoolSettings.bobotSts, schoolSettings.bobotSas]
    )

    const getEffectiveKkm = useCallback(
        (mapelCode: string) => {
            if (meta?.kkmByMapel && typeof meta.kkmByMapel[mapelCode] === "number") {
                return meta.kkmByMapel[mapelCode]
            }
            return getMapelKkm(kelas, mapelCode)
        },
        [meta?.kkmByMapel, getMapelKkm, kelas]
    )

    const activeMapelKkm = selectedMapel ? getEffectiveKkm(selectedMapel) : KKM

    useEffect(() => {
        fetch("/api/settings/wali-kelas")
            .then((res) => (res.ok ? res.json() : []))
            .then((list: Array<{ kelas: number; nama: string; nip: string }>) => {
                if (Array.isArray(list)) {
                    const found = list.find((w) => w.kelas === kelas)
                    setWaliInfo(found ? { nama: found.nama, nip: found.nip } : null)
                }
            })
            .catch(() => {})
    }, [kelas])

    const yearOptions = useMemo(() => getAcademicYearOptions(tahunAjaran), [tahunAjaran])

    useEffect(() => {
        if (!canSelectKelas && userKelas) {
            setKelas(userKelas)
        } else if (typeof window !== "undefined") {
            const params = new URLSearchParams(window.location.search)
            const qKelas = params.get("kelas")
            if (qKelas && [1, 2, 3, 4, 5, 6].includes(Number(qKelas))) {
                setKelas(Number(qKelas))
            }
        }
    }, [canSelectKelas, userKelas])

    useEffect(() => {
        if (initializedSettingsRef.current) return
        initializedSettingsRef.current = true
        fetch("/api/settings/school")
            .then((res) => (res.ok ? res.json() : null))
            .then((data) => {
                if (data?.semesterAktif) setSemester(Number(data.semesterAktif))
                if (data?.tahunAjaran) setTahunAjaran(data.tahunAjaran)
            })
            .catch(() => {})
    }, [])

    const fetchData = useCallback(
        async (signal?: AbortSignal) => {
            try {
                setLoading(true)
                const params = new URLSearchParams({
                    kelas: kelas.toString(),
                    semester: semester.toString(),
                    mapel: selectedMapel,
                    tahunAjaran,
                })
                const res = await fetch(`/api/rekap/nilai?${params}`, {
                    cache: "no-store",
                    signal,
                })
                if (signal?.aborted) return
                if (!res.ok) {
                    toast.error("Gagal memuat data rekap")
                    return
                }
                const data = await res.json()
                if (signal?.aborted) return
                const nextMeta: RekapMeta | null = data.meta || null
                setRecap(Array.isArray(data.recap) ? data.recap : [])
                setMeta(nextMeta)
                if (
                    selectedMapel &&
                    nextMeta?.mapelList &&
                    !nextMeta.mapelList.includes(selectedMapel)
                ) {
                    setSelectedMapel("")
                }
            } catch (err) {
                if (err instanceof DOMException && err.name === "AbortError") return
                toast.error("Gagal memuat data rekap")
            } finally {
                if (!signal?.aborted) setLoading(false)
            }
        },
        [kelas, semester, selectedMapel, tahunAjaran]
    )

    useEffect(() => {
        const controller = new AbortController()
        fetchData(controller.signal)
        return () => controller.abort()
    }, [fetchData])

    const summaryStats = useMemo(() => {
        let gradedCount = 0
        let sum = 0
        let tuntas = 0
        let remedial = 0
        const threshold = (viewMode === "detail" || viewMode === "deskripsi") && selectedMapel ? activeMapelKkm : KKM
        for (const s of recap) {
            if ((viewMode === "detail" || viewMode === "deskripsi") && selectedMapel) {
                const avg = s.mapelAverages[selectedMapel]
                if (avg !== undefined) {
                    gradedCount++
                    sum += avg
                    if (avg >= threshold) tuntas++
                    else remedial++
                }
            } else {
                const hasGrades = Object.keys(s.mapelAverages).length > 0
                if (hasGrades) {
                    gradedCount++
                    sum += s.overallAverage
                    if (s.overallAverage >= threshold) tuntas++
                    else remedial++
                }
            }
        }
        return {
            totalSiswa: recap.length,
            avg: gradedCount > 0 ? Math.round((sum / gradedCount) * 10) / 10 : 0,
            gradedCount,
            tuntas,
            remedial,
            threshold,
        }
    }, [recap, viewMode, selectedMapel, KKM, activeMapelKkm])

    const handleExportSummary = async () => {
        if (recap.length === 0) {
            toast.error("Tidak ada data untuk diexport")
            return
        }

        const mapelList = meta?.mapelList || []

        const data = recap.map((s, i) => {
            const row: { [key: string]: string | number } = {
                No: i + 1,
                NIS: s.nis,
                "Nama Siswa": s.nama,
            }
            mapelList.forEach((m) => {
                row[getMapelDisplayName(kelas, m)] = s.mapelAverages[m] ?? "-"
            })
            const hasGrades = Object.keys(s.mapelAverages).length > 0
            row["Rata-rata"] = hasGrades ? s.overallAverage : "-"
            row["Keterangan"] = hasGrades
                ? s.overallAverage >= KKM
                    ? "Tuntas"
                    : "Belum Tuntas"
                : "-"
            return row
        })

        await exportJsonToExcel({
            rows: data,
            sheetName: "Rekap Nilai",
            fileName: `Rekap_Nilai_Kelas${kelas}_${tahunAjaran.replace(/\//g, "-")}_Semester${semester}.xlsx`,
        })
        toast.success("Data berhasil diexport!")
    }

    const handleExportLeger = async () => {
        if (recap.length === 0) {
            toast.error("Tidak ada data untuk diekspor ke Leger")
            return
        }
        setExportingLeger(true)
        try {
            let waliNama = ""
            let waliNip = ""
            const waliRes = await fetch("/api/settings/wali-kelas").catch(() => null)
            if (waliRes && waliRes.ok) {
                const list = await waliRes.json()
                const found = Array.isArray(list)
                    ? list.find((w: { kelas: number }) => w.kelas === kelas)
                    : null
                if (found) {
                    waliNama = found.nama || ""
                    waliNip = found.nip || ""
                }
            }
            const deskripsiByMapelPayload: Record<string, Record<string, string>> = {}
            for (const s of recap) {
                if (s.deskripsiByMapel && Object.keys(s.deskripsiByMapel).length > 0) {
                    deskripsiByMapelPayload[s.id] = s.deskripsiByMapel
                }
            }
            await exportLegerNilaiToExcel({
                namaSekolah: schoolSettings.namaSekolah,
                alamatSekolah: schoolSettings.alamatSekolah,
                kabupaten: schoolSettings.kabupaten,
                kecamatan: schoolSettings.kecamatan,
                kepalaSekolah: schoolSettings.kepalaSekolah,
                nipKepsek: schoolSettings.nipKepsek,
                waliNama,
                waliNip,
                kelas,
                semester,
                tahunAjaran,
                kkm: KKM,
                weights: activeWeights,
                kkmByMapel: meta?.kkmByMapel,
                deskripsiByMapel: Object.keys(deskripsiByMapelPayload).length > 0 ? deskripsiByMapelPayload : undefined,
                mapelList: (meta?.mapelList || []).map((code) => ({
                    code,
                    label: getMapelDisplayName(kelas, code),
                })),
                rows: recap,
            })
            toast.success("Leger Nilai & Deskripsi Rapor berhasil diunduh!")
        } catch {
            toast.error("Gagal mengekspor Leger Nilai")
        } finally {
            setExportingLeger(false)
        }
    }

    const handleExportDetail = async () => {
        if (recap.length === 0 || !selectedMapel) {
            toast.error("Pilih mapel dan pastikan ada data")
            return
        }

        const jenisNilaiList = meta?.jenisNilaiList || []

        const data = recap.map((s, i) => {
            const row: { [key: string]: string | number } = {
                No: i + 1,
                NIS: s.nis,
                "Nama Siswa": s.nama,
            }
            jenisNilaiList.forEach((j) => {
                row[j] = s.nilaiByMapel[selectedMapel]?.[j] ?? "-"
            })
            row["Rata-rata"] = s.mapelAverages[selectedMapel] ?? "-"
            return row
        })

        await exportJsonToExcel({
            rows: data,
            sheetName: selectedMapel,
            fileName: `Nilai_${selectedMapel.replace(/[^A-Za-z0-9_-]/g, "_")}_Kelas${kelas}_${tahunAjaran.replace(/\//g, "-")}_Semester${semester}.xlsx`,
        })
        toast.success("Data berhasil diexport!")
    }

    const handleExportDeskripsi = async () => {
        if (recap.length === 0 || !selectedMapel) {
            toast.error("Pilih mapel dan pastikan ada data")
            return
        }
        const mapelKkm = getEffectiveKkm(selectedMapel)
        const data = recap.map((s, i) => ({
            No: i + 1,
            NIS: s.nis,
            "Nama Siswa": s.nama,
            "Mata Pelajaran": getMapelDisplayName(kelas, selectedMapel),
            "Nilai Akhir": s.mapelAverages[selectedMapel] ?? "-",
            KKTP: mapelKkm,
            "Deskripsi Rapor (e-Rapor)": s.deskripsiByMapel?.[selectedMapel] || "-",
        }))

        await exportJsonToExcel({
            rows: data,
            sheetName: `Deskripsi ${selectedMapel}`.slice(0, 31),
            fileName: `Deskripsi_Rapor_${selectedMapel.replace(/[^A-Za-z0-9_-]/g, "_")}_Kelas${kelas}_${tahunAjaran.replace(/\//g, "-")}_Semester${semester}.xlsx`,
            colWidths: [6, 14, 26, 22, 12, 8, 65],
        })
        toast.success("Deskripsi Rapor berhasil diexport!")
    }

    const handleCopyDeskripsi = async (siswaId: string, namaSiswa: string, text: string) => {
        if (!text || text === "-") {
            toast.error("Belum ada deskripsi rapor untuk disalin")
            return
        }
        try {
            await navigator.clipboard.writeText(text)
            setCopiedSiswaId(siswaId)
            toast.success(`Deskripsi ${namaSiswa} disalin untuk e-Rapor!`)
            setTimeout(() => {
                setCopiedSiswaId((prev) => (prev === siswaId ? null : prev))
            }, 2000)
        } catch {
            toast.error("Gagal menyalin ke clipboard")
        }
    }

    const todayPrintDate = new Date().toLocaleDateString("id-ID", {
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "Asia/Jakarta",
    })

    return (
        <div className="space-y-6">
            {/* Print-Only Formal School Header */}
            <div className="hidden print:block text-center border-b-2 border-slate-900 pb-3 mb-4">
                <h1 className="text-base font-bold uppercase tracking-wide text-slate-900">
                    {schoolSettings.namaSekolah}
                </h1>
                {schoolSettings.alamatSekolah && (
                    <p className="text-xs text-slate-700">{schoolSettings.alamatSekolah}</p>
                )}
                <h2 className="text-sm font-bold uppercase mt-2 text-slate-900">
                    {viewMode === "detail" && selectedMapel
                        ? `Rincian Nilai ${getMapelDisplayName(kelas, selectedMapel)} — Kelas ${kelas}`
                        : viewMode === "deskripsi" && selectedMapel
                            ? `Daftar Deskripsi Capaian Kompetensi (Rapor) — ${getMapelDisplayName(kelas, selectedMapel)} — Kelas ${kelas}`
                            : viewMode === "deskripsi"
                                ? `Daftar Deskripsi Capaian Kompetensi (Rapor) — Kelas ${kelas}`
                                : `Leger Rekapitulasi Nilai Siswa Kelas ${kelas}`}
                </h2>
                <p className="text-xs text-slate-700 mt-0.5">
                    Semester {semester} • Tahun Ajaran {tahunAjaran} • KKTP{" "}
                    {selectedMapel && (viewMode === "detail" || viewMode === "deskripsi") ? activeMapelKkm : KKM}
                </p>
            </div>

            <div className="no-print">
                <PageHeader
                    eyebrow="Leger & Rekap Nilai"
                    title={`Rekapitulasi Nilai Kelas ${kelas}`}
                    description={`Ringkasan capaian nilai berbobot Kurikulum Merdeka per semester dan mata pelajaran • KKTP ${activeMapelKkm}`}
                    badge={
                        <div className="flex flex-wrap items-center gap-1.5">
                            <StatusBadge tone="brand" size="sm">
                                Formatif {activeWeights.bobotFormatif}% • STS {activeWeights.bobotSts}% • SAS {activeWeights.bobotSas}%
                            </StatusBadge>
                            {selectedMapel && (viewMode === "detail" || viewMode === "deskripsi") && (
                                <StatusBadge tone="info" size="sm">
                                    KKTP {getMapelDisplayName(kelas, selectedMapel)}: {activeMapelKkm}
                                </StatusBadge>
                            )}
                        </div>
                    }
                    actions={
                        <div className="flex flex-wrap items-center gap-2">
                            <Button
                                variant="outline"
                                onClick={() => window.print()}
                                disabled={loading || recap.length === 0 || ((viewMode === "detail" || viewMode === "deskripsi") && !selectedMapel)}
                                icon={
                                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                        <polyline points="6 9 6 2 18 2 18 9" />
                                        <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
                                        <rect x="6" y="14" width="12" height="8" />
                                    </svg>
                                }
                            >
                                Cetak Leger
                            </Button>
                            {viewMode === "summary" && (
                                <Button
                                    variant="primary"
                                    onClick={handleExportLeger}
                                    loading={exportingLeger}
                                    disabled={loading || recap.length === 0}
                                    title="Download Leger Nilai resmi + Sheet Deskripsi Rapor (Kurmer)"
                                    icon={
                                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                                        </svg>
                                    }
                                >
                                    Leger Resmi
                                </Button>
                            )}
                            <Button
                                variant="success"
                                onClick={
                                    viewMode === "summary"
                                        ? handleExportSummary
                                        : viewMode === "detail"
                                            ? handleExportDetail
                                            : handleExportDeskripsi
                                }
                                disabled={loading || recap.length === 0 || ((viewMode === "detail" || viewMode === "deskripsi") && !selectedMapel)}
                                icon={
                                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4" />
                                        <polyline points="7 10 12 15 17 10" />
                                        <line x1="12" y1="15" x2="12" y2="3" />
                                    </svg>
                                }
                            >
                                Export Excel
                            </Button>
                        </div>
                    }
                />
            </div>

            {/* Filter Toolbar */}
            <div className="surface-card p-4 flex flex-wrap items-center justify-between gap-3 no-print">
                <div className="flex flex-wrap items-center gap-2.5">
                    <SelectKelas
                        value={kelas}
                        onChange={(k) => {
                            setKelas(k)
                            setSelectedMapel("")
                        }}
                        disabled={!canSelectKelas}
                        label=""
                    />

                    <select
                        aria-label="Tahun ajaran"
                        value={tahunAjaran}
                        onChange={(e) => setTahunAjaran(e.target.value)}
                        className="input-field !w-auto h-[38px] font-mono tabular-nums font-medium cursor-pointer"
                    >
                        {yearOptions.map((y) => (
                            <option key={y} value={y}>
                                TP {y}
                            </option>
                        ))}
                    </select>

                    <select
                        aria-label="Semester"
                        value={semester}
                        onChange={(e) => setSemester(Number(e.target.value))}
                        className="input-field !w-auto h-[38px] font-medium cursor-pointer"
                    >
                        <option value={1}>Semester 1</option>
                        <option value={2}>Semester 2</option>
                    </select>

                    {(viewMode === "detail" || viewMode === "deskripsi") && meta && (
                        <select
                            aria-label="Pilih mata pelajaran"
                            value={selectedMapel}
                            onChange={(e) => setSelectedMapel(e.target.value)}
                            className="input-field !w-auto min-w-[170px] h-[38px] font-medium cursor-pointer"
                        >
                            <option value="">-- Pilih Mapel --</option>
                            {meta.mapelList.map((m) => (
                                <option key={m} value={m}>
                                    {getMapelDisplayName(kelas, m)}
                                </option>
                            ))}
                        </select>
                    )}
                </div>

                {/* View Mode Switcher */}
                <div
                    role="tablist"
                    aria-label="Mode tampilan rekap nilai"
                    className="inline-flex flex-wrap rounded-[10px] border border-[var(--border-strong)] bg-white p-0.5 shadow-2xs"
                >
                    <button
                        type="button"
                        role="tab"
                        aria-selected={viewMode === "summary"}
                        onClick={() => {
                            setViewMode("summary")
                            setSelectedMapel("")
                        }}
                        className={`px-3 py-1.5 rounded-[8px] text-xs font-semibold transition-colors cursor-pointer ${
                            viewMode === "summary"
                                ? "bg-[var(--brand-primary)] text-white shadow-2xs"
                                : "text-[var(--ink-secondary)] hover:bg-slate-100"
                        }`}
                    >
                        Ringkasan Leger
                    </button>
                    <button
                        type="button"
                        role="tab"
                        aria-selected={viewMode === "detail"}
                        onClick={() => setViewMode("detail")}
                        className={`px-3 py-1.5 rounded-[8px] text-xs font-semibold transition-colors cursor-pointer ${
                            viewMode === "detail"
                                ? "bg-[var(--brand-primary)] text-white shadow-2xs"
                                : "text-[var(--ink-secondary)] hover:bg-slate-100"
                        }`}
                    >
                        Rincian Per Mapel
                    </button>
                    <button
                        type="button"
                        role="tab"
                        aria-selected={viewMode === "deskripsi"}
                        onClick={() => {
                            setViewMode("deskripsi")
                            if (!selectedMapel && meta?.mapelList && meta.mapelList.length > 0) {
                                setSelectedMapel(meta.mapelList[0])
                            }
                        }}
                        className={`px-3 py-1.5 rounded-[8px] text-xs font-semibold transition-colors cursor-pointer ${
                            viewMode === "deskripsi"
                                ? "bg-[var(--brand-primary)] text-white shadow-2xs"
                                : "text-[var(--ink-secondary)] hover:bg-slate-100"
                        }`}
                    >
                        Deskripsi Rapor
                    </button>
                </div>
            </div>

            {/* KPI Summary Cards */}
            {loading ? (
                <StatCardSkeleton count={4} />
            ) : (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 no-print">
                    <StatCard
                        label="Total Siswa"
                        value={summaryStats.totalSiswa}
                        hint={`${summaryStats.gradedCount} sudah memiliki nilai`}
                        tone="brand"
                        icon={
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
                            </svg>
                        }
                    />
                    <StatCard
                        label="Rata-rata Kelas"
                        value={summaryStats.gradedCount > 0 ? summaryStats.avg : "-"}
                        hint={`KKTP: ${summaryStats.threshold}`}
                        tone={
                            summaryStats.gradedCount === 0
                                ? "neutral"
                                : summaryStats.avg >= summaryStats.threshold
                                    ? "success"
                                    : "warning"
                        }
                        icon={
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                            </svg>
                        }
                    />
                    <StatCard
                        label="Tuntas KKTP"
                        value={summaryStats.tuntas}
                        hint={`Rata-rata ≥ ${summaryStats.threshold}`}
                        tone="success"
                        icon={
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                            </svg>
                        }
                    />
                    <StatCard
                        label="Perlu Remedial"
                        value={summaryStats.remedial}
                        hint={`Rata-rata < ${summaryStats.threshold}`}
                        tone={summaryStats.remedial > 0 ? "danger" : "neutral"}
                        icon={
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
                            </svg>
                        }
                    />
                </div>
            )}

            {/* Summary View */}
            {viewMode === "summary" && (
                <SectionCard
                    title={`Leger Ringkasan Nilai — Kelas ${kelas} (Semester ${semester})`}
                    description={`Tahun Ajaran ${tahunAjaran} • Arahkan kursor pada singkatan mapel untuk nama lengkap`}
                    footer={
                        <div className="space-y-2.5 text-xs text-[var(--ink-muted)]">
                            <div className="flex flex-wrap items-center gap-4">
                                <span>
                                    KKM: <strong className="font-mono text-[var(--ink-primary)]">{KKM}</strong>
                                </span>
                                <StatusBadge tone="success" size="xs" dot>
                                    ≥ {KKM} (Tuntas)
                                </StatusBadge>
                                <StatusBadge tone="danger" size="xs" dot>
                                    &lt; {KKM} (Remedial)
                                </StatusBadge>
                            </div>
                            {meta && meta.mapelList.length > 0 && (
                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-2 border-t border-[var(--border-subtle)] text-[11px]">
                                    <span className="font-semibold text-[var(--ink-secondary)]">Keterangan Mapel:</span>
                                    {meta.mapelList.map((m) => {
                                        const full = getMapelDisplayName(kelas, m)
                                        const short = getMapelShortLabel(m, full)
                                        return (
                                            <span key={m} className="inline-flex items-center gap-1">
                                                <strong className="font-mono text-[var(--ink-primary)]">{short}</strong>
                                                <span>= {full}</span>
                                            </span>
                                        )
                                    })}
                                </div>
                            )}
                        </div>
                    }
                    noPadding
                >
                    {loading ? (
                        <div className="p-4">
                            <TableSkeleton rows={8} cols={7} />
                        </div>
                    ) : recap.length === 0 ? (
                        <EmptyState
                            title="Belum ada data nilai"
                            description="Data rekap nilai akan tampil otomatis setelah guru menginput nilai pada kelas dan semester ini."
                        />
                    ) : (
                        <div className="overflow-x-auto max-h-[66vh] print-expand">
                            <table className="table-ledger">
                                <thead>
                                    <tr>
                                        <th className="w-12 text-center">No</th>
                                        <th className="w-24">NIS</th>
                                        <th className="sticky left-0 z-20 bg-slate-50 min-w-[180px] shadow-[2px_0_4px_-2px_rgba(15,23,42,0.08)] print:static print:shadow-none">
                                            Nama Siswa
                                        </th>
                                        {meta?.mapelList.map((m) => {
                                            const label = getMapelDisplayName(kelas, m)
                                            const shortLabel = getMapelShortLabel(m, label)
                                            return (
                                                <th
                                                    key={m}
                                                    className="text-center min-w-[60px] font-mono"
                                                    title={label}
                                                >
                                                    {shortLabel}
                                                </th>
                                            )
                                        })}
                                        <th className="text-center w-20 bg-slate-100/90">Rata²</th>
                                        <th className="text-center w-28">Status</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {recap.map((s, i) => {
                                        const hasGrades = Object.keys(s.mapelAverages).length > 0
                                        return (
                                            <tr key={s.id} className="group">
                                                <td className="text-center font-mono tabular-nums text-[var(--ink-muted)]">
                                                    {i + 1}
                                                </td>
                                                <td className="font-mono tabular-nums text-xs text-[var(--ink-secondary)]">
                                                    {s.nis}
                                                </td>
                                                <td className="sticky left-0 z-[5] bg-white group-hover:bg-[#f8fafc] transition-colors font-semibold text-[var(--ink-primary)] whitespace-nowrap shadow-[2px_0_4px_-2px_rgba(15,23,42,0.06)] print:static print:shadow-none">
                                                    {s.nama}
                                                </td>
                                                {meta?.mapelList.map((m) => {
                                                    const val = s.mapelAverages[m]
                                                    const mapelKkm = getEffectiveKkm(m)
                                                    return (
                                                        <td
                                                            key={m}
                                                            title={`KKTP ${getMapelDisplayName(kelas, m)}: ${mapelKkm}`}
                                                            className={`text-center font-mono font-bold tabular-nums ${
                                                                val !== undefined
                                                                    ? val >= mapelKkm
                                                                        ? "text-teal-700"
                                                                        : "text-rose-600"
                                                                    : "text-slate-300 font-normal"
                                                            }`}
                                                        >
                                                            {val !== undefined ? val : "—"}
                                                        </td>
                                                    )
                                                })}
                                                <td className="text-center font-mono font-bold tabular-nums text-[var(--ink-primary)] bg-slate-50/80">
                                                    {hasGrades ? s.overallAverage : "—"}
                                                </td>
                                                <td className="text-center">
                                                    {hasGrades ? (
                                                        <StatusBadge
                                                            tone={s.overallAverage >= KKM ? "success" : "danger"}
                                                            size="xs"
                                                            dot
                                                        >
                                                            {s.overallAverage >= KKM ? "Tuntas" : "Remedial"}
                                                        </StatusBadge>
                                                    ) : (
                                                        <span className="text-xs text-slate-300">—</span>
                                                    )}
                                                </td>
                                            </tr>
                                        )
                                    })}
                                </tbody>
                            </table>
                        </div>
                    )}
                </SectionCard>
            )}

            {/* Detail View (Per Mapel) */}
            {viewMode === "detail" && (
                <SectionCard
                    title={
                        selectedMapel
                            ? `Rincian Nilai — ${getMapelDisplayName(kelas, selectedMapel)}`
                            : "Rincian Nilai Per Mata Pelajaran"
                    }
                    description={`Kelas ${kelas} • Semester ${semester} • Tahun Ajaran ${tahunAjaran}${selectedMapel ? ` • KKTP ${activeMapelKkm}` : ""}`}
                    actions={
                        selectedMapel ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                                <StatusBadge tone="brand" size="sm">
                                    KKTP {activeMapelKkm}
                                </StatusBadge>
                                <StatusBadge tone="neutral" size="sm">
                                    Bobot {activeWeights.bobotFormatif}/{activeWeights.bobotSts}/{activeWeights.bobotSas}
                                </StatusBadge>
                            </div>
                        ) : undefined
                    }
                    noPadding
                >
                    {!selectedMapel ? (
                        <EmptyState
                            title="Pilih Mata Pelajaran"
                            description="Pilih salah satu mata pelajaran pada dropdown di atas untuk melihat rincian UH1–UH3 (SLM), STS/UTS, dan SAS/UAS."
                        />
                    ) : loading ? (
                        <div className="p-4">
                            <TableSkeleton rows={8} cols={(meta?.jenisNilaiList.length || 5) + 5} />
                        </div>
                    ) : recap.length === 0 ? (
                        <EmptyState
                            title="Belum ada data nilai"
                            description="Belum ada catatan nilai untuk mata pelajaran ini."
                        />
                    ) : (
                        <div className="overflow-x-auto max-h-[66vh] print-expand">
                            <table className="table-ledger">
                                <thead>
                                    <tr>
                                        <th className="w-12 text-center">No</th>
                                        <th className="w-24">NIS</th>
                                        <th className="sticky left-0 z-20 bg-slate-50 min-w-[180px] shadow-[2px_0_4px_-2px_rgba(15,23,42,0.08)] print:static print:shadow-none">
                                            Nama Siswa
                                        </th>
                                        {meta?.jenisNilaiList.map((j) => (
                                            <th
                                                key={j}
                                                className="text-center min-w-[84px]"
                                                title={JENIS_NILAI_KURMER_LABELS[j] || j}
                                            >
                                                {JENIS_NILAI_KURMER_LABELS[j] || j}
                                            </th>
                                        ))}
                                        <th className="text-center w-20 bg-slate-100/90">Nilai Akhir</th>
                                        <th className="text-center w-28">Status</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {recap.map((s, i) => {
                                        const mapelNilai = s.nilaiByMapel[selectedMapel] || {}
                                        const avg = s.mapelAverages[selectedMapel]
                                        return (
                                            <tr key={s.id} className="group">
                                                <td className="text-center font-mono tabular-nums text-[var(--ink-muted)]">
                                                    {i + 1}
                                                </td>
                                                <td className="font-mono tabular-nums text-xs text-[var(--ink-secondary)]">
                                                    {s.nis}
                                                </td>
                                                <td className="sticky left-0 z-[5] bg-white group-hover:bg-[#f8fafc] transition-colors font-semibold text-[var(--ink-primary)] whitespace-nowrap shadow-[2px_0_4px_-2px_rgba(15,23,42,0.06)] print:static print:shadow-none">
                                                    {s.nama}
                                                </td>
                                                {meta?.jenisNilaiList.map((j) => {
                                                    const val = mapelNilai[j]
                                                    return (
                                                        <td
                                                            key={j}
                                                            className={`text-center font-mono font-bold tabular-nums ${
                                                                val !== undefined
                                                                    ? val >= activeMapelKkm
                                                                        ? "text-teal-700"
                                                                        : "text-rose-600"
                                                                    : "text-slate-300 font-normal"
                                                            }`}
                                                        >
                                                            {val !== undefined ? val : "—"}
                                                        </td>
                                                    )
                                                })}
                                                <td className="text-center font-mono font-bold tabular-nums text-[var(--ink-primary)] bg-slate-50/80">
                                                    {avg !== undefined ? avg : "—"}
                                                </td>
                                                <td className="text-center">
                                                    {avg !== undefined ? (
                                                        <StatusBadge
                                                            tone={avg >= activeMapelKkm ? "success" : "danger"}
                                                            size="xs"
                                                            dot
                                                        >
                                                            {avg >= activeMapelKkm ? "Tuntas" : "Remedial"}
                                                        </StatusBadge>
                                                    ) : (
                                                        <span className="text-xs text-slate-300">—</span>
                                                    )}
                                                </td>
                                            </tr>
                                        )
                                    })}
                                </tbody>
                            </table>
                        </div>
                    )}
                </SectionCard>
            )}

            {/* Deskripsi Rapor View (Kurikulum Merdeka e-Rapor Dapodik) */}
            {viewMode === "deskripsi" && (
                <SectionCard
                    title={
                        selectedMapel
                            ? `Deskripsi Rapor (Kurmer) — ${getMapelDisplayName(kelas, selectedMapel)}`
                            : "Deskripsi Capaian Kompetensi Rapor (Kurikulum Merdeka)"
                    }
                    description={`Kelas ${kelas} • Semester ${semester} • Tahun Ajaran ${tahunAjaran} • Klik Salin untuk tempel langsung ke e-Rapor Dapodik`}
                    actions={
                        selectedMapel ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                                <StatusBadge tone="brand" size="sm">
                                    KKTP {activeMapelKkm}
                                </StatusBadge>
                                <StatusBadge
                                    tone={(meta?.tpByMapel?.[selectedMapel]?.length || 0) > 0 ? "success" : "warning"}
                                    size="sm"
                                >
                                    {meta?.tpByMapel?.[selectedMapel]?.length || 0} TP Terdaftar
                                </StatusBadge>
                            </div>
                        ) : undefined
                    }
                    noPadding
                >
                    {!selectedMapel ? (
                        <EmptyState
                            title="Pilih Mata Pelajaran"
                            description="Pilih mata pelajaran pada dropdown di atas untuk melihat narasi deskripsi capaian kompetensi Rapor Kurikulum Merdeka."
                        />
                    ) : loading ? (
                        <div className="p-4">
                            <TableSkeleton rows={8} cols={5} />
                        </div>
                    ) : recap.length === 0 ? (
                        <EmptyState
                            title="Belum ada data siswa"
                            description="Belum ada siswa pada kelas dan tahun ajaran ini."
                        />
                    ) : (
                        <div className="overflow-x-auto max-h-[66vh] print-expand">
                            <table className="table-ledger">
                                <thead>
                                    <tr>
                                        <th className="w-12 text-center">No</th>
                                        <th className="w-24">NIS</th>
                                        <th className="min-w-[180px]">Nama Siswa</th>
                                        <th className="text-center w-24">Nilai Akhir</th>
                                        <th className="min-w-[340px]">Deskripsi Capaian Kompetensi (e-Rapor)</th>
                                        <th className="text-center w-24 no-print">Aksi</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {recap.map((s, i) => {
                                        const avg = s.mapelAverages[selectedMapel]
                                        const desc = s.deskripsiByMapel?.[selectedMapel] || "-"
                                        const hasDesc = desc !== "-"
                                        const isCopied = copiedSiswaId === s.id
                                        return (
                                            <tr key={s.id}>
                                                <td className="text-center font-mono tabular-nums text-[var(--ink-muted)]">
                                                    {i + 1}
                                                </td>
                                                <td className="font-mono tabular-nums text-xs text-[var(--ink-secondary)]">
                                                    {s.nis}
                                                </td>
                                                <td className="font-semibold text-[var(--ink-primary)] whitespace-nowrap">
                                                    {s.nama}
                                                </td>
                                                <td className="text-center">
                                                    {avg !== undefined ? (
                                                        <div className="inline-flex flex-col items-center gap-0.5">
                                                            <span
                                                                className={`font-mono font-bold tabular-nums text-sm ${
                                                                    avg >= activeMapelKkm ? "text-teal-700" : "text-rose-600"
                                                                }`}
                                                            >
                                                                {avg}
                                                            </span>
                                                            <StatusBadge
                                                                tone={avg >= activeMapelKkm ? "success" : "danger"}
                                                                size="xs"
                                                            >
                                                                {avg >= activeMapelKkm ? "Tuntas" : "Remedial"}
                                                            </StatusBadge>
                                                        </div>
                                                    ) : (
                                                        <span className="text-xs text-slate-300">—</span>
                                                    )}
                                                </td>
                                                <td className="text-xs text-[var(--ink-secondary)] leading-relaxed whitespace-normal">
                                                    {hasDesc ? (
                                                        desc
                                                    ) : (
                                                        <span className="text-slate-400 italic">
                                                            Belum ada nilai untuk mata pelajaran ini.
                                                        </span>
                                                    )}
                                                </td>
                                                <td className="text-center no-print">
                                                    <button
                                                        type="button"
                                                        disabled={!hasDesc}
                                                        onClick={() => handleCopyDeskripsi(s.id, s.nama, desc)}
                                                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                                                            isCopied
                                                                ? "bg-teal-50 text-teal-800 border border-teal-200"
                                                                : "bg-slate-100 text-[var(--ink-secondary)] hover:bg-[var(--brand-soft)] hover:text-[var(--brand-primary)]"
                                                        }`}
                                                    >
                                                        {isCopied ? "Tersalin ✓" : "Salin"}
                                                    </button>
                                                </td>
                                            </tr>
                                        )
                                    })}
                                </tbody>
                            </table>
                        </div>
                    )}
                </SectionCard>
            )}

            {/* Print-Only Signature Block */}
            <div className="hidden print:grid grid-cols-2 gap-12 mt-8 pt-4 text-xs text-slate-900 break-inside-avoid">
                <div className="text-center">
                    <p>Mengetahui,</p>
                    <p>Kepala Sekolah</p>
                    <div className="h-16" />
                    <p className="font-bold underline">
                        {schoolSettings.kepalaSekolah || "........................................"}
                    </p>
                    <p>NIP. {schoolSettings.nipKepsek || "-"}</p>
                </div>
                <div className="text-center">
                    <p>
                        {schoolSettings.kabupaten || "Purwakarta"}, {todayPrintDate}
                    </p>
                    <p>Wali Kelas {kelas}</p>
                    <div className="h-16" />
                    <p className="font-bold underline">
                        {waliInfo?.nama || "........................................"}
                    </p>
                    <p>NIP. {waliInfo?.nip || "-"}</p>
                </div>
            </div>
        </div>
    )
}
