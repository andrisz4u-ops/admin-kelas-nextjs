"use client"

import { useSession } from "next-auth/react"
import { useEffect, useState } from "react"
import toast from "react-hot-toast"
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
} from "@/components/ui"
import type { StatusTone } from "@/components/ui"

interface Aset {
    id: string
    namaAset: string
    kib: string
    kategori: string
    jumlah: number
    kondisi: string
    lokasi: string | null
    tahunPerolehan: number
    sumberDana: string
    hargaPerolehan: number
    nilaiPerUnit: number | null
    buktiKepemilikan: string | null
    tanggalBeli: string | null
    keterangan: string | null
}

const KIB_OPTIONS = [
    { value: "A", short: "Tanah", label: "KIB A - Tanah" },
    { value: "B", short: "Peralatan & Mesin", label: "KIB B - Peralatan & Mesin" },
    { value: "C", short: "Gedung & Bangunan", label: "KIB C - Gedung & Bangunan" },
    { value: "D", short: "Jalan & Jaringan", label: "KIB D - Jalan, Irigasi & Jaringan" },
    { value: "E", short: "Aset Tetap Lainnya", label: "KIB E - Aset Tetap Lainnya" },
]

const KATEGORI_PER_KIB: Record<string, string[]> = {
    A: ["Tanah Sekolah", "Tanah Lapangan", "Lainnya"],
    B: ["Perabot", "Elektronik", "Alat Olahraga", "Alat Praktik", "Kendaraan", "Mesin", "Lainnya"],
    C: ["Ruang Kelas", "Ruang Kantor", "Pagar", "Jamban/WC", "Gudang", "Lainnya"],
    D: ["Instalasi Listrik", "Jaringan Internet", "Drainase", "Pipa Air", "Lainnya"],
    E: ["Buku Perpustakaan", "Koleksi Seni", "Hewan/Tumbuhan", "Software", "Lainnya"],
}

const SUMBER_DANA = ["BOS Reguler", "BOS Kinerja", "Hibah Pusat", "Hibah Pemda", "Komite", "Lainnya"]
const KONDISI_ASET = ["Baik", "Rusak Ringan", "Rusak Berat"]

function getKondisiTone(kondisi: string): StatusTone {
    switch (kondisi) {
        case "Baik":
            return "success"
        case "Rusak Ringan":
            return "warning"
        case "Rusak Berat":
            return "danger"
        default:
            return "neutral"
    }
}

function getKibTone(kib: string): StatusTone {
    switch (kib) {
        case "A":
            return "success"
        case "B":
            return "brand"
        case "C":
            return "warning"
        case "D":
            return "purple"
        case "E":
            return "info"
        default:
            return "neutral"
    }
}

function formatCompactRupiah(amount: number): string {
    if (amount >= 1_000_000_000) return `Rp ${(amount / 1_000_000_000).toFixed(2)} M`
    if (amount >= 1_000_000) return `Rp ${(amount / 1_000_000).toFixed(1)} jt`
    return `Rp ${amount.toLocaleString("id-ID")}`
}

