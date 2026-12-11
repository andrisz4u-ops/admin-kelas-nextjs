"use client"

import { useState, useEffect, useCallback, useMemo, useRef } from "react"
import { useSession } from "next-auth/react"
import toast from "react-hot-toast"
import { exportJsonToExcel, exportLegerNilaiToExcel } from "@/lib/browserExcel"
import { getAcademicYearOptions } from "@/lib/academicYear"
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
    overallAverage: number
}

interface RekapMeta {
    kelas: number
    semester: number
    mapelList: string[]
    jenisNilaiList: string[]
    selectedMapel: string
}

export default function RekapNilaiPage() {
    const { data: session } = useSession()
    const { settings: schoolSettings, getMapelDisplayName } = useSchoolSettings()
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
    const [viewMode, setViewMode] = useState<"summary" | "detail">("summary")
    const initializedSettingsRef = useRef(false)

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
        for (const s of recap) {
            if (viewMode === "detail" && selectedMapel) {
                const avg = s.mapelAverages[selectedMapel]
                if (avg !== undefined) {
                    gradedCount++
                    sum += avg
                    if (avg >= KKM) tuntas++
                    else remedial++
                }
            } else {
                const hasGrades = Object.keys(s.mapelAverages).length > 0
                if (hasGrades) {
                    gradedCount++
                    sum += s.overallAverage
                    if (s.overallAverage >= KKM) tuntas++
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
        }
    }, [recap, viewMode, selectedMapel, KKM])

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
                row[m] = s.mapelAverages[m] ?? "-"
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
                mapelList: (meta?.mapelList || []).map((code) => ({
                    code,
                    label: getMapelDisplayName(kelas, code),
                })),
                rows: recap,
            })
            toast.success("Leger Nilai resmi berhasil diunduh!")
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

    return (
        <div className="space-y-6">
            <PageHeader
                eyebrow="Leger & Rekap Nilai"
                title={`Rekapitulasi Nilai Kelas ${kelas}`}
                description={`Ringkasan capaian nilai per semester dan mata pelajaran • KKM ${KKM}`}
                actions={
                    <div className="flex flex-wrap items-center gap-2">
                        {viewMode === "summary" && (
                            <Button
                                variant="primary"
                                onClick={handleExportLeger}
                                loading={exportingLeger}
                                disabled={loading || recap.length === 0}
                                title="Download Leger Nilai resmi dengan Kop Surat, Peringkat & Tanda Tangan"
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
                            onClick={viewMode === "summary" ? handleExportSummary : handleExportDetail}
                            disabled={loading || recap.length === 0 || (viewMode === "detail" && !selectedMapel)}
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

            {/* Filter Toolbar */}
            <div className="surface-card p-4 flex flex-wrap items-center justify-between gap-3">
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

                    {viewMode === "detail" && meta && (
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
                <div className="inline-flex rounded-[10px] border border-[var(--border-strong)] bg-white p-0.5 shadow-2xs">
                    <button
                        type="button"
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
                        onClick={() => setViewMode("detail")}
                        className={`px-3 py-1.5 rounded-[8px] text-xs font-semibold transition-colors cursor-pointer ${
                            viewMode === "detail"
                                ? "bg-[var(--brand-primary)] text-white shadow-2xs"
                                : "text-[var(--ink-secondary)] hover:bg-slate-100"
                        }`}
                    >
                        Rincian Per Mapel
                    </button>
                </div>
            </div>

            {/* KPI Summary Cards */}
            {loading ? (
                <StatCardSkeleton count={4} />
            ) : (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                    <StatCard
                        label="Total Siswa"
                        value={summaryStats.totalSiswa}
                        hint={`${summaryStats.gradedCount} sudah memiliki nilai`}
                        tone="brand"
                    />
                    <StatCard
                        label="Rata-rata Kelas"
                        value={summaryStats.gradedCount > 0 ? summaryStats.avg : "-"}
                        hint={`KKM Sekolah: ${KKM}`}
                        tone={
                            summaryStats.gradedCount === 0
                                ? "neutral"
                                : summaryStats.avg >= KKM
                                    ? "success"
                                    : "warning"
                        }
                    />
                    <StatCard
                        label="Tuntas KKM"
                        value={summaryStats.tuntas}
                        hint={`Rata-rata ≥ ${KKM}`}
                        tone="success"
                    />
                    <StatCard
                        label="Perlu Remedial"
                        value={summaryStats.remedial}
                        hint={`Rata-rata < ${KKM}`}
                        tone={summaryStats.remedial > 0 ? "danger" : "neutral"}
                    />
                </div>
            )}

            {/* Summary View */}
            {viewMode === "summary" && (
                <SectionCard
                    title={`Leger Ringkasan Nilai — Kelas ${kelas} (Semester ${semester})`}
                    description={`Tahun Ajaran ${tahunAjaran} • Arahkan kursor pada singkatan mapel untuk nama lengkap`}
                    footer={
                        <div className="flex flex-wrap items-center gap-4 text-xs text-[var(--ink-muted)]">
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
                        <div className="overflow-x-auto max-h-[66vh]">
                            <table className="table-ledger">
                                <thead>
                                    <tr>
                                        <th className="w-12 text-center">No</th>
                                        <th className="w-24">NIS</th>
                                        <th className="min-w-[180px]">Nama Siswa</th>
                                        {meta?.mapelList.map((m) => {
                                            const label = getMapelDisplayName(kelas, m)
                                            return (
                                                <th
                                                    key={m}
                                                    className="text-center min-w-[68px]"
                                                    title={label}
                                                >
                                                    {label.length > 7 ? `${label.slice(0, 5)}..` : label}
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
                                                {meta?.mapelList.map((m) => {
                                                    const val = s.mapelAverages[m]
                                                    return (
                                                        <td
                                                            key={m}
                                                            className={`text-center font-mono font-bold tabular-nums ${
                                                                val !== undefined
                                                                    ? val >= KKM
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
                    description={`Kelas ${kelas} • Semester ${semester} • Tahun Ajaran ${tahunAjaran}`}
                    noPadding
                >
                    {!selectedMapel ? (
                        <EmptyState
                            title="Pilih Mata Pelajaran"
                            description="Pilih salah satu mata pelajaran pada dropdown di atas untuk melihat rincian UH1–UH3, UTS, dan UAS."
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
                        <div className="overflow-x-auto max-h-[66vh]">
                            <table className="table-ledger">
                                <thead>
                                    <tr>
                                        <th className="w-12 text-center">No</th>
                                        <th className="w-24">NIS</th>
                                        <th className="min-w-[180px]">Nama Siswa</th>
                                        {meta?.jenisNilaiList.map((j) => (
                                            <th key={j} className="text-center w-16">
                                                {j}
                                            </th>
                                        ))}
                                        <th className="text-center w-20 bg-slate-100/90">Rata²</th>
                                        <th className="text-center w-28">Status</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {recap.map((s, i) => {
                                        const mapelNilai = s.nilaiByMapel[selectedMapel] || {}
                                        const avg = s.mapelAverages[selectedMapel]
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
                                                {meta?.jenisNilaiList.map((j) => {
                                                    const val = mapelNilai[j]
                                                    return (
                                                        <td
                                                            key={j}
                                                            className={`text-center font-mono font-bold tabular-nums ${
                                                                val !== undefined
                                                                    ? val >= KKM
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
                                                            tone={avg >= KKM ? "success" : "danger"}
                                                            size="xs"
                                                            dot
                                                        >
                                                            {avg >= KKM ? "Tuntas" : "Remedial"}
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
        </div>
    )
}
