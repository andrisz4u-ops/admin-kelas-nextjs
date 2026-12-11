"use client"

import { useState, useEffect, useCallback, useMemo, useRef } from "react"
import { useSession } from "next-auth/react"
import toast from "react-hot-toast"
import {
    getMapelByKelas,
    getAllMapelByKelas,
    isExclusiveMapel,
    getMapelForGuruMapel,
} from "@/lib/mapelConfig"
import { getAcademicYearOptions } from "@/lib/academicYear"
import { useSchoolSettings } from "@/components/SchoolSettingsProvider"
import {
    PageHeader,
    StatCard,
    SectionCard,
    StatusBadge,
    Button,
    Modal,
    SelectKelas,
    EmptyState,
    TableSkeleton,
    StatCardSkeleton,
} from "@/components/ui"

interface NilaiAuditEntry {
    id: string
    mapel: string
    jenisNilai: string
    semester: number
    nilaiLama: number | null
    nilaiBaru: number
    action: string
    createdAt: string
    user: { name: string; role: string }
    siswa: { nama: string; nis: string }
}

interface Siswa {
    id: string
    nis: string
    nama: string
}

interface NilaiDraftMap {
    [studentId: string]: string
}

const JENIS_NILAI_LIST = ["UH1", "UH2", "UH3", "UTS", "UAS"]

function parseNilaiValue(raw: string | undefined): number | null {
    if (raw === undefined || raw.trim() === "") return null
    const parsed = parseFloat(raw)
    if (Number.isNaN(parsed) || parsed < 0 || parsed > 100) return null
    return Math.round(parsed * 10) / 10
}