export default function AsetPage() {
    const { data: session } = useSession()
    const isAdmin = session?.user?.role === "admin"

    const [asetList, setAsetList] = useState<Aset[]>([])
    const [loading, setLoading] = useState(true)
    const [searchQuery, setSearchQuery] = useState("")
    const [filterKib, setFilterKib] = useState("")
    const [filterKondisi, setFilterKondisi] = useState("")
    const [filterSumberDana, setFilterSumberDana] = useState("")
    const [currentPage, setCurrentPage] = useState(1)
    const itemsPerPage = 10

    const [showModal, setShowModal] = useState(false)
    const [editingAset, setEditingAset] = useState<Aset | null>(null)
    const [saving, setSaving] = useState(false)
    const [exporting, setExporting] = useState(false)
    const [importing, setImporting] = useState(false)

    const [pendingDelete, setPendingDelete] = useState<Aset | null>(null)
    const [deleting, setDeleting] = useState(false)

    const currentYear = new Date().getFullYear()
    const [formData, setFormData] = useState({
        namaAset: "",
        kib: "B",
        kategori: "Perabot",
        jumlah: "1",
        kondisi: "Baik",
        lokasi: "",
        tahunPerolehan: currentYear.toString(),
        sumberDana: "BOS Reguler",
        hargaPerolehan: "",
        nilaiPerUnit: "",
        buktiKepemilikan: "",
        tanggalBeli: "",
        keterangan: "",
    })

    const fetchAset = async () => {
        try {
            const res = await fetch("/api/aset", { cache: "no-store" })
            if (res.ok) {
                const data = await res.json()
                setAsetList(Array.isArray(data) ? data : [])
            } else {
                toast.error("Gagal memuat data aset")
            }
        } catch (error) {
            console.error("Error fetching aset:", error)
            toast.error("Gagal memuat data aset")
        } finally {
            setLoading(false)
        }
    }

    useEffect(() => {
        fetchAset()
    }, [])

    const resetForm = () => {
        setFormData({
            namaAset: "",
            kib: "B",
            kategori: "Perabot",
            jumlah: "1",
            kondisi: "Baik",
            lokasi: "",
            tahunPerolehan: currentYear.toString(),
            sumberDana: "BOS Reguler",
            hargaPerolehan: "",
            nilaiPerUnit: "",
            buktiKepemilikan: "",
            tanggalBeli: "",
            keterangan: "",
        })
    }

    const closeModal = () => {
        if (saving) return
        setShowModal(false)
        setEditingAset(null)
        resetForm()
    }

    const handleKibChange = (nextKib: string) => {
        const kategoriList = KATEGORI_PER_KIB[nextKib] || []
        setFormData((prev) => ({
            ...prev,
            kib: nextKib,
            kategori: kategoriList.includes(prev.kategori) ? prev.kategori : kategoriList[0] || "",
        }))
    }

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault()
        if (saving) return
        setSaving(true)

        const payload = {
            namaAset: formData.namaAset.trim(),
            kib: formData.kib,
            kategori: formData.kategori,
            jumlah: parseInt(formData.jumlah, 10) || 1,
            kondisi: formData.kondisi,
            lokasi: formData.lokasi.trim() || null,
            tahunPerolehan: parseInt(formData.tahunPerolehan, 10),
            sumberDana: formData.sumberDana,
            hargaPerolehan: parseFloat(formData.hargaPerolehan) || 0,
            nilaiPerUnit: formData.nilaiPerUnit !== "" ? parseFloat(formData.nilaiPerUnit) : null,
            buktiKepemilikan: formData.buktiKepemilikan.trim() || null,
            tanggalBeli: formData.tanggalBeli || null,
            keterangan: formData.keterangan.trim() || null,
        }

        try {
            const res = editingAset
                ? await fetch(`/api/aset/${editingAset.id}`, {
                      method: "PUT",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify(payload),
                  })
                : await fetch("/api/aset", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify(payload),
                  })

            if (!res.ok) {
                const err = await res.json().catch(() => null)
                toast.error(err?.error || "Gagal menyimpan aset")
                return
            }

            toast.success(editingAset ? "Aset berhasil diperbarui" : "Aset berhasil ditambahkan")
            setShowModal(false)
            setEditingAset(null)
            resetForm()
            fetchAset()
        } catch (error) {
            console.error("Error saving aset:", error)
            toast.error("Terjadi kesalahan saat menyimpan aset")
        } finally {
            setSaving(false)
        }
    }

    const handleEdit = (aset: Aset) => {
        setEditingAset(aset)
        setFormData({
            namaAset: aset.namaAset,
            kib: aset.kib,
            kategori: aset.kategori,
            jumlah: aset.jumlah.toString(),
            kondisi: aset.kondisi,
            lokasi: aset.lokasi || "",
            tahunPerolehan: aset.tahunPerolehan.toString(),
            sumberDana: aset.sumberDana,
            hargaPerolehan: aset.hargaPerolehan.toString(),
            nilaiPerUnit: aset.nilaiPerUnit != null ? aset.nilaiPerUnit.toString() : "",
            buktiKepemilikan: aset.buktiKepemilikan || "",
            tanggalBeli: aset.tanggalBeli ? aset.tanggalBeli.split("T")[0] : "",
            keterangan: aset.keterangan || "",
        })
        setShowModal(true)
    }

    const executeDelete = async () => {
        if (!pendingDelete) return
        setDeleting(true)
        try {
            const res = await fetch(`/api/aset/${pendingDelete.id}`, { method: "DELETE" })
            if (res.ok) {
                toast.success(`"${pendingDelete.namaAset}" berhasil dihapus`)
                setPendingDelete(null)
                fetchAset()
            } else {
                const err = await res.json().catch(() => null)
                toast.error(err?.error || "Gagal menghapus aset")
            }
        } catch (error) {
            console.error("Error deleting aset:", error)
            toast.error("Gagal menghapus aset")
        } finally {
            setDeleting(false)
        }
    }

    const handleExport = async () => {
        if (exporting) return
        setExporting(true)
        try {
            const res = await fetch("/api/aset/export")
            if (res.ok) {
                const blob = await res.blob()
                const url = window.URL.createObjectURL(blob)
                const a = document.createElement("a")
                a.href = url
                a.download = "Data_Aset_Sekolah.xlsx"
                document.body.appendChild(a)
                a.click()
                window.URL.revokeObjectURL(url)
                document.body.removeChild(a)
                toast.success("Data aset KIB A–E berhasil diexport")
            } else {
                toast.error("Gagal export data aset")
            }
        } catch (error) {
            console.error("Error exporting:", error)
            toast.error("Gagal export data aset")
        } finally {
            setExporting(false)
        }
    }

    const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0]
        e.target.value = ""
        if (!file || importing) return

        setImporting(true)
        const uploadData = new FormData()
        uploadData.append("file", file)

        try {
            const res = await fetch("/api/aset/import", {
                method: "POST",
                body: uploadData,
            })
            const data = await res.json().catch(() => ({}))
            if (res.ok) {
                toast.success(data.message || `Berhasil import ${data.imported ?? 0} aset`)
                fetchAset()
            } else {
                toast.error(data.error || "Gagal import data aset")
            }
        } catch (error) {
            console.error("Error importing:", error)
            toast.error("Gagal import data aset")
        } finally {
            setImporting(false)
        }
    }

    const filteredAset = asetList.filter((aset) => {
        const q = searchQuery.toLowerCase().trim()
        const matchSearch =
            !q ||
            aset.namaAset.toLowerCase().includes(q) ||
            (aset.lokasi && aset.lokasi.toLowerCase().includes(q)) ||
            (aset.buktiKepemilikan && aset.buktiKepemilikan.toLowerCase().includes(q)) ||
            aset.kategori.toLowerCase().includes(q)
        const matchKib = !filterKib || aset.kib === filterKib
        const matchKondisi = !filterKondisi || aset.kondisi === filterKondisi
        const matchSumberDana = !filterSumberDana || aset.sumberDana === filterSumberDana
        return matchSearch && matchKib && matchKondisi && matchSumberDana
    })

    const totalPages = Math.max(1, Math.ceil(filteredAset.length / itemsPerPage))

    useEffect(() => {
        if (currentPage > totalPages) {
            setCurrentPage(totalPages)
        }
    }, [currentPage, totalPages])

    const startIndex = (currentPage - 1) * itemsPerPage
    const paginatedAset = filteredAset.slice(startIndex, startIndex + itemsPerPage)
    const hasActiveFilters = Boolean(searchQuery || filterKib || filterKondisi || filterSumberDana)

    const totalUnit = asetList.reduce((acc, a) => acc + a.jumlah, 0)
    const totalNilai = asetList.reduce((acc, a) => acc + a.hargaPerolehan * a.jumlah, 0)
    const baikCount = asetList.filter((a) => a.kondisi === "Baik").length
    const rusakRinganCount = asetList.filter((a) => a.kondisi === "Rusak Ringan").length
    const rusakBeratCount = asetList.filter((a) => a.kondisi === "Rusak Berat").length

    const activeKategoriOptions = (() => {
        const base = KATEGORI_PER_KIB[formData.kib] || []
        if (formData.kategori && !base.includes(formData.kategori)) {
            return [formData.kategori, ...base]
        }
        return base
    })()

    return (
        <div className="space-y-6">
            <PageHeader
                eyebrow="Inventaris Sarana & Prasarana"
                title="Data Aset Sekolah (KIB A–E)"
                description="Kartu Inventaris Barang sekolah meliputi tanah, peralatan, bangunan, jaringan, dan aset tetap lainnya."
                actions={
                    isAdmin ? (
                        <>
                            <Button
                                variant="primary"
                                size="sm"
                                onClick={() => {
                                    resetForm()
                                    setEditingAset(null)
                                    setShowModal(true)
                                }}
                                icon={
                                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
                                    </svg>
                                }
                            >
                                Tambah Aset
                            </Button>
                            <Button variant="secondary" size="sm" loading={exporting} onClick={handleExport}>
                                Export KIB A–E
                            </Button>
                            <label
                                className={`inline-flex items-center justify-center font-semibold rounded-[10px] transition-all duration-150 border border-[var(--border-strong)] bg-white text-[var(--ink-secondary)] hover:bg-slate-50 hover:text-[var(--ink-primary)] hover:border-slate-400 shadow-2xs text-xs px-3 py-1.5 gap-1.5 min-h-[32px] ${
                                    importing ? "opacity-50 pointer-events-none" : "cursor-pointer"
                                }`}
                            >
                                <span>{importing ? "Mengimpor..." : "Import Excel"}</span>
                                <input
                                    type="file"
                                    accept=".xlsx,.xls"
                                    onChange={handleImport}
                                    disabled={importing}
                                    className="hidden"
                                />
                            </label>
                        </>
                    ) : undefined
                }
            />

            {/* Primary Summary StatCards */}
            {loading ? (
                <StatCardSkeleton count={4} />
            ) : (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                    <StatCard
                        label="Total Item Aset"
                        value={asetList.length}
                        hint={`${totalUnit.toLocaleString("id-ID")} total unit tercatat`}
                        tone="brand"
                        icon={
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M20.25 7.5l-.625 10.632a2.25 2.25 0 01-2.247 2.118H6.622a2.25 2.25 0 01-2.247-2.118L3.75 7.5M10 11.25h4M3.375 7.5h17.25c.621 0 1.125-.504 1.125-1.125v-1.5c0-.621-.504-1.125-1.125-1.125H3.375c-.621 0-1.125.504-1.125 1.125v1.5c0 .621.504 1.125 1.125 1.125z" />
                            </svg>
                        }
                    />
                    <StatCard
                        label="Estimasi Nilai Perolehan"
                        value={formatCompactRupiah(totalNilai)}
                        hint={`Rp ${totalNilai.toLocaleString("id-ID")}`}
                        tone="purple"
                        icon={
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 18.75a60.07 60.07 0 0115.797 2.101c.727.198 1.453-.342 1.453-1.096V18.75M3.75 4.5v.75A.75.75 0 013 6h-.75m0 0v-.375c0-.621.504-1.125 1.125-1.125H20.25M2.25 6v9m18-10.5v.75c0 .414.336.75.75.75h.75m-1.5-1.5h.375c.621 0 1.125.504 1.125 1.125v9.75c0 .621-.504 1.125-1.125 1.125h-.375m1.5-1.5H21a.75.75 0 00-.75.75v.75m0 0H3.75m0 0h-.375a1.125 1.125 0 01-1.125-1.125V15m1.5 1.5v-.75A.75.75 0 003 15h-.75M15 10.5a3 3 0 11-6 0 3 3 0 016 0zm3 0h.008v.008H18V10.5zm-12 0h.008v.008H6V10.5z" />
                            </svg>
                        }
                    />
                    <StatCard
                        label="Kondisi Baik"
                        value={baikCount}
                        hint={asetList.length > 0 ? `${Math.round((baikCount / asetList.length) * 100)}% layak pakai` : "Belum ada data"}
                        tone="success"
                        icon={
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                            </svg>
                        }
                    />
                    <StatCard
                        label="Perlu Perhatian"
                        value={rusakRinganCount + rusakBeratCount}
                        hint={`${rusakRinganCount} rusak ringan • ${rusakBeratCount} rusak berat`}
                        tone={rusakBeratCount > 0 ? "danger" : rusakRinganCount > 0 ? "warning" : "neutral"}
                        icon={
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
                            </svg>
                        }
                    />
                </div>
            )}

            {/* Interactive KIB A-E Summary Cards */}
            {!loading && (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                    {KIB_OPTIONS.map((kib) => {
                        const items = asetList.filter((a) => a.kib === kib.value)
                        const active = filterKib === kib.value
                        return (
                            <button
                                key={kib.value}
                                type="button"
                                onClick={() => {
                                    setFilterKib(active ? "" : kib.value)
                                    setCurrentPage(1)
                                }}
                                className={`text-left p-3.5 rounded-[14px] border transition-all cursor-pointer ${
                                    active
                                        ? "bg-[var(--brand-soft)] border-[var(--brand-primary)] shadow-xs"
                                        : "bg-white border-[var(--border-subtle)] hover:border-[var(--border-strong)]"
                                }`}
                            >
                                <div className="flex items-center justify-between gap-2">
                                    <StatusBadge tone={getKibTone(kib.value)} size="xs">
                                        KIB {kib.value}
                                    </StatusBadge>
                                    <span className="font-mono text-base font-bold text-[var(--ink-primary)] tabular-nums">
                                        {items.length}
                                    </span>
                                </div>
                                <p className="text-xs font-medium text-[var(--ink-muted)] mt-2 truncate">{kib.short}</p>
                            </button>
                        )
                    })}
                </div>
            )}

            {/* Search & Filter Toolbar */}
            <div className="surface-card p-4">
                <div className="flex flex-col lg:flex-row lg:items-start gap-3">
                    <div className="relative flex-1 w-full self-start">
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
                            placeholder="Cari nama aset, kategori, lokasi, atau bukti kepemilikan..."
                            value={searchQuery}
                            onChange={(e) => {
                                setSearchQuery(e.target.value)
                                setCurrentPage(1)
                            }}
                            className="input-field pl-9 pr-8"
                        />
                        {searchQuery && (
                            <button
                                type="button"
                                onClick={() => {
                                    setSearchQuery("")
                                    setCurrentPage(1)
                                }}
                                aria-label="Hapus pencarian"
                                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-[var(--ink-primary)] cursor-pointer"
                            >
                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                                </svg>
                            </button>
                        )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2.5">
                        <select
                            aria-label="Filter jenis KIB"
                            value={filterKib}
                            onChange={(e) => {
                                setFilterKib(e.target.value)
                                setCurrentPage(1)
                            }}
                            className="input-field w-auto min-w-[155px] cursor-pointer"
                        >
                            <option value="">Semua KIB</option>
                            {KIB_OPTIONS.map((k) => (
                                <option key={k.value} value={k.value}>
                                    {k.label}
                                </option>
                            ))}
                        </select>
                        <select
                            aria-label="Filter kondisi aset"
                            value={filterKondisi}
                            onChange={(e) => {
                                setFilterKondisi(e.target.value)
                                setCurrentPage(1)
                            }}
                            className="input-field w-auto min-w-[140px] cursor-pointer"
                        >
                            <option value="">Semua Kondisi</option>
                            {KONDISI_ASET.map((k) => (
                                <option key={k} value={k}>
                                    {k}
                                </option>
                            ))}
                        </select>
                        <select
                            aria-label="Filter sumber dana"
                            value={filterSumberDana}
                            onChange={(e) => {
                                setFilterSumberDana(e.target.value)
                                setCurrentPage(1)
                            }}
                            className="input-field w-auto min-w-[145px] cursor-pointer"
                        >
                            <option value="">Semua Sumber</option>
                            {SUMBER_DANA.map((k) => (
                                <option key={k} value={k}>
                                    {k}
                                </option>
                            ))}
                        </select>
                        {hasActiveFilters && (
                            <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => {
                                    setSearchQuery("")
                                    setFilterKib("")
                                    setFilterKondisi("")
                                    setFilterSumberDana("")
                                    setCurrentPage(1)
                                }}
                            >
                                Reset
                            </Button>
                        )}
                    </div>
                </div>
            </div>

            {/* Table */}
            {loading ? (
                <TableSkeleton rows={6} cols={isAdmin ? 8 : 7} />
            ) : filteredAset.length === 0 ? (
                <div className="surface-card">
                    <EmptyState
                        title={hasActiveFilters ? "Tidak ada aset yang cocok" : "Belum ada data aset terdaftar"}
                        description={
                            hasActiveFilters
                                ? "Coba reset filter KIB, kondisi, atau sumber dana untuk melihat seluruh inventaris."
                                : isAdmin
                                    ? "Mulai catat aset KIB A–E sekolah secara manual atau impor dari spreadsheet Excel."
                                    : "Belum ada inventaris aset yang dicatat oleh administrator sekolah."
                        }
                        action={
                            hasActiveFilters ? (
                                <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => {
                                        setSearchQuery("")
                                        setFilterKib("")
                                        setFilterKondisi("")
                                        setFilterSumberDana("")
                                    }}
                                >
                                    Reset Filter
                                </Button>
                            ) : isAdmin ? (
                                <Button
                                    variant="primary"
                                    size="sm"
                                    onClick={() => {
                                        resetForm()
                                        setEditingAset(null)
                                        setShowModal(true)
                                    }}
                                >
                                    + Tambah Aset Pertama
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
                                    <th>Nama Aset &amp; Lokasi</th>
                                    <th className="text-center w-20">KIB</th>
                                    <th>Kategori</th>
                                    <th className="text-center w-20">Jml</th>
                                    <th className="text-center w-32">Kondisi</th>
                                    <th className="text-right">Harga Perolehan</th>
                                    <th>Sumber Dana</th>
                                    {isAdmin && <th className="text-right w-32">Aksi</th>}
                                </tr>
                            </thead>
                            <tbody>
                                {paginatedAset.map((aset) => (
                                    <tr key={aset.id}>
                                        <td>
                                            <p className="font-semibold text-[var(--ink-primary)]">{aset.namaAset}</p>
                                            <p className="text-xs text-[var(--ink-muted)] mt-0.5 tabular-nums">
                                                {aset.lokasi || "Lokasi belum diisi"} • Thn {aset.tahunPerolehan}
                                                {aset.buktiKepemilikan ? ` • ${aset.buktiKepemilikan}` : ""}
                                            </p>
                                        </td>
                                        <td className="text-center">
                                            <StatusBadge tone={getKibTone(aset.kib)} size="xs">
                                                KIB {aset.kib}
                                            </StatusBadge>
                                        </td>
                                        <td className="text-[var(--ink-secondary)]">{aset.kategori}</td>
                                        <td className="text-center font-mono font-semibold text-[var(--ink-primary)] tabular-nums">
                                            {aset.jumlah}
                                        </td>
                                        <td className="text-center">
                                            <StatusBadge tone={getKondisiTone(aset.kondisi)} dot size="xs">
                                                {aset.kondisi}
                                            </StatusBadge>
                                        </td>
                                        <td className="text-right font-mono text-xs font-semibold text-[var(--ink-primary)] tabular-nums whitespace-nowrap">
                                            Rp {aset.hargaPerolehan.toLocaleString("id-ID")}
                                        </td>
                                        <td className="text-xs text-[var(--ink-muted)] whitespace-nowrap">{aset.sumberDana}</td>
                                        {isAdmin && (
                                            <td className="text-right">
                                                <div className="inline-flex items-center gap-1.5">
                                                    <button
                                                        type="button"
                                                        onClick={() => handleEdit(aset)}
                                                        className="px-2.5 py-1 text-xs font-semibold text-[var(--brand-primary)] bg-[var(--brand-soft)] hover:bg-[#dceaf3] rounded-lg transition-colors cursor-pointer"
                                                    >
                                                        Edit
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => setPendingDelete(aset)}
                                                        className="px-2.5 py-1 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-lg transition-colors cursor-pointer"
                                                    >
                                                        Hapus
                                                    </button>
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

            {/* Pagination */}
            {filteredAset.length > itemsPerPage && (
                <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-1">
                    <p className="text-xs text-[var(--ink-muted)] tabular-nums">
                        Menampilkan {startIndex + 1}–{Math.min(startIndex + itemsPerPage, filteredAset.length)} dari{" "}
                        <strong className="text-[var(--ink-primary)]">{filteredAset.length}</strong> aset
                    </p>
                    <div className="flex items-center gap-1.5">
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                            disabled={currentPage === 1}
                        >
                            Sebelumnya
                        </Button>
                        <div className="flex items-center gap-1">
                            {Array.from({ length: totalPages }, (_, i) => i + 1)
                                .filter((page) => page === 1 || page === totalPages || Math.abs(page - currentPage) <= 1)
                                .map((page, idx, arr) => (
                                    <span key={page} className="flex items-center">
                                        {idx > 0 && arr[idx - 1] !== page - 1 && (
                                            <span className="px-1.5 text-xs text-[var(--ink-subtle)]">...</span>
                                        )}
                                        <button
                                            type="button"
                                            onClick={() => setCurrentPage(page)}
                                            className={`w-8 h-8 rounded-[10px] text-xs font-semibold tabular-nums transition-colors cursor-pointer ${
                                                currentPage === page
                                                    ? "bg-[var(--brand-primary)] text-white"
                                                    : "bg-white border border-[var(--border-subtle)] text-[var(--ink-secondary)] hover:bg-slate-50"
                                            }`}
                                        >
                                            {page}
                                        </button>
                                    </span>
                                ))}
                        </div>
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                            disabled={currentPage === totalPages}
                        >
                            Berikutnya
                        </Button>
                    </div>
                </div>
            )}

            {/* Add/Edit Modal */}
            <Modal
                isOpen={showModal}
                onClose={closeModal}
                title={editingAset ? "Edit Data Aset" : "Tambah Aset Baru"}
                description="Masukkan klasifikasi KIB, kondisi, sumber dana, dan nilai perolehan aset."
                maxWidth="2xl"
            >
                <form onSubmit={handleSubmit} className="space-y-4">
                    <div>
                        <label className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                            Nama Aset *
                        </label>
                        <input
                            type="text"
                            required
                            value={formData.namaAset}
                            onChange={(e) => setFormData({ ...formData, namaAset: e.target.value })}
                            className="input-field"
                            placeholder="Contoh: Meja Siswa Kayu Jati"
                        />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        <div>
                            <label className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                Jenis KIB *
                            </label>
                            <select
                                value={formData.kib}
                                onChange={(e) => handleKibChange(e.target.value)}
                                className="input-field cursor-pointer"
                            >
                                {KIB_OPTIONS.map((k) => (
                                    <option key={k.value} value={k.value}>
                                        {k.label}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                Kategori *
                            </label>
                            <select
                                value={formData.kategori}
                                onChange={(e) => setFormData({ ...formData, kategori: e.target.value })}
                                className="input-field cursor-pointer"
                            >
                                {activeKategoriOptions.map((k) => (
                                    <option key={k} value={k}>
                                        {k}
                                    </option>
                                ))}
                            </select>
                        </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                        <div>
                            <label className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                Jumlah
                            </label>
                            <input
                                type="number"
                                min="1"
                                value={formData.jumlah}
                                onChange={(e) => setFormData({ ...formData, jumlah: e.target.value })}
                                className="input-field font-mono tabular-nums"
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                Kondisi *
                            </label>
                            <select
                                value={formData.kondisi}
                                onChange={(e) => setFormData({ ...formData, kondisi: e.target.value })}
                                className="input-field cursor-pointer"
                            >
                                {KONDISI_ASET.map((k) => (
                                    <option key={k} value={k}>
                                        {k}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                Lokasi
                            </label>
                            <input
                                type="text"
                                value={formData.lokasi}
                                onChange={(e) => setFormData({ ...formData, lokasi: e.target.value })}
                                className="input-field"
                                placeholder="Ruang/lokasi"
                            />
                        </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        <div>
                            <label className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                Tahun Perolehan *
                            </label>
                            <input
                                type="number"
                                required
                                min="1900"
                                max={currentYear}
                                value={formData.tahunPerolehan}
                                onChange={(e) => setFormData({ ...formData, tahunPerolehan: e.target.value })}
                                className="input-field font-mono tabular-nums"
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                Sumber Dana *
                            </label>
                            <select
                                value={formData.sumberDana}
                                onChange={(e) => setFormData({ ...formData, sumberDana: e.target.value })}
                                className="input-field cursor-pointer"
                            >
                                {SUMBER_DANA.map((k) => (
                                    <option key={k} value={k}>
                                        {k}
                                    </option>
                                ))}
                            </select>
                        </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        <div>
                            <label className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                Harga Perolehan (Rp) *
                            </label>
                            <input
                                type="number"
                                required
                                min="0"
                                value={formData.hargaPerolehan}
                                onChange={(e) => setFormData({ ...formData, hargaPerolehan: e.target.value })}
                                className="input-field font-mono tabular-nums"
                                placeholder="Harga beli per unit"
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                Bukti Kepemilikan
                            </label>
                            <input
                                type="text"
                                value={formData.buktiKepemilikan}
                                onChange={(e) => setFormData({ ...formData, buktiKepemilikan: e.target.value })}
                                className="input-field"
                                placeholder="No. Faktur/Nota/Sertifikat"
                            />
                        </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        <div>
                            <label className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                Nilai Saat Ini / Unit (Rp)
                            </label>
                            <input
                                type="number"
                                min="0"
                                value={formData.nilaiPerUnit}
                                onChange={(e) => setFormData({ ...formData, nilaiPerUnit: e.target.value })}
                                className="input-field font-mono tabular-nums"
                                placeholder="Opsional"
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                Tanggal Beli
                            </label>
                            <input
                                type="date"
                                value={formData.tanggalBeli}
                                onChange={(e) => setFormData({ ...formData, tanggalBeli: e.target.value })}
                                className="input-field font-mono tabular-nums"
                            />
                        </div>
                    </div>
                    <div>
                        <label className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                            Keterangan
                        </label>
                        <textarea
                            value={formData.keterangan}
                            onChange={(e) => setFormData({ ...formData, keterangan: e.target.value })}
                            rows={2}
                            className="input-field"
                            placeholder="Catatan tambahan (opsional)"
                        />
                    </div>
                    <div className="flex justify-end gap-2.5 pt-4 border-t border-[var(--border-subtle)]">
                        <Button variant="outline" disabled={saving} onClick={closeModal}>
                            Batal
                        </Button>
                        <Button type="submit" variant="primary" loading={saving}>
                            {editingAset ? "Simpan Perubahan" : "Tambah Aset"}
                        </Button>
                    </div>
                </form>
            </Modal>

            <ConfirmDialog
                open={pendingDelete !== null}
                title="Hapus Data Aset"
                message={`Yakin ingin menghapus "${pendingDelete?.namaAset || ""}"? Tindakan ini tidak dapat dibatalkan.`}
                confirmLabel="Hapus Aset"
                variant="danger"
                loading={deleting}
                onConfirm={executeDelete}
                onCancel={() => setPendingDelete(null)}
            />
        </div>
    )
}
