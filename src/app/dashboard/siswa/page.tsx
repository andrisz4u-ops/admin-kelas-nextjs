"use client"

import { useState, useEffect, useCallback, useMemo, useRef } from "react"
import { useSession } from "next-auth/react"
import toast from "react-hot-toast"
import { exportJsonToExcel, readExcelRowsFromBuffer } from "@/lib/browserExcel"
import { getAcademicYearOptions, getDefaultAcademicYear } from "@/lib/academicYear"
import { useSchoolSettings } from "@/components/SchoolSettingsProvider"
import { buildParentWaUrl } from "@/lib/whatsapp"
import {
    PageHeader,
    StatCard,
    StatusBadge,
    Button,
    Modal,
    ConfirmDialog,
    EmptyState,
    TableSkeleton,
    StatCardSkeleton,
    SelectKelas,
} from "@/components/ui"

interface Siswa {
    id: string
    nis: string
    nama: string
    jenisKelamin: string
    alamat?: string
    namaOrtu?: string
    noHp?: string
    kelas?: number
    status?: string
    tahunLulus?: string
}

type SiswaTab = "aktif" | "alumni" | "nonaktif"

export default function SiswaPage() {
    const { data: session } = useSession()
    const { settings: schoolSettings } = useSchoolSettings()
    const isAdmin = session?.user?.role === "admin"
    const isGuru = session?.user?.role === "guru"
    const isGuruMapel = session?.user?.role === "guru_mapel"
    const isPengawas = session?.user?.role === "pengawas"
    const isKepsek = session?.user?.role === "kepsek"
    const canSelectKelas = isAdmin || isPengawas || isKepsek || isGuruMapel
    const isSupervisor = isPengawas || isKepsek || isGuruMapel
    const userKelas = session?.user?.kelas

    const [siswa, setSiswa] = useState<Siswa[]>([])
    const [loading, setLoading] = useState(true)
    const [kelas, setKelas] = useState(userKelas || 1)
    const [activeTab, setActiveTab] = useState<SiswaTab>("aktif")
    const [selectedTahunAjaran, setSelectedTahunAjaran] = useState<string>("")
    const [alumniTahunFilter, setAlumniTahunFilter] = useState("all")
    const [searchQuery, setSearchQuery] = useState("")
    const [availableTahunLulus, setAvailableTahunLulus] = useState<string[]>([])

    const [showModal, setShowModal] = useState(false)
    const [editingSiswa, setEditingSiswa] = useState<Siswa | null>(null)
    const [showImportModal, setShowImportModal] = useState(false)
    const [importData, setImportData] = useState<Siswa[]>([])
    const [importAllClasses, setImportAllClasses] = useState(false)
    const [confirmReplaceImport, setConfirmReplaceImport] = useState(false)
    const [importing, setImporting] = useState(false)
    const [reactivatingId, setReactivatingId] = useState<string | null>(null)
    const [pendingDelete, setPendingDelete] = useState<Siswa | null>(null)
    const [deleting, setDeleting] = useState(false)

    const fetchSeqRef = useRef(0)
    const importFileInputRef = useRef<HTMLInputElement>(null)

    const activeTahunAjaran = schoolSettings.tahunAjaran || getDefaultAcademicYear()
    const effectiveTahunAjaran = selectedTahunAjaran || activeTahunAjaran
    const tahunAjaranOptions = useMemo(
        () => getAcademicYearOptions(activeTahunAjaran),
        [activeTahunAjaran]
    )

    const showAlumni = activeTab === "alumni"
    const showNonaktif = activeTab === "nonaktif"
    const isHistoricalYear = activeTab === "aktif" && effectiveTahunAjaran !== activeTahunAjaran
    const canEditSiswa = !isHistoricalYear && (isAdmin || (isGuru && activeTab === "aktif" && kelas === userKelas))

    useEffect(() => {
        if (!canSelectKelas && userKelas) {
            setKelas(userKelas)
            return
        }
        if (typeof window !== "undefined") {
            const params = new URLSearchParams(window.location.search)
            const qKelas = params.get("kelas")
            if (qKelas && [1, 2, 3, 4, 5, 6].includes(Number(qKelas))) {
                setKelas(Number(qKelas))
            }
        }
    }, [canSelectKelas, userKelas])

    const fetchSiswa = useCallback(async (signal?: AbortSignal) => {
        const seq = ++fetchSeqRef.current
        try {
            setLoading(true)
            const url = showAlumni
                ? `/api/siswa?status=alumni${alumniTahunFilter !== "all" ? `&tahunLulus=${encodeURIComponent(alumniTahunFilter)}` : ""}`
                : showNonaktif
                    ? `/api/siswa?status=nonaktif`
                    : isHistoricalYear
                        ? `/api/siswa?kelas=${kelas}&status=aktif&tahunAjaran=${encodeURIComponent(effectiveTahunAjaran)}`
                        : `/api/siswa?kelas=${kelas}&status=aktif`
            const res = await fetch(url, { cache: "no-store", signal })
            if (signal?.aborted) return
            if (!res.ok) throw new Error("Gagal memuat data siswa")
            const data = await res.json()
            if (signal?.aborted || seq !== fetchSeqRef.current) return

            const studentList: Siswa[] = Array.isArray(data) ? data : []
            setSiswa(studentList)

            if (showAlumni && alumniTahunFilter === "all") {
                const years = Array.from(new Set(studentList.map((s) => s.tahunLulus).filter(Boolean))) as string[]
                setAvailableTahunLulus(years.sort().reverse())
            }
        } catch (err) {
            if (err instanceof DOMException && err.name === "AbortError") return
            if (seq === fetchSeqRef.current) {
                toast.error("Gagal memuat data siswa")
            }
        } finally {
            if (!signal?.aborted && seq === fetchSeqRef.current) {
                setLoading(false)
            }
        }
    }, [kelas, showAlumni, showNonaktif, alumniTahunFilter, isHistoricalYear, effectiveTahunAjaran])

    useEffect(() => {
        const controller = new AbortController()
        fetchSiswa(controller.signal)
        return () => controller.abort()
    }, [fetchSiswa])

    const handleTabChange = (nextTab: SiswaTab) => {
        setActiveTab(nextTab)
        setSearchQuery("")
    }

    const handleReactivate = async (s: Siswa) => {
        if (!isAdmin || reactivatingId) return
        setReactivatingId(s.id)
        try {
            const res = await fetch(`/api/siswa/${s.id}`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ status: "aktif" }),
            })
            if (res.ok) {
                toast.success(`${s.nama} berhasil diaktifkan kembali`)
                fetchSiswa()
            } else {
                const err = await res.json().catch(() => null)
                toast.error(err?.error || "Gagal mengaktifkan siswa")
            }
        } catch {
            toast.error("Terjadi kesalahan saat mengaktifkan siswa")
        } finally {
            setReactivatingId(null)
        }
    }

    const executeDelete = async () => {
        if (!pendingDelete) return
        setDeleting(true)
        try {
            const res = await fetch(`/api/siswa/${pendingDelete.id}`, { method: "DELETE" })
            if (!res.ok) {
                const errorData = await res.json().catch(() => null)
                throw new Error(errorData?.error || "Gagal menghapus siswa")
            }
            toast.success(`Data ${pendingDelete.nama} berhasil dihapus`)
            setPendingDelete(null)
            fetchSiswa()
        } catch (error: unknown) {
            toast.error(error instanceof Error ? error.message : "Gagal menghapus siswa")
        } finally {
            setDeleting(false)
        }
    }

    const displayedSiswa = siswa.filter((s) => {
        if (!searchQuery.trim()) return true
        const q = searchQuery.toLowerCase().trim()
        return (
            s.nama.toLowerCase().includes(q) ||
            s.nis.toLowerCase().includes(q) ||
            (s.namaOrtu && s.namaOrtu.toLowerCase().includes(q))
        )
    })

    const handleExport = async () => {
        if (displayedSiswa.length === 0) {
            toast.error("Tidak ada data untuk diexport")
            return
        }

        if (showAlumni) {
            const data = displayedSiswa.map((s, i) => ({
                No: i + 1,
                NIS: s.nis,
                Nama: s.nama,
                "L/P": s.jenisKelamin,
                "Tahun Kelulusan": s.tahunLulus || "-",
                Alamat: s.alamat || "-",
                "Nama Ortu": s.namaOrtu || "-",
                "No HP": s.noHp || "-",
            }))
            const fileSuffix = alumniTahunFilter === "all" ? "Semua_Tahun" : alumniTahunFilter.replace("/", "-")
            await exportJsonToExcel({
                rows: data,
                sheetName: "Data Alumni",
                fileName: `Data_Alumni_${fileSuffix}.xlsx`,
            })
            toast.success("Data alumni berhasil diexport!")
        } else if (showNonaktif) {
            const data = displayedSiswa.map((s, i) => ({
                No: i + 1,
                NIS: s.nis,
                Nama: s.nama,
                Kelas: s.kelas || "-",
                "L/P": s.jenisKelamin,
                Alamat: s.alamat || "-",
                "Nama Ortu": s.namaOrtu || "-",
                "No HP": s.noHp || "-",
            }))
            await exportJsonToExcel({
                rows: data,
                sheetName: "Siswa Nonaktif",
                fileName: "Data_Siswa_Nonaktif.xlsx",
            })
            toast.success("Data siswa nonaktif berhasil diexport!")
        } else {
            const data = displayedSiswa.map((s, i) => ({
                No: i + 1,
                NIS: s.nis,
                Nama: s.nama,
                "L/P": s.jenisKelamin,
                Alamat: s.alamat || "-",
                "Nama Ortu": s.namaOrtu || "-",
                "No HP": s.noHp || "-",
            }))
            await exportJsonToExcel({
                rows: data,
                sheetName: "Data Siswa",
                fileName: `Data_Siswa_Kelas${kelas}.xlsx`,
            })
            toast.success("Data siswa aktif berhasil diexport!")
        }
    }

    const downloadTemplate = async () => {
        const sampleData = [
            { NIS: "0001", Nama: "Ahmad Zaki", "L/P": "L", Kelas: 1, Alamat: "Jl. Merdeka No. 1", "Nama Ortu": "Budi Santoso", "No HP": "081234567890" },
            { NIS: "0002", Nama: "Siti Aminah", "L/P": "P", Kelas: 1, Alamat: "Jl. Sudirman No. 2", "Nama Ortu": "Ahmad Dahlan", "No HP": "081234567891" },
            { NIS: "0003", Nama: "Rizky Pratama", "L/P": "L", Kelas: 2, Alamat: "Jl. Gatot Subroto No. 3", "Nama Ortu": "Joko Widodo", "No HP": "081234567892" },
            { NIS: "0004", Nama: "Dewi Lestari", "L/P": "P", Kelas: 2, Alamat: "Jl. Asia Afrika No. 4", "Nama Ortu": "Sri Mulyani", "No HP": "081234567893" },
            { NIS: "0005", Nama: "Budi Setiawan", "L/P": "L", Kelas: 3, Alamat: "Jl. Diponegoro No. 5", "Nama Ortu": "Susilo Bambang", "No HP": "081234567894" },
            { NIS: "0006", Nama: "Rina Anggraini", "L/P": "P", Kelas: 3, Alamat: "Jl. Pahlawan No. 6", "Nama Ortu": "Megawati Soekarno", "No HP": "081234567895" },
            { NIS: "0007", Nama: "Andi Firmansyah", "L/P": "L", Kelas: 4, Alamat: "Jl. Kartini No. 7", "Nama Ortu": "Habibie Ainun", "No HP": "081234567896" },
            { NIS: "0008", Nama: "Maya Indah", "L/P": "P", Kelas: 4, Alamat: "Jl. Cut Nyak Dien No. 8", "Nama Ortu": "Gus Dur", "No HP": "081234567897" },
            { NIS: "0009", Nama: "Fajar Nugroho", "L/P": "L", Kelas: 5, Alamat: "Jl. RA Kartini No. 9", "Nama Ortu": "Prabowo Subianto", "No HP": "081234567898" },
            { NIS: "0010", Nama: "Putri Handayani", "L/P": "P", Kelas: 5, Alamat: "Jl. Veteran No. 10", "Nama Ortu": "Anies Baswedan", "No HP": "081234567899" },
            { NIS: "0011", Nama: "Dimas Prasetyo", "L/P": "L", Kelas: 6, Alamat: "Jl. Pemuda No. 11", "Nama Ortu": "Ridwan Kamil", "No HP": "081234567800" },
            { NIS: "0012", Nama: "Ayu Wulandari", "L/P": "P", Kelas: 6, Alamat: "Jl. Pelajar No. 12", "Nama Ortu": "Ganjar Pranowo", "No HP": "081234567801" },
        ]
        await exportJsonToExcel({
            rows: sampleData,
            sheetName: "Template Import Siswa",
            fileName: "Template_Import_Siswa_Semua_Kelas.xlsx",
            colWidths: [10, 25, 6, 8, 30, 25, 16],
        })
        toast.success("Template berhasil didownload!")
    }

    const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        if (!isAdmin) {
            toast.error("Hanya admin yang bisa import data")
            return
        }
        const file = e.target.files?.[0]
        e.target.value = ""
        if (!file) return

        try {
            const arrayBuffer = await file.arrayBuffer()
            const jsonData = await readExcelRowsFromBuffer(arrayBuffer)

            if (jsonData.length < 2) {
                toast.error("File tidak memiliki data")
                return
            }

            const headers = jsonData[0].map((h) => String(h).toLowerCase().trim())
            const findCol = (names: string[]) => headers.findIndex((h) => names.some((n) => h.includes(n)))

            const colMap = {
                nis: findCol(["nis", "nisn", "no induk"]),
                nama: findCol(["nama"]),
                jk: findCol(["l/p", "jk", "jenis kelamin"]),
                alamat: findCol(["alamat"]),
                ortu: findCol(["ortu", "orang tua", "wali"]),
                hp: findCol(["hp", "telepon"]),
                kelas: findCol(["kelas", "class", "tingkat"]),
            }

            const hasKelasColumn = colMap.kelas !== -1

            if (colMap.nis === -1 || colMap.nama === -1) {
                toast.error("Kolom NIS dan Nama harus ada!")
                return
            }

            const imported: Siswa[] = []
            for (let i = 1; i < jsonData.length; i++) {
                const row = jsonData[i]
                if (!row[colMap.nama]) continue

                let jk = colMap.jk !== -1 ? String(row[colMap.jk] || "").toUpperCase() : ""
                if (jk.includes("LAKI")) jk = "L"
                if (jk.includes("PEREMPUAN")) jk = "P"

                let studentKelas = kelas
                if (hasKelasColumn) {
                    const kelasVal = parseInt(String(row[colMap.kelas] || ""), 10)
                    if (kelasVal >= 1 && kelasVal <= 6) {
                        studentKelas = kelasVal
                    }
                }

                imported.push({
                    id: "",
                    nis: String(row[colMap.nis] || "").trim(),
                    nama: String(row[colMap.nama] || "").trim(),
                    jenisKelamin: jk || "L",
                    alamat: colMap.alamat !== -1 ? String(row[colMap.alamat] || "") : "",
                    namaOrtu: colMap.ortu !== -1 ? String(row[colMap.ortu] || "") : "",
                    noHp: colMap.hp !== -1 ? String(row[colMap.hp] || "") : "",
                    kelas: studentKelas,
                })
            }

            if (imported.length === 0) {
                toast.error("Tidak ada baris siswa yang valid di file Excel")
                return
            }

            setImportData(imported)
            setImportAllClasses(hasKelasColumn)
            setConfirmReplaceImport(false)
            setShowImportModal(true)
        } catch {
            toast.error("Gagal membaca file Excel. Pastikan format file .xlsx valid.")
        }
    }

    const handleImport = async (replace: boolean) => {
        if (importing) return
        if (replace && !confirmReplaceImport) {
            setConfirmReplaceImport(true)
            return
        }
        setImporting(true)
        try {
            const res = await fetch("/api/siswa/import", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ students: importData, kelas, replace, allClasses: importAllClasses }),
            })
            const result = await res.json()
            if (res.ok) {
                toast.success(result.message)
                setShowImportModal(false)
                setConfirmReplaceImport(false)
                setImportData([])
                fetchSiswa()
            } else {
                toast.error(result.error || "Gagal import data")
            }
        } catch {
            toast.error("Gagal import data")
        } finally {
            setImporting(false)
        }
    }

    const totalLaki = siswa.filter((s) => s.jenisKelamin === "L").length
    const totalPerempuan = siswa.filter((s) => s.jenisKelamin === "P").length
    const totalWithWa = siswa.filter((s) => Boolean(s.noHp && s.noHp.trim())).length

    return (
        <div className="space-y-6">
            <PageHeader
                eyebrow={showAlumni ? "Arsip Kelulusan" : showNonaktif ? "Arsip Nonaktif" : "Buku Induk Peserta Didik"}
                title={
                    showAlumni
                        ? `Direktori Alumni ${schoolSettings.namaSekolah}`
                        : showNonaktif
                            ? "Arsip Siswa Nonaktif"
                            : `Data Siswa Kelas ${kelas}`
                }
                description={
                    showAlumni
                        ? `Arsip siswa yang telah lulus (${displayedSiswa.length} alumni ditampilkan)`
                        : showNonaktif
                            ? `Siswa yang dinonaktifkan saat sinkronisasi impor (${displayedSiswa.length} siswa) — riwayat nilai & absensi tetap aman`
                            : isSupervisor
                                ? `Supervisi data peserta didik aktif (${displayedSiswa.length} siswa)`
                                : `Kelola data peserta didik aktif Kelas ${kelas} (${displayedSiswa.length} siswa)`
                }
                badge={
                    isHistoricalYear ? (
                        <StatusBadge tone="info" dot>
                            Arsip TA {effectiveTahunAjaran} (Baca Saja)
                        </StatusBadge>
                    ) : isSupervisor && activeTab === "aktif" ? (
                        <StatusBadge tone="purple" dot>
                            Mode Supervisi
                        </StatusBadge>
                    ) : showAlumni ? (
                        <StatusBadge tone="warning" dot>
                            Arsip Lulus
                        </StatusBadge>
                    ) : showNonaktif ? (
                        <StatusBadge tone="danger" dot>
                            Nonaktif
                        </StatusBadge>
                    ) : undefined
                }
                actions={
                    <>
                        {isAdmin && activeTab === "aktif" && (
                            <>
                                <Button
                                    variant="primary"
                                    size="sm"
                                    disabled={isHistoricalYear}
                                    title={isHistoricalYear ? "Kembali ke Tahun Ajaran aktif untuk menambah siswa" : undefined}
                                    onClick={() => {
                                        setEditingSiswa(null)
                                        setShowModal(true)
                                    }}
                                    icon={
                                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
                                        </svg>
                                    }
                                >
                                    Tambah Siswa
                                </Button>
                                <Button
                                    variant="secondary"
                                    size="sm"
                                    onClick={downloadTemplate}
                                    icon={
                                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" />
                                        </svg>
                                    }
                                >
                                    Template
                                </Button>
                                <input
                                    ref={importFileInputRef}
                                    type="file"
                                    accept=".xlsx,.xls"
                                    disabled={isHistoricalYear}
                                    onChange={handleFileUpload}
                                    className="sr-only"
                                    tabIndex={-1}
                                    aria-hidden="true"
                                />
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    disabled={isHistoricalYear}
                                    title={isHistoricalYear ? "Kembali ke Tahun Ajaran aktif untuk mengimpor siswa" : undefined}
                                    onClick={() => importFileInputRef.current?.click()}
                                    icon={
                                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5m-13.5-9L12 3m0 0l4.5 4.5M12 3v13.5" />
                                        </svg>
                                    }
                                >
                                    Import Excel
                                </Button>
                            </>
                        )}
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={handleExport}
                            icon={
                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" />
                                </svg>
                            }
                        >
                            Export Excel
                        </Button>
                    </>
                }
            />

            {/* Segmented Mode Tabs */}
            <div
                role="tablist"
                aria-label="Kategori data siswa"
                className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100/90 border border-[var(--border-subtle)] rounded-xl w-fit"
            >
                <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === "aktif"}
                    onClick={() => handleTabChange("aktif")}
                    className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-[10px] text-sm font-semibold transition-all cursor-pointer ${
                        activeTab === "aktif"
                            ? "bg-white text-[var(--brand-primary)] shadow-xs border border-[var(--border-subtle)]"
                            : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                    }`}
                >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M15 19.128a9.38 9.38 0 002.625.372 9.337 9.337 0 004.121-.952 4.125 4.125 0 00-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 018.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0111.964-3.07M12 6.375a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zm8.25 2.25a2.625 2.625 0 11-5.25 0 2.625 2.625 0 015.25 0z" />
                    </svg>
                    <span>Siswa Aktif</span>
                    <StatusBadge tone="brand" size="xs">Kelas 1–6</StatusBadge>
                </button>
                <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === "alumni"}
                    onClick={() => handleTabChange("alumni")}
                    className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-[10px] text-sm font-semibold transition-all cursor-pointer ${
                        activeTab === "alumni"
                            ? "bg-white text-amber-800 shadow-xs border border-amber-200/80"
                            : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                    }`}
                >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M4.26 10.147a60.436 60.436 0 00-.491 6.347A48.627 48.627 0 0112 20.904a48.627 48.627 0 018.232-4.41 60.46 60.46 0 00-.491-6.347m-15.482 0a50.57 50.57 0 00-2.658-.813A59.905 59.905 0 0112 3.493a59.902 59.902 0 0110.399 5.84c-.896.248-1.783.52-2.658.814m-15.482 0A50.697 50.697 0 0112 13.489a50.702 50.702 0 017.74-3.342M6.75 15a.75.75 0 100-1.5.75.75 0 000 1.5zm0 0v-3.675A55.378 55.378 0 0112 8.443m-7.007 11.55A5.981 5.981 0 006.75 15.75v-1.5" />
                    </svg>
                    <span>Data Alumni</span>
                    <StatusBadge tone="warning" size="xs">Lulus</StatusBadge>
                </button>
                {isAdmin && (
                    <button
                        type="button"
                        role="tab"
                        aria-selected={activeTab === "nonaktif"}
                        onClick={() => handleTabChange("nonaktif")}
                        className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-[10px] text-sm font-semibold transition-all cursor-pointer ${
                            activeTab === "nonaktif"
                                ? "bg-white text-rose-700 shadow-xs border border-rose-200/80"
                                : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                        }`}
                    >
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M20.25 7.5l-.625 10.632a2.25 2.25 0 01-2.247 2.118H6.622a2.25 2.25 0 01-2.247-2.118L3.75 7.5M10 11.25h4M3.375 7.5h17.25c.621 0 1.125-.504 1.125-1.125v-1.5c0-.621-.504-1.125-1.125-1.125H3.375c-.621 0-1.125.504-1.125 1.125v1.5c0 .621.504 1.125 1.125 1.125z" />
                        </svg>
                        <span>Siswa Nonaktif</span>
                        <StatusBadge tone="danger" size="xs">Arsip</StatusBadge>
                    </button>
                )}
            </div>

            {/* Summary StatCards */}
            {loading ? (
                <StatCardSkeleton count={4} />
            ) : (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                    <StatCard
                        label={showAlumni ? "Total Alumni" : showNonaktif ? "Total Nonaktif" : `Total Siswa Kelas ${kelas}`}
                        value={siswa.length}
                        hint={searchQuery ? `${displayedSiswa.length} cocok dengan pencarian` : "Terdaftar pada tampilan ini"}
                        tone={showAlumni ? "warning" : showNonaktif ? "danger" : "brand"}
                        icon={
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M18 18.72a9.094 9.094 0 003.741-.479 3 3 0 00-4.682-2.72m.94 3.198l.001.031c0 .225-.012.447-.037.666A11.944 11.944 0 0112 21c-2.17 0-4.207-.576-5.963-1.584A6.062 6.062 0 016 18.719m12 0a5.971 5.971 0 00-.941-3.197m0 0A5.995 5.995 0 0012 12.75a5.995 5.995 0 00-5.058 2.772m0 0a3 3 0 00-4.681 2.72 8.986 8.986 0 003.74.477m.94-3.197a5.971 5.971 0 00-.94 3.197M15 6.75a3 3 0 11-6 0 3 3 0 016 0zm6 3a2.25 2.25 0 11-4.5 0 2.25 2.25 0 014.5 0zm-13.5 0a2.25 2.25 0 11-4.5 0 2.25 2.25 0 014.5 0z" />
                            </svg>
                        }
                    />
                    <StatCard
                        label="Laki-laki"
                        value={totalLaki}
                        hint={siswa.length > 0 ? `${Math.round((totalLaki / siswa.length) * 100)}% dari total` : "Belum ada data"}
                        tone="info"
                        icon={
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" />
                            </svg>
                        }
                    />
                    <StatCard
                        label="Perempuan"
                        value={totalPerempuan}
                        hint={siswa.length > 0 ? `${Math.round((totalPerempuan / siswa.length) * 100)}% dari total` : "Belum ada data"}
                        tone="purple"
                        icon={
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" />
                            </svg>
                        }
                    />
                    <StatCard
                        label={showAlumni ? "Angkatan Terdata" : "Kontak WA Ortu"}
                        value={showAlumni ? availableTahunLulus.length : totalWithWa}
                        hint={
                            showAlumni
                                ? alumniTahunFilter === "all"
                                    ? "Semua tahun kelulusan"
                                    : `Filter: ${alumniTahunFilter}`
                                : siswa.length > 0
                                    ? `${Math.round((totalWithWa / siswa.length) * 100)}% memiliki no. HP`
                                    : "Belum ada kontak"
                        }
                        tone="success"
                        icon={
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 6.75c0 8.284 6.716 15 15 15h2.25a2.25 2.25 0 002.25-2.25v-1.372c0-.516-.351-.966-.852-1.091l-4.423-1.106c-.44-.11-.902.055-1.173.417l-.97 1.293c-.282.376-.769.542-1.21.38a12.035 12.035 0 01-7.143-7.143c-.162-.441.004-.928.38-1.21l1.293-.97c.363-.271.527-.734.417-1.173L6.963 3.102a1.125 1.125 0 00-1.091-.852H4.5A2.25 2.25 0 002.25 4.5v2.25z" />
                            </svg>
                        }
                    />
                </div>
            )}

            {/* Filter & Search Toolbar */}
            <div className="surface-card p-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="relative flex-1 w-full max-w-md self-start sm:self-center">
                        <svg
                            className="w-4 h-4 text-[var(--ink-subtle)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="currentColor"
                            strokeWidth={2}
                        >
                            <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
                        </svg>
                        <input
                            type="text"
                            aria-label="Cari siswa berdasarkan nama atau NIS"
                            placeholder={showAlumni ? "Cari nama, NIS, atau orang tua alumni..." : "Cari nama, NIS, atau nama orang tua..."}
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            className="input-field pl-9 pr-8"
                        />
                        {searchQuery && (
                            <button
                                type="button"
                                onClick={() => setSearchQuery("")}
                                aria-label="Hapus pencarian"
                                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-[var(--ink-primary)] p-0.5 rounded cursor-pointer"
                            >
                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                                </svg>
                            </button>
                        )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                        {showAlumni ? (
                            <div className="inline-flex items-center gap-2">
                                <label htmlFor="alumni-tahun-filter" className="text-xs font-semibold text-[var(--ink-muted)] uppercase tracking-wider shrink-0">
                                    Angkatan
                                </label>
                                <select
                                    id="alumni-tahun-filter"
                                    value={alumniTahunFilter}
                                    onChange={(e) => setAlumniTahunFilter(e.target.value)}
                                    className="input-field w-auto min-w-[160px] font-semibold cursor-pointer"
                                >
                                    <option value="all">Semua Angkatan</option>
                                    {availableTahunLulus.map((thn) => (
                                        <option key={thn} value={thn}>
                                            Lulus {thn}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        ) : activeTab === "aktif" ? (
                            <>
                                <div className="inline-flex items-center gap-2">
                                    <label
                                        htmlFor="siswa-ta-filter"
                                        className="text-xs font-semibold text-[var(--ink-muted)] uppercase tracking-wider shrink-0"
                                    >
                                        TA
                                    </label>
                                    <select
                                        id="siswa-ta-filter"
                                        aria-label="Filter tahun ajaran siswa"
                                        value={effectiveTahunAjaran}
                                        onChange={(e) => setSelectedTahunAjaran(e.target.value)}
                                        className="input-field !w-auto min-w-[140px] font-mono tabular-nums font-semibold cursor-pointer"
                                    >
                                        {tahunAjaranOptions.map((ta) => (
                                            <option key={ta} value={ta}>
                                                {ta === activeTahunAjaran ? `${ta} (Aktif)` : ta}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                                {canSelectKelas ? (
                                    <SelectKelas value={kelas} onChange={setKelas} />
                                ) : (
                                    <StatusBadge tone="brand" size="md">
                                        Wali Kelas {kelas}
                                    </StatusBadge>
                                )}
                            </>
                        ) : null}
                    </div>
                </div>
            </div>

            {/* Data Table */}
            {loading ? (
                <TableSkeleton rows={6} cols={showAlumni ? 5 : 7} />
            ) : displayedSiswa.length === 0 ? (
                <div className="surface-card">
                    <EmptyState
                        title={
                            searchQuery
                                ? "Tidak ada siswa yang cocok"
                                : showAlumni
                                    ? "Belum ada data alumni"
                                    : showNonaktif
                                        ? "Tidak ada siswa nonaktif"
                                        : `Belum ada data siswa di Kelas ${kelas}`
                        }
                        description={
                            searchQuery
                                ? `Pencarian "${searchQuery}" tidak menemukan hasil. Coba kata kunci NIS atau nama lain.`
                                : showAlumni
                                    ? "Data alumni akan terisi otomatis saat proses kenaikan kelas akhir tahun dijalankan."
                                    : showNonaktif
                                        ? "Siswa yang dinonaktifkan saat sinkronisasi Excel akan muncul di arsip ini."
                                        : isAdmin
                                            ? "Tambahkan siswa secara manual atau gunakan fitur Import Excel untuk mengisi daftar kelas."
                                            : "Hubungi administrator sekolah untuk menambahkan daftar siswa kelas ini."
                        }
                        action={
                            searchQuery ? (
                                <Button variant="outline" size="sm" onClick={() => setSearchQuery("")}>
                                    Reset Pencarian
                                </Button>
                            ) : isAdmin && activeTab === "aktif" && !isHistoricalYear ? (
                                <Button
                                    variant="primary"
                                    size="sm"
                                    onClick={() => {
                                        setEditingSiswa(null)
                                        setShowModal(true)
                                    }}
                                >
                                    + Tambah Siswa Pertama
                                </Button>
                            ) : undefined
                        }
                    />
                </div>
            ) : (
                <div className="surface-card overflow-hidden">
                    <div className="overflow-x-auto">
                        <table className="table-ledger">
                            <thead>
                                <tr>
                                    <th className="w-12 text-center">No</th>
                                    <th className="w-28">NIS</th>
                                    <th>Nama Siswa</th>
                                    <th className="w-16 text-center">L/P</th>
                                    {showNonaktif && <th className="w-24 text-center">Kelas</th>}
                                    {showAlumni ? (
                                        <th>Tahun Kelulusan</th>
                                    ) : (
                                        <>
                                            <th>Alamat</th>
                                            <th>Nama Ortu</th>
                                            <th>No. HP / WA Ortu</th>
                                        </>
                                    )}
                                    {canEditSiswa && <th className="text-right w-36">Aksi</th>}
                                </tr>
                            </thead>
                            <tbody>
                                {displayedSiswa.map((s, i) => (
                                    <tr key={s.id}>
                                        <td className="text-center text-[var(--ink-muted)] tabular-nums">{i + 1}</td>
                                        <td className="font-mono text-xs font-semibold text-[var(--ink-primary)] tabular-nums">
                                            {s.nis}
                                        </td>
                                        <td>
                                            <span className="font-semibold text-[var(--ink-primary)]">{s.nama}</span>
                                        </td>
                                        <td className="text-center">
                                            <StatusBadge tone={s.jenisKelamin === "L" ? "info" : "purple"} size="xs">
                                                {s.jenisKelamin}
                                            </StatusBadge>
                                        </td>
                                        {showNonaktif && (
                                            <td className="text-center">
                                                <StatusBadge tone="neutral" size="xs">
                                                    Kelas {s.kelas || "-"}
                                                </StatusBadge>
                                            </td>
                                        )}
                                        {showAlumni ? (
                                            <td>
                                                <StatusBadge tone="warning" dot>
                                                    Angkatan {s.tahunLulus || "-"}
                                                </StatusBadge>
                                            </td>
                                        ) : (
                                            <>
                                                <td className="text-[var(--ink-muted)] max-w-[180px] truncate" title={s.alamat || ""}>
                                                    {s.alamat || "-"}
                                                </td>
                                                <td className="text-[var(--ink-secondary)] max-w-[160px] truncate" title={s.namaOrtu || ""}>
                                                    {s.namaOrtu || "-"}
                                                </td>
                                                <td className="font-mono text-xs tabular-nums whitespace-nowrap">
                                                    {s.noHp ? (
                                                        (() => {
                                                            const wa = buildParentWaUrl(
                                                                s.noHp,
                                                                `Assalamu'alaikum / Selamat pagi Bapak/Ibu ${s.namaOrtu || "Orang Tua/Wali"} dari ${s.nama} (Kelas ${s.kelas || kelas} ${schoolSettings.namaSekolah}).`
                                                            )
                                                            return wa ? (
                                                                <a
                                                                    href={wa}
                                                                    target="_blank"
                                                                    rel="noopener noreferrer"
                                                                    className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-teal-50 text-teal-800 border border-teal-200/80 hover:bg-teal-100 transition-colors font-medium"
                                                                    title="Kirim pesan WhatsApp ke orang tua"
                                                                >
                                                                    <svg className="w-3.5 h-3.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                                                        <path strokeLinecap="round" strokeLinejoin="round" d="M8.625 12a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0H8.25m4.125 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0H12m4.125 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0h-.375M21 12c0 4.556-4.03 8.25-9 8.25a9.764 9.764 0 01-2.555-.337A5.972 5.972 0 015.41 20.97a5.969 5.969 0 01-.474-.065 4.48 4.48 0 00.978-2.025c.09-.457-.133-.901-.467-1.226C3.93 16.178 3 14.189 3 12c0-4.556 4.03-8.25 9-8.25s9 3.694 9 8.25z" />
                                                                    </svg>
                                                                    <span>{s.noHp}</span>
                                                                </a>
                                                            ) : (
                                                                <span className="text-[var(--ink-muted)]">{s.noHp}</span>
                                                            )
                                                        })()
                                                    ) : (
                                                        <span className="text-[var(--ink-subtle)]">-</span>
                                                    )}
                                                </td>
                                            </>
                                        )}
                                        {canEditSiswa && (
                                            <td className="text-right">
                                                <div className="inline-flex items-center justify-end gap-1.5">
                                                    {showNonaktif && isAdmin && (
                                                        <Button
                                                            variant="success"
                                                            size="sm"
                                                            loading={reactivatingId === s.id}
                                                            onClick={() => handleReactivate(s)}
                                                        >
                                                            Aktifkan
                                                        </Button>
                                                    )}
                                                    {(activeTab === "aktif" || isAdmin) && (
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setEditingSiswa(s)
                                                                setShowModal(true)
                                                            }}
                                                            className="px-2.5 py-1 text-xs font-semibold text-[var(--brand-primary)] bg-[var(--brand-soft)] hover:bg-[#dceaf3] rounded-lg transition-colors cursor-pointer"
                                                        >
                                                            Edit
                                                        </button>
                                                    )}
                                                    {isAdmin && (
                                                        <button
                                                            type="button"
                                                            onClick={() => setPendingDelete(s)}
                                                            className="px-2.5 py-1 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-lg transition-colors cursor-pointer"
                                                        >
                                                            Hapus
                                                        </button>
                                                    )}
                                                </div>
                                            </td>
                                        )}
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {/* Add/Edit Modal */}
            <SiswaModal
                isOpen={showModal && !isHistoricalYear && (isAdmin || (isGuru && kelas === userKelas))}
                siswa={editingSiswa}
                kelas={kelas}
                isAdmin={isAdmin}
                onClose={() => {
                    setShowModal(false)
                    setEditingSiswa(null)
                }}
                onSave={() => {
                    setShowModal(false)
                    setEditingSiswa(null)
                    fetchSiswa()
                }}
            />

            {/* Import Preview Modal */}
            <Modal
                isOpen={showImportModal && isAdmin}
                onClose={() => {
                    if (importing) return
                    setShowImportModal(false)
                    setConfirmReplaceImport(false)
                }}
                title={`Preview Import (${importData.length} siswa)`}
                description={
                    importAllClasses
                        ? "Mode multi-kelas terdeteksi dari kolom Kelas (Kelas 1–6)"
                        : `Target impor: Siswa Aktif Kelas ${kelas}`
                }
                maxWidth="4xl"
            >
                <div className="space-y-4">
                    {importAllClasses && (
                        <div className="flex flex-wrap gap-2 p-3 rounded-xl bg-[var(--brand-soft)] border border-[#cfe0ec]">
                            {[1, 2, 3, 4, 5, 6].map((k) => {
                                const count = importData.filter((s) => s.kelas === k).length
                                if (count === 0) return null
                                return (
                                    <StatusBadge key={k} tone="brand" size="md">
                                        Kelas {k}: {count} siswa
                                    </StatusBadge>
                                )
                            })}
                        </div>
                    )}

                    <div className="border border-[var(--border-subtle)] rounded-xl overflow-hidden max-h-[45vh] overflow-y-auto">
                        <table className="table-ledger">
                            <thead>
                                <tr>
                                    <th className="w-12 text-center">No</th>
                                    {importAllClasses && <th className="w-20 text-center">Kelas</th>}
                                    <th>NIS</th>
                                    <th>Nama</th>
                                    <th className="w-16 text-center">L/P</th>
                                </tr>
                            </thead>
                            <tbody>
                                {importData.map((s, i) => (
                                    <tr key={`${s.nis}-${i}`}>
                                        <td className="text-center text-[var(--ink-muted)] tabular-nums">{i + 1}</td>
                                        {importAllClasses && (
                                            <td className="text-center">
                                                <StatusBadge tone="brand" size="xs">Kls {s.kelas}</StatusBadge>
                                            </td>
                                        )}
                                        <td className="font-mono text-xs tabular-nums">{s.nis}</td>
                                        <td className="font-medium text-[var(--ink-primary)]">{s.nama}</td>
                                        <td className="text-center">{s.jenisKelamin}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>

                    {confirmReplaceImport && (
                        <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 leading-relaxed">
                            <strong>Konfirmasi Sinkronisasi Penuh:</strong> Siswa aktif{" "}
                            {importAllClasses ? "di semua kelas" : `di Kelas ${kelas}`} yang NIS-nya tidak ada di file Excel akan{" "}
                            <strong>dinonaktifkan</strong> (histori absensi &amp; nilai tetap tersimpan aman). Klik tombol merah sekali lagi untuk melanjutkan.
                        </div>
                    )}

                    <div className="flex flex-wrap items-center justify-end gap-2.5 pt-3 border-t border-[var(--border-subtle)]">
                        <Button
                            variant="outline"
                            disabled={importing}
                            onClick={() => {
                                setShowImportModal(false)
                                setConfirmReplaceImport(false)
                            }}
                        >
                            Batal
                        </Button>
                        <Button
                            variant="primary"
                            loading={importing && !confirmReplaceImport}
                            disabled={importing}
                            onClick={() => {
                                setConfirmReplaceImport(false)
                                handleImport(false)
                            }}
                        >
                            Tambahkan Data
                        </Button>
                        <Button
                            variant="danger"
                            loading={importing && confirmReplaceImport}
                            disabled={importing}
                            onClick={() => handleImport(true)}
                        >
                            {confirmReplaceImport
                                ? "Ya, Sinkronkan & Nonaktifkan Sisa"
                                : importAllClasses
                                    ? "Sinkronkan Semua Kelas"
                                    : "Sinkronkan Kelas Ini"}
                        </Button>
                    </div>
                </div>
            </Modal>

            <ConfirmDialog
                open={pendingDelete !== null}
                title="Hapus Data Siswa"
                message={`Hapus data "${pendingDelete?.nama || ""}" secara permanen?\n\nRiwayat absensi dan nilai siswa ini akan ikut terhapus.`}
                confirmLabel="Hapus Siswa"
                variant="danger"
                loading={deleting}
                onConfirm={executeDelete}
                onCancel={() => setPendingDelete(null)}
            />
        </div>
    )
}

function SiswaModal({
    isOpen,
    siswa,
    kelas,
    isAdmin,
    onClose,
    onSave,
}: {
    isOpen: boolean
    siswa: Siswa | null
    kelas: number
    isAdmin: boolean
    onClose: () => void
    onSave: () => void
}) {
    const [form, setForm] = useState({
        nis: "",
        nama: "",
        jenisKelamin: "L",
        alamat: "",
        namaOrtu: "",
        noHp: "",
        kelas,
        status: "aktif",
    })
    const [loading, setLoading] = useState(false)

    useEffect(() => {
        if (!isOpen) return
        setForm({
            nis: siswa?.nis || "",
            nama: siswa?.nama || "",
            jenisKelamin: siswa?.jenisKelamin || "L",
            alamat: siswa?.alamat || "",
            namaOrtu: siswa?.namaOrtu || "",
            noHp: siswa?.noHp || "",
            kelas: siswa?.kelas ?? kelas,
            status: siswa?.status || "aktif",
        })
    }, [isOpen, siswa, kelas])

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault()
        if (loading) return
        setLoading(true)
        try {
            const url = siswa ? `/api/siswa/${siswa.id}` : "/api/siswa"
            const method = siswa ? "PUT" : "POST"
            const payload = siswa && isAdmin
                ? {
                      nis: form.nis,
                      nama: form.nama,
                      jenisKelamin: form.jenisKelamin,
                      alamat: form.alamat,
                      namaOrtu: form.namaOrtu,
                      noHp: form.noHp,
                      kelas: form.kelas,
                      status: form.status,
                  }
                : {
                      nis: form.nis,
                      nama: form.nama,
                      jenisKelamin: form.jenisKelamin,
                      alamat: form.alamat,
                      namaOrtu: form.namaOrtu,
                      noHp: form.noHp,
                      kelas,
                  }
            const res = await fetch(url, {
                method,
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload),
            })
            if (res.ok) {
                toast.success(siswa ? "Data siswa diperbarui!" : "Siswa berhasil ditambahkan!")
                onSave()
            } else {
                const error = await res.json().catch(() => null)
                toast.error(error?.error || "Gagal menyimpan data siswa")
            }
        } catch {
            toast.error("Terjadi kesalahan saat menyimpan")
        } finally {
            setLoading(false)
        }
    }

    return (
        <Modal
            isOpen={isOpen}
            onClose={() => {
                if (!loading) onClose()
            }}
            title={siswa ? "Edit Data Siswa" : "Tambah Siswa Baru"}
            description={`Target kelas: Kelas ${isAdmin && siswa ? form.kelas : kelas}`}
            maxWidth="md"
        >
            <form onSubmit={handleSubmit} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                        <label htmlFor="siswa-nis" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                            NIS {!isAdmin && <span className="text-[var(--ink-subtle)] font-normal">(Terkunci)</span>}
                        </label>
                        <input
                            id="siswa-nis"
                            type="text"
                            value={form.nis}
                            disabled={!isAdmin}
                            onChange={(e) => setForm({ ...form, nis: e.target.value })}
                            className="input-field font-mono tabular-nums"
                            placeholder="0001"
                            required
                        />
                    </div>
                    <div>
                        <label htmlFor="siswa-jk" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                            Jenis Kelamin
                        </label>
                        <select
                            id="siswa-jk"
                            value={form.jenisKelamin}
                            onChange={(e) => setForm({ ...form, jenisKelamin: e.target.value })}
                            className="input-field cursor-pointer"
                        >
                            <option value="L">Laki-laki (L)</option>
                            <option value="P">Perempuan (P)</option>
                        </select>
                    </div>
                </div>

                <div>
                    <label htmlFor="siswa-nama" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                        Nama Lengkap
                    </label>
                    <input
                        id="siswa-nama"
                        type="text"
                        value={form.nama}
                        onChange={(e) => setForm({ ...form, nama: e.target.value })}
                        className="input-field"
                        placeholder="Nama lengkap sesuai akta/rapor"
                        required
                    />
                </div>

                {isAdmin && siswa && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 p-3.5 rounded-xl bg-slate-50/80 border border-[var(--border-subtle)]">
                        <div>
                            <label htmlFor="siswa-kelas" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                Kelas (Pindah Kelas)
                            </label>
                            <select
                                id="siswa-kelas"
                                value={form.kelas}
                                onChange={(e) => setForm({ ...form, kelas: Number(e.target.value) })}
                                className="input-field cursor-pointer"
                            >
                                {[1, 2, 3, 4, 5, 6].map((k) => (
                                    <option key={k} value={k}>
                                        Kelas {k}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label htmlFor="siswa-status" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                Status Siswa
                            </label>
                            <select
                                id="siswa-status"
                                value={form.status}
                                onChange={(e) => setForm({ ...form, status: e.target.value })}
                                className="input-field cursor-pointer"
                            >
                                <option value="aktif">Aktif</option>
                                <option value="nonaktif">Nonaktif</option>
                                <option value="alumni">Alumni</option>
                            </select>
                        </div>
                    </div>
                )}

                <div>
                    <label htmlFor="siswa-alamat" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                        Alamat
                    </label>
                    <textarea
                        id="siswa-alamat"
                        value={form.alamat}
                        onChange={(e) => setForm({ ...form, alamat: e.target.value })}
                        className="input-field"
                        rows={2}
                        placeholder="Kp. / Jl., RT/RW, Desa..."
                    />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                        <label htmlFor="siswa-ortu" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                            Nama Orang Tua / Wali
                        </label>
                        <input
                            id="siswa-ortu"
                            type="text"
                            value={form.namaOrtu}
                            onChange={(e) => setForm({ ...form, namaOrtu: e.target.value })}
                            className="input-field"
                            placeholder="Nama ayah/ibu/wali"
                        />
                    </div>
                    <div>
                        <label htmlFor="siswa-hp" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                            No. HP / WhatsApp
                        </label>
                        <input
                            id="siswa-hp"
                            type="text"
                            value={form.noHp}
                            onChange={(e) => setForm({ ...form, noHp: e.target.value })}
                            className="input-field font-mono tabular-nums"
                            placeholder="08xxxxxxxxxx"
                        />
                    </div>
                </div>

                <div className="flex justify-end gap-2.5 pt-4 border-t border-[var(--border-subtle)]">
                    <Button variant="outline" disabled={loading} onClick={onClose}>
                        Batal
                    </Button>
                    <Button type="submit" variant="primary" loading={loading}>
                        {siswa ? "Simpan Perubahan" : "Simpan Siswa"}
                    </Button>
                </div>
            </form>
        </Modal>
    )
}
