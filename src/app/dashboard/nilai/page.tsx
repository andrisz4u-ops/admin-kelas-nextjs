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
import { useUnsavedChanges } from "@/lib/useUnsavedChanges"
import {
    saveOfflineDraft,
    loadOfflineDraft,
    clearOfflineDraft,
    type OfflineDraftEnvelope,
} from "@/lib/offlineDraft"
import { useSchoolSettings } from "@/components/SchoolSettingsProvider"
import { JENIS_NILAI_KURMER_LABELS } from "@/lib/gradeCalculation"
import { exportJsonToExcel } from "@/lib/browserExcel"
import {
    PageHeader,
    StatCard,
    SectionCard,
    StatusBadge,
    Button,
    Modal,
    ConfirmDialog,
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

interface TujuanPembelajaranItem {
    id: string
    kelas: number
    mapel: string
    semester: number
    kode: string
    deskripsi: string
}

interface NilaiDraftMap {
    [studentId: string]: string
}

const JENIS_NILAI_LIST = ["UH1", "UH2", "UH3", "UTS", "UAS"]

function parseNilaiValue(raw: string | undefined): number | null {
    if (raw === undefined || raw.trim() === "") return null
    const parsed = parseFloat(raw.replace(/,/g, "."))
    if (Number.isNaN(parsed) || parsed < 0 || parsed > 100) return null
    return Math.round(parsed * 10) / 10
}

export default function NilaiPage() {
    const { data: session } = useSession()
    const { settings: schoolSettings, getMapelDisplayName, getMapelKkm } = useSchoolSettings()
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
    const [importing, setImporting] = useState(false)
    const [downloadingTemplate, setDownloadingTemplate] = useState(false)
    const [kelas, setKelas] = useState(userKelas || 1)
    const [semester, setSemester] = useState(1)
    const [tahunAjaran, setTahunAjaran] = useState(schoolSettings.tahunAjaran || "2026/2027")
    const [mapel, setMapel] = useState("")
    const [jenisNilai, setJenisNilai] = useState("")
    const [showHistoryModal, setShowHistoryModal] = useState(false)
    const [historyLogs, setHistoryLogs] = useState<NilaiAuditEntry[]>([])
    const [historyLoading, setHistoryLoading] = useState(false)
    const [isOffline, setIsOffline] = useState(false)
    const [pendingOfflineDraft, setPendingOfflineDraft] = useState<OfflineDraftEnvelope<NilaiDraftMap> | null>(null)

    const draftKey =
        mapel && jenisNilai
            ? `nilai:${kelas}:${tahunAjaran}:${semester}:${mapel}:${jenisNilai}`
            : null

    useEffect(() => {
        if (typeof window === "undefined") return
        setIsOffline(!navigator.onLine)
        const handleOnline = () => setIsOffline(false)
        const handleOffline = () => setIsOffline(true)
        window.addEventListener("online", handleOnline)
        window.addEventListener("offline", handleOffline)
        return () => {
            window.removeEventListener("online", handleOnline)
            window.removeEventListener("offline", handleOffline)
        }
    }, [])

    // Tujuan Pembelajaran (TP) Kurikulum Merdeka modal state
    const [showTpModal, setShowTpModal] = useState(false)
    const [tpList, setTpList] = useState<TujuanPembelajaranItem[]>([])
    const [tpLoading, setTpLoading] = useState(false)
    const [tpSaving, setTpSaving] = useState(false)
    const [tpDeletingId, setTpDeletingId] = useState<string | null>(null)
    const [pendingDeleteTp, setPendingDeleteTp] = useState<TujuanPembelajaranItem | null>(null)
    const [tpKode, setTpKode] = useState("TP-1")
    const [tpDeskripsi, setTpDeskripsi] = useState("")

    const KKM = mapel ? getMapelKkm(kelas, mapel) : schoolSettings.kkm || 70
    const bobotFormatif = schoolSettings.bobotFormatif ?? 60
    const bobotSts = schoolSettings.bobotSts ?? 20
    const bobotSas = schoolSettings.bobotSas ?? 20
    const importInputRef = useRef<HTMLInputElement | null>(null)
    const [pendingFilterChange, setPendingFilterChange] = useState<
        | { type: "kelas"; value: number }
        | { type: "tahunAjaran"; value: string }
        | { type: "semester"; value: number }
        | { type: "mapel"; value: string }
        | { type: "jenisNilai"; value: string }
        | null
    >(null)
    const initializedSettingsRef = useRef(false)
    const inputRefs = useRef<(HTMLInputElement | null)[]>([])
    const handleSaveRef = useRef<() => void>(() => {})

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
                setPendingOfflineDraft(null)
                return
            }
            try {
                setLoading(true)
                const [siswaRes, nilaiRes] = await Promise.all([
                    fetch(`/api/siswa?kelas=${kelas}&tahunAjaran=${encodeURIComponent(tahunAjaran)}`, { signal }),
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

                // Check for a newer local offline draft that differs from loaded server scores
                const key = `nilai:${kelas}:${tahunAjaran}:${semester}:${mapel}:${jenisNilai}`
                const localDraft = loadOfflineDraft<NilaiDraftMap>(key)
                if (localDraft?.payload && typeof localDraft.payload === "object") {
                    const filteredDraft: NilaiDraftMap = {}
                    let differs = false
                    for (const s of list) {
                        const rawVal = localDraft.payload[s.id]
                        if (typeof rawVal === "string" && rawVal !== "") {
                            filteredDraft[s.id] = rawVal
                        }
                        const curr = parseNilaiValue(filteredDraft[s.id])
                        const prev = saved[s.id] ?? null
                        if (curr !== prev) differs = true
                    }
                    setPendingOfflineDraft(
                        differs ? { savedAt: localDraft.savedAt, payload: filteredDraft } : null
                    )
                } else {
                    setPendingOfflineDraft(null)
                }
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
        if (pendingOfflineDraft) setPendingOfflineDraft(null)
        const normalized = raw.replace(/,/g, ".")
        if (normalized === "") {
            setNilaiDraft((prev) => {
                const next = { ...prev }
                delete next[studentId]
                return next
            })
            return
        }
        // Izinkan angka desimal 0-100 maksimal 1 angka belakang koma saat mengetik
        if (!/^\d{0,3}(\.\d{0,1})?$/.test(normalized)) return
        const num = parseFloat(normalized)
        if (!Number.isNaN(num) && (num < 0 || num > 100)) return
        setNilaiDraft((prev) => ({ ...prev, [studentId]: normalized }))
    }

    const handleScoreKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === "Enter" || e.key === "ArrowDown") {
            e.preventDefault()
            const nextInput = inputRefs.current[index + 1]
            if (nextInput) {
                nextInput.focus()
                nextInput.select()
            }
        } else if (e.key === "ArrowUp") {
            e.preventDefault()
            const prevInput = inputRefs.current[index - 1]
            if (prevInput) {
                prevInput.focus()
                prevInput.select()
            }
        }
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

    useUnsavedChanges(hasUnsavedChanges)

    // Auto-save unsaved score edits to localStorage for intermittent/offline networks
    useEffect(() => {
        if (isReadOnly || loading || !draftKey || !hasUnsavedChanges) return
        saveOfflineDraft(draftKey, nilaiDraft)
    }, [isReadOnly, loading, draftKey, hasUnsavedChanges, nilaiDraft])

    const handleRestoreOfflineDraft = () => {
        if (!pendingOfflineDraft) return
        setNilaiDraft(pendingOfflineDraft.payload)
        setPendingOfflineDraft(null)
        toast.success("Draf lokal offline dipulihkan (belum disimpan ke server)")
    }

    const handleDismissOfflineDraft = () => {
        if (draftKey) clearOfflineDraft(draftKey)
        setPendingOfflineDraft(null)
    }

    const requestFilterChange = (
        change:
            | { type: "kelas"; value: number }
            | { type: "tahunAjaran"; value: string }
            | { type: "semester"; value: number }
            | { type: "mapel"; value: string }
            | { type: "jenisNilai"; value: string }
    ) => {
        if (hasUnsavedChanges) {
            setPendingFilterChange(change)
            return
        }
        if (change.type === "kelas") setKelas(change.value)
        else if (change.type === "tahunAjaran") setTahunAjaran(change.value)
        else if (change.type === "semester") setSemester(change.value)
        else if (change.type === "mapel") setMapel(change.value)
        else if (change.type === "jenisNilai") setJenisNilai(change.value)
    }

    const confirmPendingFilterChange = () => {
        if (!pendingFilterChange) return
        if (draftKey) clearOfflineDraft(draftKey)
        setPendingOfflineDraft(null)
        const change = pendingFilterChange
        setPendingFilterChange(null)
        if (change.type === "kelas") setKelas(change.value)
        else if (change.type === "tahunAjaran") setTahunAjaran(change.value)
        else if (change.type === "semester") setSemester(change.value)
        else if (change.type === "mapel") setMapel(change.value)
        else if (change.type === "jenisNilai") setJenisNilai(change.value)
    }

    const discardUnsavedDraft = () => {
        const restored: NilaiDraftMap = {}
        Object.entries(savedNilaiMap).forEach(([id, val]) => {
            restored[id] = String(val)
        })
        setNilaiDraft(restored)
        if (draftKey) clearOfflineDraft(draftKey)
        setPendingOfflineDraft(null)
    }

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

    const fetchTpList = useCallback(async () => {
        if (!mapel) return
        setTpLoading(true)
        try {
            const params = new URLSearchParams({
                kelas: String(kelas),
                mapel,
                semester: String(semester),
            })
            const res = await fetch(`/api/nilai/tp?${params}`, { cache: "no-store" })
            if (res.ok) {
                const data = await res.json()
                const list: TujuanPembelajaranItem[] = Array.isArray(data) ? data : []
                setTpList(list)
                setTpKode(`TP-${list.length + 1}`)
            } else {
                toast.error("Gagal memuat Tujuan Pembelajaran")
            }
        } catch {
            toast.error("Gagal memuat Tujuan Pembelajaran")
        } finally {
            setTpLoading(false)
        }
    }, [kelas, mapel, semester])

    const openTpModal = () => {
        if (!mapel) {
            toast.error("Pilih mata pelajaran terlebih dahulu untuk mengelola TP")
            return
        }
        setTpDeskripsi("")
        setShowTpModal(true)
        fetchTpList()
    }

    const handleSaveTp = async (e: React.FormEvent) => {
        e.preventDefault()
        if (isReadOnly || tpSaving || !mapel) return
        const kode = tpKode.trim()
        const deskripsi = tpDeskripsi.trim()
        if (!kode || kode.length > 20) {
            toast.error("Kode TP wajib diisi (maks 20 karakter, contoh: TP-1)")
            return
        }
        if (deskripsi.length < 5 || deskripsi.length > 500) {
            toast.error("Deskripsi TP minimal 5 dan maksimal 500 karakter")
            return
        }
        setTpSaving(true)
        try {
            const res = await fetch("/api/nilai/tp", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ kelas, mapel, semester, kode, deskripsi }),
            })
            const data = await res.json().catch(() => ({}))
            if (res.ok) {
                toast.success(`Tujuan Pembelajaran ${kode} berhasil disimpan!`)
                setTpDeskripsi("")
                await fetchTpList()
            } else {
                toast.error(data.error || "Gagal menyimpan Tujuan Pembelajaran")
            }
        } catch {
            toast.error("Terjadi kesalahan saat menyimpan TP")
        } finally {
            setTpSaving(false)
        }
    }

    const handleDeleteTp = async () => {
        if (isReadOnly || tpDeletingId || !pendingDeleteTp) return
        const target = pendingDeleteTp
        setTpDeletingId(target.id)
        try {
            const res = await fetch(`/api/nilai/tp?id=${encodeURIComponent(target.id)}`, { method: "DELETE" })
            const data = await res.json().catch(() => ({}))
            if (res.ok) {
                toast.success(`Tujuan Pembelajaran ${target.kode} dihapus`)
                setPendingDeleteTp(null)
                await fetchTpList()
            } else {
                toast.error(data.error || "Gagal menghapus TP")
            }
        } catch {
            toast.error("Terjadi kesalahan saat menghapus TP")
        } finally {
            setTpDeletingId(null)
        }
    }

    const handleDownloadTemplate = async () => {
        if (!mapel) {
            toast.error("Pilih mata pelajaran terlebih dahulu")
            return
        }
        setDownloadingTemplate(true)
        try {
            let studentList = siswa
            if (studentList.length === 0) {
                const res = await fetch(
                    `/api/siswa?kelas=${kelas}&tahunAjaran=${encodeURIComponent(tahunAjaran)}`,
                    { cache: "no-store" }
                )
                if (res.ok) {
                    const data = await res.json()
                    studentList = Array.isArray(data) ? data : []
                }
            }
            if (studentList.length === 0) {
                toast.error(`Belum ada daftar siswa di Kelas ${kelas} (${tahunAjaran})`)
                return
            }
            const rows = studentList.map((s, idx) => ({
                No: idx + 1,
                NIS: s.nis,
                "Nama Siswa": s.nama,
                "UH1/SLM1": "",
                "UH2/SLM2": "",
                "UH3/SLM3": "",
                "UTS/STS": "",
                "UAS/SAS": "",
            }))
            const safeMapel = mapel.replace(/[^A-Za-z0-9_-]/g, "_")
            await exportJsonToExcel({
                rows,
                sheetName: `Nilai Kls ${kelas}`,
                fileName: `Template_Nilai_${safeMapel}_Kelas${kelas}_${tahunAjaran.replace(/\//g, "-")}_Sem${semester}.xlsx`,
                colWidths: [6, 16, 30, 13, 13, 13, 13, 13],
            })
            toast.success("Template Excel nilai berhasil diunduh!")
        } catch {
            toast.error("Gagal membuat template Excel")
        } finally {
            setDownloadingTemplate(false)
        }
    }

    const handleImportFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0]
        e.target.value = ""
        if (!file || isReadOnly) return
        if (!mapel) {
            toast.error("Pilih mata pelajaran terlebih dahulu sebelum import")
            return
        }
        if (!file.name.toLowerCase().endsWith(".xlsx")) {
            toast.error("Format file harus .xlsx")
            return
        }
        setImporting(true)
        try {
            const formData = new FormData()
            formData.append("file", file)
            formData.append("kelas", String(kelas))
            formData.append("mapel", mapel)
            formData.append("semester", String(semester))
            formData.append("tahunAjaran", tahunAjaran)

            const res = await fetch("/api/nilai/import", {
                method: "POST",
                body: formData,
            })
            const data = await res.json().catch(() => ({}))
            if (res.ok) {
                const detailMsg =
                    data.skipped > 0
                        ? `${data.imported} nilai berhasil diimpor (${data.skipped} dilewati)`
                        : `${data.imported} nilai berhasil diimpor!`
                toast.success(detailMsg)
                if (Array.isArray(data.errors) && data.errors.length > 0) {
                    toast(data.errors[0], { icon: "⚠️", duration: 5000 })
                }
                if (jenisNilai) {
                    if (draftKey) clearOfflineDraft(draftKey)
                    setPendingOfflineDraft(null)
                    await fetchData()
                }
            } else {
                toast.error(data.error || "Gagal mengimpor file nilai")
            }
        } catch {
            toast.error("Terjadi kesalahan saat mengimpor Excel")
        } finally {
            setImporting(false)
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
                if (draftKey) clearOfflineDraft(draftKey)
                setPendingOfflineDraft(null)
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

    handleSaveRef.current = handleSave

    useEffect(() => {
        if (isReadOnly || !isFilterReady) return
        const onKeyDown = (e: KeyboardEvent) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
                e.preventDefault()
                handleSaveRef.current()
            }
        }
        window.addEventListener("keydown", onKeyDown)
        return () => window.removeEventListener("keydown", onKeyDown)
    }, [isReadOnly, isFilterReady])

    return (
        <div className="space-y-6">
            <PageHeader
                eyebrow="Penilaian Akademik"
                title={`Input Nilai Kelas ${kelas}`}
                description={
                    isReadOnly
                        ? "Pemantauan hasil penilaian capaian siswa per mata pelajaran"
                        : `Kelola penilaian formatif (UH/SLM), STS/UTS, dan SAS/UAS • KKTP ${KKM}`
                }
                badge={
                    <div className="flex flex-wrap items-center gap-1.5">
                        {isOffline && (
                            <span
                                role="status"
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-100 text-amber-900 border border-amber-300"
                            >
                                <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" aria-hidden="true" />
                                Mode Offline — perubahan tersimpan di perangkat
                            </span>
                        )}
                        <StatusBadge tone="brand" size="sm">
                            KKTP {KKM}
                        </StatusBadge>
                        <StatusBadge tone="info" size="sm">
                            Bobot {bobotFormatif}/{bobotSts}/{bobotSas}
                        </StatusBadge>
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
                            onClick={openTpModal}
                            disabled={!mapel}
                            title="Kelola Tujuan Pembelajaran (TP) Kurikulum Merdeka untuk Deskripsi Rapor"
                            icon={
                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h3.75M9 15h3.75M9 18h3.75m3 .75H18a2.25 2.25 0 002.25-2.25V6.108c0-1.135-.845-2.098-1.976-2.192a48.424 48.424 0 00-1.123-.08m-5.801 0c-.065.21-.1.433-.1.664 0 .414.336.75.75.75h4.5a.75.75 0 00.75-.75 2.25 2.25 0 00-.1-.664m-5.8 0A2.251 2.251 0 0113.5 2.25H15c1.012 0 1.867.668 2.15 1.586m-5.8 0c-.376.023-.75.05-1.124.08C9.095 4.01 8.25 4.973 8.25 6.108V8.25m0 0H4.875c-.621 0-1.125.504-1.125 1.125v11.25c0 .621.504 1.125 1.125 1.125h9.75c.621 0 1.125-.504 1.125-1.125V9.375c0-.621-.504-1.125-1.125-1.125H8.25z" />
                                </svg>
                            }
                        >
                            Tujuan Pembelajaran (TP)
                        </Button>
                        {!isReadOnly && (
                            <>
                                <Button
                                    variant="outline"
                                    size="md"
                                    onClick={handleDownloadTemplate}
                                    loading={downloadingTemplate}
                                    disabled={!mapel}
                                    title="Unduh template Excel berisi daftar NIS & Nama siswa untuk impor nilai massal"
                                    icon={
                                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                                        </svg>
                                    }
                                >
                                    Template Excel
                                </Button>
                                <input
                                    ref={importInputRef}
                                    type="file"
                                    accept=".xlsx"
                                    className="hidden"
                                    onChange={handleImportFileChange}
                                />
                                <Button
                                    variant="secondary"
                                    size="md"
                                    onClick={() => importInputRef.current?.click()}
                                    loading={importing}
                                    disabled={!mapel}
                                    title="Import nilai massal dari file .xlsx (mendukung kolom UH1-3/SLM1-3, UTS/STS, UAS/SAS)"
                                    icon={
                                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
                                        </svg>
                                    }
                                >
                                    Import Excel
                                </Button>
                            </>
                        )}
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
                        <label
                            htmlFor="filter-kelas"
                            className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)] mb-1"
                        >
                            Kelas
                        </label>
                        <select
                            id="filter-kelas"
                            value={kelas}
                            disabled={!canSelectKelas}
                            onChange={(e) => requestFilterChange({ type: "kelas", value: Number(e.target.value) })}
                            className="input-field h-[38px] font-semibold cursor-pointer disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                        >
                            {[1, 2, 3, 4, 5, 6].map((k) => (
                                <option key={k} value={k}>
                                    Kelas {k}
                                </option>
                            ))}
                        </select>
                    </div>

                    <div>
                        <label
                            htmlFor="filter-tahun-ajaran"
                            className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)] mb-1"
                        >
                            Tahun Ajaran
                        </label>
                        <select
                            id="filter-tahun-ajaran"
                            value={tahunAjaran}
                            onChange={(e) => requestFilterChange({ type: "tahunAjaran", value: e.target.value })}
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
                        <label
                            htmlFor="filter-semester"
                            className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)] mb-1"
                        >
                            Semester
                        </label>
                        <select
                            id="filter-semester"
                            value={semester}
                            onChange={(e) => requestFilterChange({ type: "semester", value: Number(e.target.value) })}
                            className="input-field h-[38px] font-medium cursor-pointer"
                        >
                            <option value={1}>Semester 1 (Ganjil)</option>
                            <option value={2}>Semester 2 (Genap)</option>
                        </select>
                    </div>

                    <div>
                        <label
                            htmlFor="filter-mapel"
                            className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)] mb-1"
                        >
                            Mata Pelajaran
                        </label>
                        <select
                            id="filter-mapel"
                            value={mapel}
                            onChange={(e) => requestFilterChange({ type: "mapel", value: e.target.value })}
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
                        <label
                            htmlFor="filter-jenis-nilai"
                            className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)] mb-1"
                        >
                            Jenis Penilaian
                        </label>
                        <select
                            id="filter-jenis-nilai"
                            value={jenisNilai}
                            onChange={(e) => requestFilterChange({ type: "jenisNilai", value: e.target.value })}
                            className="input-field h-[38px] font-medium cursor-pointer"
                        >
                            <option value="">-- Jenis Nilai --</option>
                            {JENIS_NILAI_LIST.map((j) => (
                                <option key={j} value={j}>
                                    {JENIS_NILAI_KURMER_LABELS[j] || j}
                                </option>
                            ))}
                        </select>
                    </div>
                </div>
            </div>

            {/* Offline Draft Recovery Banner */}
            {!isReadOnly && isFilterReady && pendingOfflineDraft && (
                <div
                    role="status"
                    className="rounded-xl border border-amber-300 bg-amber-50/90 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm text-amber-950"
                >
                    <div className="flex items-center gap-2.5 min-w-0">
                        <svg className="w-4 h-4 text-amber-700 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                        </svg>
                        <span>
                            <strong>Draf lokal offline ditemukan</strong>{" "}
                            <span className="text-amber-800">
                                (disimpan{" "}
                                {new Date(pendingOfflineDraft.savedAt).toLocaleString("id-ID", {
                                    day: "2-digit",
                                    month: "short",
                                    hour: "2-digit",
                                    minute: "2-digit",
                                })}
                                )
                            </span>
                        </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                        <Button variant="primary" size="sm" onClick={handleRestoreOfflineDraft}>
                            Pulihkan Draf
                        </Button>
                        <Button variant="outline" size="sm" onClick={handleDismissOfflineDraft}>
                            Abaikan
                        </Button>
                    </div>
                </div>
            )}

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
                            label="Tuntas KKTP"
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
                            hint={`KKTP: ${KKM}`}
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
                        ? `${getMapelDisplayName(kelas, mapel)} — ${JENIS_NILAI_KURMER_LABELS[jenisNilai] || jenisNilai}`
                        : "Daftar Nilai Siswa"
                }
                description={
                    isFilterReady
                        ? `Kelas ${kelas} • Semester ${semester} • Tahun Ajaran ${tahunAjaran} • KKTP ${KKM}`
                        : "Pilih Mata Pelajaran dan Jenis Penilaian pada bilah filter di atas"
                }
                actions={
                    isFilterReady ? (
                        <div className="flex items-center gap-1.5">
                            <StatusBadge tone="brand" size="sm">
                                KKTP {KKM}
                            </StatusBadge>
                            <StatusBadge tone="neutral" size="sm">
                                Bobot {bobotFormatif}/{bobotSts}/{bobotSas}
                            </StatusBadge>
                        </div>
                    ) : undefined
                }
                noPadding
            >
                {!isFilterReady ? (
                    <EmptyState
                        title="Pilih Mata Pelajaran dan Jenis Nilai"
                        description="Tentukan mata pelajaran serta kategori penilaian Kurikulum Merdeka (SLM 1–3, STS, SAS) untuk menampilkan daftar siswa."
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
                                                    ref={(el) => {
                                                        inputRefs.current[i] = el
                                                    }}
                                                    type="text"
                                                    inputMode="decimal"
                                                    aria-label={`Nilai ${s.nama}`}
                                                    value={rawVal}
                                                    disabled={isReadOnly}
                                                    onChange={(e) => handleNilaiChange(s.id, e.target.value)}
                                                    onKeyDown={(e) => handleScoreKeyDown(i, e)}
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

            {/* Sticky Bottom Save Bar */}
            {!isReadOnly && hasUnsavedChanges && (
                <div className="sticky bottom-[76px] lg:bottom-4 z-30 rounded-2xl border border-amber-300 bg-white/95 backdrop-blur-md shadow-[var(--shadow-modal)] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 text-sm">
                        <span className="w-2.5 h-2.5 rounded-full bg-amber-500 animate-pulse shrink-0" aria-hidden="true" />
                        <span className="font-semibold text-[var(--ink-primary)]">
                            Ada perubahan nilai yang belum disimpan
                        </span>
                        <span className="hidden sm:inline text-xs text-[var(--ink-muted)]">
                            (Tekan Ctrl+S untuk menyimpan)
                        </span>
                    </div>
                    <div className="flex items-center gap-2">
                        <Button
                            variant="outline"
                            size="sm"
                            disabled={saving}
                            onClick={discardUnsavedDraft}
                        >
                            Batalkan
                        </Button>
                        <Button
                            variant="primary"
                            size="sm"
                            loading={saving}
                            onClick={handleSave}
                            icon={
                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                                </svg>
                            }
                        >
                            {saving ? "Menyimpan..." : "Simpan Nilai"}
                        </Button>
                    </div>
                </div>
            )}

            {/* Confirm Unsaved Filter Change */}
            <ConfirmDialog
                open={pendingFilterChange !== null}
                title="Perubahan Nilai Belum Disimpan"
                message="Anda memiliki perubahan nilai yang belum disimpan. Jika berpindah filter sekarang, perubahan tersebut akan hilang."
                confirmLabel="Buang Perubahan"
                cancelLabel="Kembali"
                variant="warning"
                onConfirm={confirmPendingFilterChange}
                onCancel={() => setPendingFilterChange(null)}
            />

            {/* Modal Tujuan Pembelajaran (TP) Kurikulum Merdeka */}
            <Modal
                isOpen={showTpModal}
                onClose={() => setShowTpModal(false)}
                title={`Tujuan Pembelajaran (TP) — ${mapel ? getMapelDisplayName(kelas, mapel) : ""}`}
                description={`Kelas ${kelas} • Semester ${semester} • Digunakan untuk menyusun Deskripsi Rapor Kurikulum Merdeka secara otomatis.`}
                maxWidth="2xl"
            >
                <div className="space-y-5">
                    {!isReadOnly && (
                        <form onSubmit={handleSaveTp} className="p-4 rounded-xl bg-slate-50 border border-[var(--border-subtle)] space-y-3">
                            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                                <div>
                                    <label htmlFor="tp-kode-input" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1">
                                        Kode TP
                                    </label>
                                    <input
                                        id="tp-kode-input"
                                        type="text"
                                        maxLength={20}
                                        value={tpKode}
                                        onChange={(e) => setTpKode(e.target.value)}
                                        placeholder="TP-1"
                                        className="input-field font-mono text-sm"
                                    />
                                </div>
                                <div className="sm:col-span-3">
                                    <label htmlFor="tp-deskripsi-input" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1">
                                        Deskripsi Kompetensi (5–500 karakter)
                                    </label>
                                    <input
                                        id="tp-deskripsi-input"
                                        type="text"
                                        maxLength={500}
                                        value={tpDeskripsi}
                                        onChange={(e) => setTpDeskripsi(e.target.value)}
                                        placeholder="Contoh: Memahami operasi hitung pecahan dan penerapannya dalam soal cerita"
                                        className="input-field text-sm"
                                    />
                                </div>
                            </div>
                            <div className="flex items-center justify-between gap-2">
                                <p className="text-[11px] text-[var(--ink-muted)]">
                                    Tip: Gunakan kode yang sama (misal TP-1) untuk memperbarui deskripsi TP yang sudah ada.
                                </p>
                                <Button type="submit" variant="primary" size="sm" loading={tpSaving}>
                                    Simpan TP
                                </Button>
                            </div>
                        </form>
                    )}

                    {tpLoading ? (
                        <TableSkeleton rows={4} cols={3} />
                    ) : tpList.length === 0 ? (
                        <EmptyState
                            compact
                            title="Belum ada Tujuan Pembelajaran"
                            description="Tambahkan TP-1, TP-2, dst. agar Deskripsi Rapor Kurikulum Merdeka terisi sesuai capaian kompetensi mata pelajaran ini."
                        />
                    ) : (
                        <div className="divide-y divide-[var(--border-subtle)] border border-[var(--border-subtle)] rounded-xl overflow-hidden">
                            {tpList.map((tp) => (
                                <div
                                    key={tp.id}
                                    className="p-3.5 bg-white flex items-start justify-between gap-3"
                                >
                                    <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-2 mb-1">
                                            <StatusBadge tone="brand" size="xs">
                                                {tp.kode}
                                            </StatusBadge>
                                        </div>
                                        <p className="text-sm text-[var(--ink-primary)] leading-relaxed">
                                            {tp.deskripsi}
                                        </p>
                                    </div>
                                    {!isReadOnly && (
                                        <div className="flex items-center gap-1.5 shrink-0">
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setTpKode(tp.kode)
                                                    setTpDeskripsi(tp.deskripsi)
                                                }}
                                                className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-slate-100 text-[var(--ink-secondary)] hover:bg-slate-200 transition-colors cursor-pointer"
                                            >
                                                Edit
                                            </button>
                                            <button
                                                type="button"
                                                disabled={tpDeletingId === tp.id}
                                                onClick={() => setPendingDeleteTp(tp)}
                                                className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 transition-colors cursor-pointer disabled:opacity-50"
                                            >
                                                {tpDeletingId === tp.id ? "..." : "Hapus"}
                                            </button>
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            </Modal>

            {/* Confirm Delete TP */}
            <ConfirmDialog
                open={pendingDeleteTp !== null}
                title="Hapus Tujuan Pembelajaran?"
                message={`Tujuan Pembelajaran ${pendingDeleteTp?.kode || ""} ("${pendingDeleteTp?.deskripsi || ""}") akan dihapus dari daftar TP mata pelajaran ini.`}
                confirmLabel="Ya, Hapus TP"
                cancelLabel="Batal"
                variant="danger"
                loading={Boolean(tpDeletingId)}
                onConfirm={handleDeleteTp}
                onCancel={() => setPendingDeleteTp(null)}
            />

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