export default function NilaiPage() {
    const { data: session } = useSession()
    const { settings: schoolSettings, getMapelDisplayName } = useSchoolSettings()
    const KKM = schoolSettings.kkm || 70
    const isAdmin = session?.user?.role === "admin"
    const isGuruMapel = session?.user?.role === "guru_mapel"
    const isPengawas = session?.user?.role === "pengawas"
    const isKepsek = session?.user?.role === "kepsek"
    const canSelectKelas = isAdmin || isGuruMapel || isPengawas || isKepsek
    const isReadOnly = isPengawas || isKepsek
    const userKelas = session?.user?.kelas
    const userMapelDiampu = session?.user?.mapelDiampu

    const [siswa, setSiswa] = useState<Siswa[]>([])
    const [nilaiDraft, setNilaiDraft] = useState<NilaiDraftMap>({})
    const [savedNilaiMap, setSavedNilaiMap] = useState<Record<string, number>>({})
    const [initialNilaiIds, setInitialNilaiIds] = useState<Set<string>>(new Set())
    const [loading, setLoading] = useState(false)
    const [saving, setSaving] = useState(false)
    const [kelas, setKelas] = useState(userKelas || 1)
    const [semester, setSemester] = useState(1)
    const [tahunAjaran, setTahunAjaran] = useState(schoolSettings.tahunAjaran || "2026/2027")
    const [mapel, setMapel] = useState("")
    const [jenisNilai, setJenisNilai] = useState("")
    const [showHistoryModal, setShowHistoryModal] = useState(false)
    const [historyLogs, setHistoryLogs] = useState<NilaiAuditEntry[]>([])
    const [historyLoading, setHistoryLoading] = useState(false)
    const initializedSettingsRef = useRef(false)

    const yearOptions = useMemo(() => getAcademicYearOptions(tahunAjaran), [tahunAjaran])

    // Get subjects for current class, filtered by role
    const mapelList = useMemo(() => {
        if (isGuruMapel && userMapelDiampu) {
            return getMapelForGuruMapel(userMapelDiampu)
        }
        if (isAdmin || isPengawas || isKepsek) {
            return getAllMapelByKelas(kelas)
        }
        return getMapelByKelas(kelas).filter((m) => !isExclusiveMapel(m))
    }, [kelas, isAdmin, isPengawas, isKepsek, isGuruMapel, userMapelDiampu])

    // Reset mapel bila tidak tersedia di kelas baru (misal Koding & KA saat pindah dari kelas 5/6 ke 1-4)
    useEffect(() => {
        if (mapel && !mapelList.includes(mapel)) {
            setMapel("")
            setNilaiDraft({})
            setSavedNilaiMap({})
            setInitialNilaiIds(new Set())
        }
    }, [mapel, mapelList])

    // Lock kelas untuk guru biasa & load pengaturan semester/TA aktif sekali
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
            if (!mapel || !jenisNilai) {
                setLoading(false)
                return
            }
            try {
                setLoading(true)
                const [siswaRes, nilaiRes] = await Promise.all([
                    fetch(`/api/siswa?kelas=${kelas}`, { signal }),
                    fetch(
                        `/api/nilai?kelas=${kelas}&mapel=${encodeURIComponent(mapel)}&jenisNilai=${encodeURIComponent(jenisNilai)}&semester=${semester}&tahunAjaran=${encodeURIComponent(tahunAjaran)}`,
                        { signal }
                    ),
                ])
                if (signal?.aborted) return
                if (!siswaRes.ok || !nilaiRes.ok) {
                    setSiswa([])
                    setNilaiDraft({})
                    setSavedNilaiMap({})
                    setInitialNilaiIds(new Set())
                    toast.error("Gagal memuat data nilai")
                    return
                }
                const siswaData = await siswaRes.json()
                const nilaiData = await nilaiRes.json()
                if (signal?.aborted) return

                const list: Siswa[] = Array.isArray(siswaData) ? siswaData : []
                const validIds = new Set(list.map((s) => s.id))
                const draft: NilaiDraftMap = {}
                const saved: Record<string, number> = {}
                if (Array.isArray(nilaiData)) {
                    for (const n of nilaiData as { siswaId: string; nilai: number }[]) {
                        if (validIds.has(n.siswaId) && typeof n.nilai === "number" && !Number.isNaN(n.nilai)) {
                            draft[n.siswaId] = String(n.nilai)
                            saved[n.siswaId] = n.nilai
                        }
                    }
                }
                setSiswa(list)
                setNilaiDraft(draft)
                setSavedNilaiMap(saved)
                setInitialNilaiIds(new Set(Object.keys(saved)))
            } catch (err) {
                if (err instanceof DOMException && err.name === "AbortError") return
                toast.error("Gagal memuat data")
            } finally {
                if (!signal?.aborted) setLoading(false)
            }
        },
        [kelas, mapel, jenisNilai, semester, tahunAjaran]
    )

    useEffect(() => {
        if (!mapel || !jenisNilai) return
        const controller = new AbortController()
        fetchData(controller.signal)
        return () => controller.abort()
    }, [fetchData, mapel, jenisNilai])

    const handleNilaiChange = (studentId: string, raw: string) => {
        if (isReadOnly) return
        if (raw === "") {
            setNilaiDraft((prev) => {
                const next = { ...prev }
                delete next[studentId]
                return next
            })
            return
        }
        // Izinkan angka desimal 0-100 maksimal 1 angka belakang koma saat mengetik
        if (!/^\d{0,3}(\.\d{0,1})?$/.test(raw)) return
        const num = parseFloat(raw)
        if (!Number.isNaN(num) && (num < 0 || num > 100)) return
        setNilaiDraft((prev) => ({ ...prev, [studentId]: raw }))
    }

    const stats = useMemo(() => {
        let sum = 0
        let count = 0
        let tuntas = 0
        let remedial = 0
        for (const s of siswa) {
            const val = parseNilaiValue(nilaiDraft[s.id])
            if (val !== null) {
                sum += val
                count++
                if (val >= KKM) tuntas++
                else remedial++
            }
        }
        const avg = count > 0 ? Math.round((sum / count) * 10) / 10 : 0
        return {
            avg,
            count,
            tuntas,
            remedial,
            belum: Math.max(0, siswa.length - count),
        }
    }, [siswa, nilaiDraft, KKM])

    const hasUnsavedChanges = useMemo(() => {
        if (isReadOnly || !mapel || !jenisNilai) return false
        for (const s of siswa) {
            const curr = parseNilaiValue(nilaiDraft[s.id])
            const prev = savedNilaiMap[s.id] ?? null
            if (curr !== prev) return true
        }
        return false
    }, [isReadOnly, mapel, jenisNilai, siswa, nilaiDraft, savedNilaiMap])

    const fetchHistory = async () => {
        setShowHistoryModal(true)
        setHistoryLoading(true)
        try {
            const params = new URLSearchParams({
                kelas: String(kelas),
                tahunAjaran,
                limit: "80",
            })
            if (mapel) params.set("mapel", mapel)
            const res = await fetch(`/api/nilai/history?${params}`)
            if (res.ok) {
                const logs = await res.json()
                setHistoryLogs(Array.isArray(logs) ? logs : [])
            } else {
                toast.error("Gagal memuat riwayat perubahan nilai")
            }
        } catch {
            toast.error("Gagal memuat riwayat perubahan nilai")
        } finally {
            setHistoryLoading(false)
        }
    }

    const handleSave = async () => {
        if (isReadOnly || saving) return
        if (!mapel || !jenisNilai) {
            toast.error("Pilih mata pelajaran dan jenis nilai terlebih dahulu")
            return
        }

        const validIds = new Set(siswa.map((s) => s.id))
        const entries: Array<{
            siswaId: string
            mapel: string
            jenisNilai: string
            nilai: number
            semester: number
            kelas: number
            tahunAjaran: string
        }> = []

        for (const s of siswa) {
            const parsed = parseNilaiValue(nilaiDraft[s.id])
            if (parsed !== null) {
                entries.push({
                    siswaId: s.id,
                    mapel,
                    jenisNilai,
                    nilai: parsed,
                    semester,
                    kelas,
                    tahunAjaran,
                })
            }
        }

        const filledIds = new Set(entries.map((e) => e.siswaId))
        const clearedIds = Array.from(initialNilaiIds).filter(
            (id) => validIds.has(id) && !filledIds.has(id)
        )

        if (entries.length === 0 && clearedIds.length === 0) {
            toast.error("Belum ada nilai yang diisi atau dihapus")
            return
        }

        setSaving(true)
        try {
            let savedOk = true
            if (entries.length > 0) {
                const res = await fetch("/api/nilai", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ entries, semester, kelas, tahunAjaran }),
                })
                if (!res.ok) {
                    savedOk = false
                    const errData = await res.json().catch(() => null)
                    toast.error(errData?.error || "Gagal menyimpan")
                }
            }

            if (savedOk && clearedIds.length > 0) {
                const delRes = await fetch("/api/nilai", {
                    method: "DELETE",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        siswaIds: clearedIds,
                        kelas,
                        tahunAjaran,
                        semester,
                        mapel,
                        jenisNilai,
                    }),
                })
                if (!delRes.ok) {
                    savedOk = false
                    const errData = await delRes.json().catch(() => null)
                    toast.error(errData?.error || "Gagal menghapus nilai yang dikosongkan")
                }
            }

            if (savedOk) {
                const nextSaved: Record<string, number> = {}
                const normalizedDraft: NilaiDraftMap = {}
                entries.forEach((e) => {
                    nextSaved[e.siswaId] = e.nilai
                    normalizedDraft[e.siswaId] = String(e.nilai)
                })
                setSavedNilaiMap(nextSaved)
                setNilaiDraft(normalizedDraft)
                setInitialNilaiIds(new Set(entries.map((e) => e.siswaId)))
                toast.success(
                    clearedIds.length > 0
                        ? `Nilai disimpan (${clearedIds.length} nilai dikosongkan)`
                        : "Nilai berhasil disimpan!"
                )
            }
        } catch {
            toast.error("Terjadi kesalahan")
        } finally {
            setSaving(false)
        }
    }

    const isFilterReady = Boolean(mapel && jenisNilai)

    return (
        <div className="space-y-6">
            <PageHeader
                eyebrow="Penilaian Akademik"
                title={`Input Nilai Kelas ${kelas}`}
                description={
                    isReadOnly
                        ? "Pemantauan hasil penilaian capaian siswa per mata pelajaran"
                        : `Kelola penilaian harian, UTS, dan UAS siswa • KKM ${KKM}`
                }
                badge={
                    <div className="flex flex-wrap items-center gap-1.5">
                        {isReadOnly && (
                            <StatusBadge tone="purple" dot>
                                Mode Supervisi
                            </StatusBadge>
                        )}
                        {isGuruMapel && (
                            <StatusBadge tone="brand" dot>
                                Guru Mapel
                            </StatusBadge>
                        )}
                        {hasUnsavedChanges && (
                            <StatusBadge tone="warning" dot>
                                Perubahan Belum Disimpan
                            </StatusBadge>
                        )}
                    </div>
                }
                actions={
                    <div className="flex flex-wrap items-center gap-2">
                        <Button
                            variant="outline"
                            size="md"
                            onClick={fetchHistory}
                            icon={
                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                                </svg>
                            }
                        >
                            Riwayat Audit
                        </Button>
                        {!isReadOnly && (
                            <Button
                                variant="primary"
                                size="md"
                                onClick={handleSave}
                                loading={saving}
                                disabled={!isFilterReady || loading || siswa.length === 0}
                                icon={
                                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                                    </svg>
                                }
                            >
                                {saving ? "Menyimpan..." : "Simpan Nilai"}
                            </Button>
                        )}
                    </div>
                }
            />

            {/* Filter Toolbar */}
            <div className="surface-card p-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                    <div>
                        <label className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)] mb-1">
                            Kelas
                        </label>
                        <SelectKelas
                            value={kelas}
                            onChange={setKelas}
                            disabled={!canSelectKelas}
                            label=""
                            className="w-full [&>select]:w-full"
                        />
                    </div>

                    <div>
                        <label className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)] mb-1">
                            Tahun Ajaran
                        </label>
                        <select
                            aria-label="Tahun ajaran"
                            value={tahunAjaran}
                            onChange={(e) => setTahunAjaran(e.target.value)}
                            className="input-field h-[38px] font-mono tabular-nums font-medium cursor-pointer"
                        >
                            {yearOptions.map((y) => (
                                <option key={y} value={y}>
                                    TP {y}
                                </option>
                            ))}
                        </select>
                    </div>

                    <div>
                        <label className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)] mb-1">
                            Semester
                        </label>
                        <select
                            aria-label="Semester"
                            value={semester}
                            onChange={(e) => setSemester(Number(e.target.value))}
                            className="input-field h-[38px] font-medium cursor-pointer"
                        >
                            <option value={1}>Semester 1 (Ganjil)</option>
                            <option value={2}>Semester 2 (Genap)</option>
                        </select>
                    </div>

                    <div>
                        <label className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)] mb-1">
                            Mata Pelajaran
                        </label>
                        <select
                            aria-label="Mata pelajaran"
                            value={mapel}
                            onChange={(e) => setMapel(e.target.value)}
                            className="input-field h-[38px] font-medium cursor-pointer"
                        >
                            <option value="">-- Pilih Mapel --</option>
                            {mapelList.map((m) => (
                                <option key={m} value={m}>
                                    {getMapelDisplayName(kelas, m)}
                                </option>
                            ))}
                        </select>
                    </div>

                    <div>
                        <label className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)] mb-1">
                            Jenis Penilaian
                        </label>
                        <select
                            aria-label="Jenis nilai"
                            value={jenisNilai}
                            onChange={(e) => setJenisNilai(e.target.value)}
                            className="input-field h-[38px] font-medium cursor-pointer"
                        >
                            <option value="">-- Jenis Nilai --</option>
                            {JENIS_NILAI_LIST.map((j) => (
                                <option key={j} value={j}>
                                    {j}
                                </option>
                            ))}
                        </select>
                    </div>
                </div>
            </div>

            {/* Summary KPI Cards when filter is ready */}
            {isFilterReady &&
                (loading ? (
                    <StatCardSkeleton count={4} />
                ) : (
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                        <StatCard
                            label="Rata-rata Nilai"
                            value={stats.count > 0 ? stats.avg : "-"}
                            hint={`${stats.count} dari ${siswa.length} siswa terisi`}
                            tone="brand"
                            icon={
                                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                                </svg>
                            }
                        />
                        <StatCard
                            label="Tuntas KKM"
                            value={stats.tuntas}
                            hint={`Nilai ≥ ${KKM}`}
                            tone="success"
                            icon={
                                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                                </svg>
                            }
                        />
                        <StatCard
                            label="Perlu Remedial"
                            value={stats.remedial}
                            hint={`Nilai < ${KKM}`}
                            tone={stats.remedial > 0 ? "danger" : "neutral"}
                            icon={
                                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
                                </svg>
                            }
                        />
                        <StatCard
                            label="Belum Diisi"
                            value={stats.belum}
                            hint={`KKM Sekolah: ${KKM}`}
                            tone={stats.belum > 0 ? "warning" : "success"}
                            icon={
                                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                                </svg>
                            }
                        />
                    </div>
                ))}

            {/* Ledger Table */}
            <SectionCard
                title={
                    isFilterReady
                        ? `${getMapelDisplayName(kelas, mapel)} — ${jenisNilai}`
                        : "Daftar Nilai Siswa"
                }
                description={
                    isFilterReady
                        ? `Kelas ${kelas} • Semester ${semester} • Tahun Ajaran ${tahunAjaran} • KKM ${KKM}`
                        : "Pilih Mata Pelajaran dan Jenis Penilaian pada bilah filter di atas"
                }
                actions={
                    isFilterReady ? (
                        <StatusBadge tone="brand" size="sm">
                            KKM {KKM}
                        </StatusBadge>
                    ) : undefined
                }
                noPadding
            >
                {!isFilterReady ? (
                    <EmptyState
                        title="Pilih Mata Pelajaran dan Jenis Nilai"
                        description="Tentukan mata pelajaran serta kategori penilaian (UH1–UH3, UTS, UAS) untuk menampilkan daftar siswa."
                    />
                ) : loading ? (
                    <div className="p-4">
                        <TableSkeleton rows={8} cols={5} />
                    </div>
                ) : siswa.length === 0 ? (
                    <EmptyState
                        title={`Belum ada siswa di Kelas ${kelas}`}
                        description="Tambahkan data siswa terlebih dahulu sebelum melakukan input penilaian."
                    />
                ) : (
                    <div className="overflow-x-auto max-h-[66vh]">
                        <table className="table-ledger">
                            <thead>
                                <tr>
                                    <th className="w-14 text-center">No</th>
                                    <th className="w-32">NIS</th>
                                    <th>Nama Siswa</th>
                                    <th className="text-center w-36">Nilai (0–100)</th>
                                    <th className="text-center w-40">Ketuntasan</th>
                                </tr>
                            </thead>
                            <tbody>
                                {siswa.map((s, i) => {
                                    const rawVal = nilaiDraft[s.id] ?? ""
                                    const parsed = parseNilaiValue(rawVal)
                                    const hasNilai = parsed !== null
                                    const tuntas = hasNilai && parsed >= KKM
                                    return (
                                        <tr key={s.id}>
                                            <td className="text-center font-mono tabular-nums text-[var(--ink-muted)]">
                                                {i + 1}
                                            </td>
                                            <td className="font-mono tabular-nums text-xs font-medium text-[var(--ink-secondary)]">
                                                {s.nis}
                                            </td>
                                            <td className="font-semibold text-[var(--ink-primary)]">
                                                {s.nama}
                                            </td>
                                            <td className="text-center">
                                                <input
                                                    type="text"
                                                    inputMode="decimal"
                                                    aria-label={`Nilai ${s.nama}`}
                                                    value={rawVal}
                                                    disabled={isReadOnly}
                                                    onChange={(e) => handleNilaiChange(s.id, e.target.value)}
                                                    placeholder="—"
                                                    className={`w-24 px-3 py-1.5 rounded-[8px] text-center font-mono font-bold tabular-nums text-sm outline-none transition-all ${
                                                        isReadOnly
                                                            ? "bg-slate-100 border border-[var(--border-subtle)] text-[var(--ink-secondary)] cursor-default"
                                                            : "bg-white border border-[var(--border-strong)] text-[var(--ink-primary)] focus:border-[var(--brand-primary)] focus:ring-2 focus:ring-[var(--brand-ring)]"
                                                    }`}
                                                />
                                            </td>
                                            <td className="text-center">
                                                {hasNilai ? (
                                                    <StatusBadge tone={tuntas ? "success" : "danger"} dot>
                                                        {tuntas ? "Tuntas" : "Remedial"}
                                                    </StatusBadge>
                                                ) : (
                                                    <span className="text-xs text-[var(--ink-subtle)]">—</span>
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

            {/* Modal Riwayat Audit Perubahan Nilai */}
            <Modal
                isOpen={showHistoryModal}
                onClose={() => setShowHistoryModal(false)}
                title={`Riwayat Perubahan Nilai — Kelas ${kelas}`}
                description={`${mapel ? `Mapel ${getMapelDisplayName(kelas, mapel)}` : "Semua Mapel"} • Tahun Ajaran ${tahunAjaran}`}
                maxWidth="2xl"
            >
                {historyLoading ? (
                    <TableSkeleton rows={5} cols={3} />
                ) : historyLogs.length === 0 ? (
                    <EmptyState
                        compact
                        title="Belum ada riwayat perubahan"
                        description="Log audit akan tercatat otomatis setiap kali nilai dibuat, diubah, atau dihapus."
                    />
                ) : (
                    <div className="divide-y divide-[var(--border-subtle)]">
                        {historyLogs.map((log) => (
                            <div
                                key={log.id}
                                className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm"
                            >
                                <div className="min-w-0">
                                    <p className="font-semibold text-[var(--ink-primary)]">
                                        {log.siswa.nama}{" "}
                                        <span className="text-xs font-normal text-[var(--ink-muted)]">
                                            ({getMapelDisplayName(kelas, log.mapel)} • {log.jenisNilai} • Sem {log.semester})
                                        </span>
                                    </p>
                                    <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                                        Oleh <span className="font-medium text-[var(--ink-secondary)]">{log.user.name}</span> •{" "}
                                        <span className="font-mono tabular-nums">
                                            {new Date(log.createdAt).toLocaleString("id-ID")}
                                        </span>
                                    </p>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                    <StatusBadge
                                        tone={
                                            log.action === "DELETE"
                                                ? "danger"
                                                : log.action === "CREATE"
                                                    ? "success"
                                                    : "info"
                                        }
                                        size="xs"
                                    >
                                        {log.action}
                                    </StatusBadge>
                                    <span className="font-mono text-xs font-bold tabular-nums text-[var(--ink-primary)] bg-slate-100 px-2 py-0.5 rounded-md">
                                        {log.action === "DELETE"
                                            ? `${log.nilaiLama ?? "-"} → dihapus`
                                            : `${log.nilaiLama ?? "-"} → ${log.nilaiBaru}`}
                                    </span>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </Modal>
        </div>
    )
}
