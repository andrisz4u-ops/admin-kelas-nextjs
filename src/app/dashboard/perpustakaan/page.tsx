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

interface Buku {
    id: string
    judul: string
    penulis: string
    penerbit: string | null
    tahunTerbit: number | null
    isbn: string | null
    kategori: string
    kelas: number | null
    jumlahCopy: number
    lokasi: string | null
}

interface SearchResult {
    id: string
    judul: string
    penulis: string
    penerbit: string
    tahunTerbit: number | null
    isbn: string
    kategori: string
    thumbnail: string | null
}

const KATEGORI_BUKU = ["Fiksi", "Non-Fiksi", "Pelajaran", "Referensi", "Majalah"]

function getKategoriTone(kategori: string): StatusTone {
    switch (kategori) {
        case "Pelajaran":
            return "brand"
        case "Fiksi":
            return "purple"
        case "Non-Fiksi":
            return "info"
        case "Referensi":
            return "success"
        case "Majalah":
            return "warning"
        default:
            return "neutral"
    }
}

export default function PerpustakaanPage() {
    const { data: session } = useSession()
    const isAdmin = session?.user?.role === "admin"

    const [bukuList, setBukuList] = useState<Buku[]>([])
    const [loading, setLoading] = useState(true)
    const [searchQuery, setSearchQuery] = useState("")
    const [filterKategori, setFilterKategori] = useState("")
    const [filterKelas, setFilterKelas] = useState("")
    const [viewMode, setViewMode] = useState<"table" | "grid">("table")
    const [currentPage, setCurrentPage] = useState(1)
    const itemsPerPage = 10

    const [showModal, setShowModal] = useState(false)
    const [editingBuku, setEditingBuku] = useState<Buku | null>(null)
    const [saving, setSaving] = useState(false)
    const [exporting, setExporting] = useState(false)
    const [importing, setImporting] = useState(false)

    // Online search states
    const [showSearchModal, setShowSearchModal] = useState(false)
    const [onlineSearchQuery, setOnlineSearchQuery] = useState("")
    const [searchResults, setSearchResults] = useState<SearchResult[]>([])
    const [searching, setSearching] = useState(false)
    const [hasSearched, setHasSearched] = useState(false)

    const [pendingDelete, setPendingDelete] = useState<Buku | null>(null)
    const [deleting, setDeleting] = useState(false)

    const [formData, setFormData] = useState({
        judul: "",
        penulis: "",
        penerbit: "",
        tahunTerbit: "",
        isbn: "",
        kategori: "Pelajaran",
        kelas: "",
        jumlahCopy: "1",
        lokasi: "",
    })

    const fetchBuku = async () => {
        try {
            const res = await fetch("/api/buku", { cache: "no-store" })
            if (res.ok) {
                const data = await res.json()
                setBukuList(Array.isArray(data) ? data : [])
            } else {
                toast.error("Gagal memuat katalog buku")
            }
        } catch (error) {
            console.error("Error fetching buku:", error)
            toast.error("Gagal memuat katalog buku")
        } finally {
            setLoading(false)
        }
    }

    useEffect(() => {
        fetchBuku()
    }, [])

    const mapKategori = (googleCategory: string): string => {
        const cat = googleCategory.toLowerCase()
        if (cat.includes("fiction") || cat.includes("novel")) return "Fiksi"
        if (cat.includes("education") || cat.includes("textbook") || cat.includes("study")) return "Pelajaran"
        if (cat.includes("reference") || cat.includes("encyclopedia")) return "Referensi"
        if (cat.includes("magazine") || cat.includes("periodical")) return "Majalah"
        return "Non-Fiksi"
    }

    const handleOnlineSearch = async () => {
        if (!onlineSearchQuery.trim() || searching) return
        setSearching(true)
        setHasSearched(true)
        try {
            const cleaned = onlineSearchQuery.replace(/-/g, "").trim()
            const isIsbn = /^\d{10,13}$/.test(cleaned)
            const params = isIsbn
                ? `isbn=${encodeURIComponent(cleaned)}`
                : `q=${encodeURIComponent(onlineSearchQuery.trim())}`

            const res = await fetch(`/api/buku/search?${params}`)
            if (res.ok) {
                const data = await res.json()
                setSearchResults(Array.isArray(data) ? data : [])
            } else {
                const err = await res.json().catch(() => null)
                toast.error(err?.error || "Gagal mencari buku online")
                setSearchResults([])
            }
        } catch (error) {
            console.error("Error searching books:", error)
            toast.error("Gagal terhubung ke pencarian buku online")
        } finally {
            setSearching(false)
        }
    }

    const handleSelectSearchResult = (result: SearchResult) => {
        setFormData({
            judul: result.judul,
            penulis: result.penulis,
            penerbit: result.penerbit || "",
            tahunTerbit: result.tahunTerbit?.toString() || "",
            isbn: result.isbn || "",
            kategori: mapKategori(result.kategori),
            kelas: "",
            jumlahCopy: "1",
            lokasi: "",
        })
        setShowSearchModal(false)
        setSearchResults([])
        setOnlineSearchQuery("")
        setHasSearched(false)
        setEditingBuku(null)
        setShowModal(true)
    }

    const resetForm = () => {
        setFormData({
            judul: "",
            penulis: "",
            penerbit: "",
            tahunTerbit: "",
            isbn: "",
            kategori: "Pelajaran",
            kelas: "",
            jumlahCopy: "1",
            lokasi: "",
        })
    }

    const closeFormModal = () => {
        if (saving) return
        setShowModal(false)
        setEditingBuku(null)
        resetForm()
    }

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault()
        if (saving) return
        setSaving(true)

        const payload = {
            judul: formData.judul.trim(),
            penulis: formData.penulis.trim(),
            penerbit: formData.penerbit.trim() || null,
            tahunTerbit: formData.tahunTerbit ? parseInt(formData.tahunTerbit, 10) : null,
            isbn: formData.isbn.trim() || null,
            kategori: formData.kategori,
            kelas: formData.kelas ? parseInt(formData.kelas, 10) : null,
            jumlahCopy: parseInt(formData.jumlahCopy, 10) || 1,
            lokasi: formData.lokasi.trim() || null,
        }

        try {
            const res = editingBuku
                ? await fetch(`/api/buku/${editingBuku.id}`, {
                      method: "PUT",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify(payload),
                  })
                : await fetch("/api/buku", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify(payload),
                  })

            if (!res.ok) {
                const err = await res.json().catch(() => null)
                toast.error(err?.error || "Gagal menyimpan buku")
                return
            }

            toast.success(editingBuku ? "Data buku berhasil diperbarui" : "Buku berhasil ditambahkan")
            setShowModal(false)
            setEditingBuku(null)
            resetForm()
            fetchBuku()
        } catch (error) {
            console.error("Error saving buku:", error)
            toast.error("Terjadi kesalahan saat menyimpan buku")
        } finally {
            setSaving(false)
        }
    }

    const handleEdit = (buku: Buku) => {
        setEditingBuku(buku)
        setFormData({
            judul: buku.judul,
            penulis: buku.penulis,
            penerbit: buku.penerbit || "",
            tahunTerbit: buku.tahunTerbit?.toString() || "",
            isbn: buku.isbn || "",
            kategori: buku.kategori,
            kelas: buku.kelas?.toString() || "",
            jumlahCopy: buku.jumlahCopy.toString(),
            lokasi: buku.lokasi || "",
        })
        setShowModal(true)
    }

    const executeDelete = async () => {
        if (!pendingDelete) return
        setDeleting(true)
        try {
            const res = await fetch(`/api/buku/${pendingDelete.id}`, { method: "DELETE" })
            if (res.ok) {
                toast.success(`"${pendingDelete.judul}" berhasil dihapus`)
                setPendingDelete(null)
                fetchBuku()
            } else {
                const err = await res.json().catch(() => null)
                toast.error(err?.error || "Gagal menghapus buku")
            }
        } catch (error) {
            console.error("Error deleting buku:", error)
            toast.error("Gagal menghapus buku")
        } finally {
            setDeleting(false)
        }
    }

    const handleExport = async () => {
        if (exporting) return
        setExporting(true)
        try {
            const res = await fetch("/api/buku/export")
            if (res.ok) {
                const blob = await res.blob()
                const url = window.URL.createObjectURL(blob)
                const a = document.createElement("a")
                a.href = url
                a.download = "Daftar_Buku_Perpustakaan.xlsx"
                document.body.appendChild(a)
                a.click()
                window.URL.revokeObjectURL(url)
                document.body.removeChild(a)
                toast.success("Daftar buku berhasil diexport")
            } else {
                toast.error("Gagal export data")
            }
        } catch (error) {
            console.error("Error exporting:", error)
            toast.error("Gagal export data")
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
            const res = await fetch("/api/buku/import", {
                method: "POST",
                body: uploadData,
            })
            const data = await res.json().catch(() => ({}))
            if (res.ok) {
                toast.success(data.message || `Berhasil import ${data.imported ?? 0} buku`)
                fetchBuku()
            } else {
                toast.error(data.error || "Gagal import data")
            }
        } catch (error) {
            console.error("Error importing:", error)
            toast.error("Gagal import data")
        } finally {
            setImporting(false)
        }
    }

    const filteredBuku = bukuList.filter((buku) => {
        const q = searchQuery.toLowerCase().trim()
        const matchSearch =
            !q ||
            buku.judul.toLowerCase().includes(q) ||
            buku.penulis.toLowerCase().includes(q) ||
            (buku.isbn && buku.isbn.toLowerCase().includes(q)) ||
            (buku.lokasi && buku.lokasi.toLowerCase().includes(q))
        const matchKategori = !filterKategori || buku.kategori === filterKategori
        const matchKelas = !filterKelas || buku.kelas === parseInt(filterKelas, 10)
        return matchSearch && matchKategori && matchKelas
    })

    const totalPages = Math.max(1, Math.ceil(filteredBuku.length / itemsPerPage))

    useEffect(() => {
        if (currentPage > totalPages) {
            setCurrentPage(totalPages)
        }
    }, [currentPage, totalPages])

    const startIndex = (currentPage - 1) * itemsPerPage
    const paginatedBuku = filteredBuku.slice(startIndex, startIndex + itemsPerPage)
    const hasActiveFilters = Boolean(searchQuery || filterKategori || filterKelas)

    const totalEksemplar = bukuList.reduce((acc, b) => acc + b.jumlahCopy, 0)
    const uniqueKategori = new Set(bukuList.map((b) => b.kategori)).size

    return (
        <div className="space-y-6">
            <PageHeader
                eyebrow="Katalog Koleksi Pustaka"
                title="Perpustakaan Sekolah"
                description="Kelola katalog buku pelajaran, fiksi, referensi, dan inventaris rak perpustakaan."
                actions={
                    isAdmin ? (
                        <>
                            <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => setShowSearchModal(true)}
                                icon={
                                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
                                    </svg>
                                }
                            >
                                Cari Online
                            </Button>
                            <Button
                                variant="primary"
                                size="sm"
                                onClick={() => {
                                    resetForm()
                                    setEditingBuku(null)
                                    setShowModal(true)
                                }}
                                icon={
                                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
                                    </svg>
                                }
                            >
                                Tambah Buku
                            </Button>
                            <Button
                                variant="outline"
                                size="sm"
                                loading={exporting}
                                onClick={handleExport}
                            >
                                Export Excel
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

            {/* Summary StatCards */}
            {loading ? (
                <StatCardSkeleton count={4} />
            ) : (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                    <StatCard
                        label="Total Judul"
                        value={bukuList.length}
                        hint="Judul terdaftar di katalog"
                        tone="brand"
                        icon={
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M12 6.042A8.967 8.967 0 006 3.75c-1.052 0-2.062.18-3 .512v14.25A8.987 8.987 0 016 18c2.305 0 4.408.867 6 2.292m0-14.25a8.966 8.966 0 016-2.292c1.052 0 2.062.18 3 .512v14.25A8.987 8.987 0 0018 18a8.967 8.967 0 00-6 2.292m0-14.25v14.25" />
                            </svg>
                        }
                    />
                    <StatCard
                        label="Total Eksemplar"
                        value={totalEksemplar}
                        hint="Jumlah seluruh salinan buku"
                        tone="success"
                        icon={
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M6.429 9.75L2.25 12l4.179 2.25m0-4.5l5.571 3 5.571-3m-11.142 0L2.25 7.5 12 2.25l9.75 5.25-4.179 2.25m0 0L21.75 12l-4.179 2.25m0 0l4.179 2.25L12 21.75 2.25 16.5l4.179-2.25m11.142 0l-5.571 3-5.571-3" />
                            </svg>
                        }
                    />
                    <StatCard
                        label="Kategori Aktif"
                        value={uniqueKategori}
                        hint={`Dari ${KATEGORI_BUKU.length} kategori tersedia`}
                        tone="purple"
                        icon={
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M9.568 3H5.25A2.25 2.25 0 003 5.25v4.318c0 .597.237 1.17.659 1.591l9.581 9.581c.699.699 1.78.872 2.607.33a18.095 18.095 0 005.223-5.223c.542-.827.369-1.908-.33-2.607L11.16 3.66A2.25 2.25 0 009.568 3z" />
                            </svg>
                        }
                    />
                    <StatCard
                        label="Hasil Filter"
                        value={filteredBuku.length}
                        hint={hasActiveFilters ? "Filter aktif diterapkan" : "Menampilkan semua katalog"}
                        tone="info"
                        icon={
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M12 3c2.755 0 5.455.232 8.083.678.533.09.917.556.917 1.096v1.044a2.25 2.25 0 01-.659 1.591l-5.432 5.432a2.25 2.25 0 00-.659 1.591v2.927a2.25 2.25 0 01-1.244 2.013L9.75 21v-6.568a2.25 2.25 0 00-.659-1.591L3.659 7.409A2.25 2.25 0 013 5.818V4.774c0-.54.384-1.006.917-1.096A48.32 48.32 0 0112 3z" />
                            </svg>
                        }
                    />
                </div>
            )}

            {/* Search & Filter Toolbar */}
            <div className="surface-card p-4">
                <div className="flex flex-col lg:flex-row gap-3 lg:items-start">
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
                            placeholder="Cari judul, penulis, ISBN, atau lokasi rak..."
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
                            aria-label="Filter kategori buku"
                            value={filterKategori}
                            onChange={(e) => {
                                setFilterKategori(e.target.value)
                                setCurrentPage(1)
                            }}
                            className="input-field w-auto min-w-[150px] cursor-pointer"
                        >
                            <option value="">Semua Kategori</option>
                            {KATEGORI_BUKU.map((k) => (
                                <option key={k} value={k}>
                                    {k}
                                </option>
                            ))}
                        </select>

                        <select
                            aria-label="Filter kelas buku"
                            value={filterKelas}
                            onChange={(e) => {
                                setFilterKelas(e.target.value)
                                setCurrentPage(1)
                            }}
                            className="input-field w-auto min-w-[135px] cursor-pointer"
                        >
                            <option value="">Semua Kelas</option>
                            {[1, 2, 3, 4, 5, 6].map((k) => (
                                <option key={k} value={k}>
                                    Kelas {k}
                                </option>
                            ))}
                        </select>

                        {hasActiveFilters && (
                            <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => {
                                    setSearchQuery("")
                                    setFilterKategori("")
                                    setFilterKelas("")
                                    setCurrentPage(1)
                                }}
                            >
                                Reset
                            </Button>
                        )}

                        {/* View toggle */}
                        <div className="inline-flex items-center p-1 bg-slate-100 rounded-[10px] border border-[var(--border-subtle)]">
                            <button
                                type="button"
                                onClick={() => setViewMode("table")}
                                aria-label="Tampilan tabel"
                                className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                                    viewMode === "table"
                                        ? "bg-white text-[var(--brand-primary)] shadow-2xs"
                                        : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                                }`}
                            >
                                Tabel
                            </button>
                            <button
                                type="button"
                                onClick={() => setViewMode("grid")}
                                aria-label="Tampilan kartu"
                                className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                                    viewMode === "grid"
                                        ? "bg-white text-[var(--brand-primary)] shadow-2xs"
                                        : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                                }`}
                            >
                                Kartu
                            </button>
                        </div>
                    </div>
                </div>
            </div>

            {/* Book List (Table or Card Grid) */}
            {loading ? (
                <TableSkeleton rows={6} cols={isAdmin ? 7 : 6} />
            ) : filteredBuku.length === 0 ? (
                <div className="surface-card">
                    <EmptyState
                        title={hasActiveFilters ? "Tidak ada buku yang cocok" : "Katalog perpustakaan masih kosong"}
                        description={
                            hasActiveFilters
                                ? "Coba ubah kata kunci pencarian atau reset filter kategori dan kelas."
                                : isAdmin
                                    ? "Mulai tambahkan buku secara manual, cari via Google Books, atau impor dari file Excel."
                                    : "Belum ada data koleksi buku yang tercatat oleh administrator."
                        }
                        action={
                            hasActiveFilters ? (
                                <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => {
                                        setSearchQuery("")
                                        setFilterKategori("")
                                        setFilterKelas("")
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
                                        setEditingBuku(null)
                                        setShowModal(true)
                                    }}
                                >
                                    + Tambah Buku Pertama
                                </Button>
                            ) : undefined
                        }
                    />
                </div>
            ) : viewMode === "table" ? (
                <div className="surface-card overflow-hidden">
                    <div className="overflow-x-auto">
                        <table className="table-ledger">
                            <thead>
                                <tr>
                                    <th>Judul &amp; ISBN</th>
                                    <th>Penulis</th>
                                    <th>Kategori</th>
                                    <th className="text-center">Kelas</th>
                                    <th className="text-center">Eksemplar</th>
                                    <th>Lokasi / Rak</th>
                                    {isAdmin && <th className="text-right w-32">Aksi</th>}
                                </tr>
                            </thead>
                            <tbody>
                                {paginatedBuku.map((buku) => (
                                    <tr key={buku.id}>
                                        <td>
                                            <p className="font-semibold text-[var(--ink-primary)]">{buku.judul}</p>
                                            <div className="flex flex-wrap items-center gap-2 mt-0.5 text-xs text-[var(--ink-muted)]">
                                                {buku.penerbit && <span>{buku.penerbit}</span>}
                                                {buku.tahunTerbit && <span className="font-mono tabular-nums">({buku.tahunTerbit})</span>}
                                                {buku.isbn && (
                                                    <span className="font-mono text-[11px] text-[var(--ink-subtle)] tabular-nums">
                                                        ISBN: {buku.isbn}
                                                    </span>
                                                )}
                                            </div>
                                        </td>
                                        <td className="text-[var(--ink-secondary)]">{buku.penulis}</td>
                                        <td>
                                            <StatusBadge tone={getKategoriTone(buku.kategori)} size="xs">
                                                {buku.kategori}
                                            </StatusBadge>
                                        </td>
                                        <td className="text-center">
                                            {buku.kelas ? (
                                                <StatusBadge tone="success" size="xs">
                                                    Kelas {buku.kelas}
                                                </StatusBadge>
                                            ) : (
                                                <span className="text-[var(--ink-subtle)]">-</span>
                                            )}
                                        </td>
                                        <td className="text-center font-mono font-semibold text-[var(--ink-primary)] tabular-nums">
                                            {buku.jumlahCopy}
                                        </td>
                                        <td className="text-[var(--ink-muted)]">{buku.lokasi || "-"}</td>
                                        {isAdmin && (
                                            <td className="text-right">
                                                <div className="inline-flex items-center gap-1.5">
                                                    <button
                                                        type="button"
                                                        onClick={() => handleEdit(buku)}
                                                        className="px-2.5 py-1 text-xs font-semibold text-[var(--brand-primary)] bg-[var(--brand-soft)] hover:bg-[#dceaf3] rounded-lg transition-colors cursor-pointer"
                                                    >
                                                        Edit
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => setPendingDelete(buku)}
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
            ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {paginatedBuku.map((buku) => (
                        <div key={buku.id} className="surface-card p-5 flex flex-col justify-between gap-4">
                            <div className="space-y-2.5">
                                <div className="flex items-start justify-between gap-2">
                                    <StatusBadge tone={getKategoriTone(buku.kategori)} size="xs">
                                        {buku.kategori}
                                    </StatusBadge>
                                    {buku.kelas && (
                                        <StatusBadge tone="success" size="xs">
                                            Kelas {buku.kelas}
                                        </StatusBadge>
                                    )}
                                </div>
                                <div>
                                    <h3 className="font-display font-bold text-[var(--ink-primary)] leading-snug line-clamp-2">
                                        {buku.judul}
                                    </h3>
                                    <p className="text-xs text-[var(--ink-muted)] mt-1">{buku.penulis}</p>
                                </div>
                                <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-[var(--ink-muted)] pt-1">
                                    {buku.penerbit && <span>{buku.penerbit}</span>}
                                    {buku.tahunTerbit && <span className="font-mono tabular-nums">{buku.tahunTerbit}</span>}
                                    {buku.isbn && <span className="font-mono tabular-nums">ISBN {buku.isbn}</span>}
                                </div>
                            </div>

                            <div className="pt-3 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2">
                                <div className="text-xs text-[var(--ink-muted)]">
                                    <span className="font-mono font-bold text-[var(--ink-primary)] tabular-nums">{buku.jumlahCopy}</span> eks
                                    {buku.lokasi ? ` • Rak ${buku.lokasi}` : ""}
                                </div>
                                {isAdmin && (
                                    <div className="flex items-center gap-1.5">
                                        <button
                                            type="button"
                                            onClick={() => handleEdit(buku)}
                                            className="px-2.5 py-1 text-xs font-semibold text-[var(--brand-primary)] bg-[var(--brand-soft)] hover:bg-[#dceaf3] rounded-lg transition-colors cursor-pointer"
                                        >
                                            Edit
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setPendingDelete(buku)}
                                            className="px-2.5 py-1 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-lg transition-colors cursor-pointer"
                                        >
                                            Hapus
                                        </button>
                                    </div>
                                )}
                            </div>
                        </div>
                    ))}
                </div>
            )}

            {/* Pagination */}
            {filteredBuku.length > itemsPerPage && (
                <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-1">
                    <p className="text-xs text-[var(--ink-muted)] tabular-nums">
                        Menampilkan {startIndex + 1}–{Math.min(startIndex + itemsPerPage, filteredBuku.length)} dari{" "}
                        <strong className="text-[var(--ink-primary)]">{filteredBuku.length}</strong> judul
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

            {/* Online Search Modal */}
            <Modal
                isOpen={showSearchModal}
                onClose={() => {
                    setShowSearchModal(false)
                    setSearchResults([])
                    setOnlineSearchQuery("")
                    setHasSearched(false)
                }}
                title="Cari Buku Online"
                description="Cari metadata buku otomatis berdasarkan judul, penulis, atau ISBN dari Google Books."
                maxWidth="2xl"
            >
                <div className="space-y-4">
                    <div className="flex gap-2">
                        <input
                            type="text"
                            placeholder="Masukkan judul buku, nama penulis, atau ISBN..."
                            value={onlineSearchQuery}
                            onChange={(e) => setOnlineSearchQuery(e.target.value)}
                            onKeyDown={(e) => e.key === "Enter" && handleOnlineSearch()}
                            className="input-field flex-1"
                            autoFocus
                        />
                        <Button
                            variant="primary"
                            loading={searching}
                            disabled={!onlineSearchQuery.trim()}
                            onClick={handleOnlineSearch}
                        >
                            Cari
                        </Button>
                    </div>

                    <div className="max-h-[52vh] overflow-y-auto space-y-2.5 pr-1">
                        {searching ? (
                            <div className="py-10 text-center text-sm text-[var(--ink-muted)]">
                                Mencari koleksi di Google Books...
                            </div>
                        ) : searchResults.length === 0 ? (
                            <EmptyState
                                compact
                                title={hasSearched ? "Buku tidak ditemukan" : "Mulai pencarian katalog online"}
                                description={
                                    hasSearched
                                        ? "Coba gunakan kata kunci judul yang lebih singkat atau nomor ISBN 10/13 digit."
                                        : "Ketik judul buku, penulis, atau ISBN lalu tekan Enter atau klik Cari."
                                }
                            />
                        ) : (
                            searchResults.map((result) => (
                                <button
                                    key={result.id}
                                    type="button"
                                    onClick={() => handleSelectSearchResult(result)}
                                    className="w-full text-left flex gap-4 p-3.5 border border-[var(--border-subtle)] rounded-xl hover:bg-[var(--brand-soft)]/50 hover:border-[var(--brand-primary)]/40 transition-colors cursor-pointer"
                                >
                                    {result.thumbnail ? (
                                        /* eslint-disable-next-line @next/next/no-img-element */
                                        <img
                                            src={result.thumbnail}
                                            alt={result.judul}
                                            className="w-14 h-20 object-cover rounded-lg border border-[var(--border-subtle)] shrink-0"
                                        />
                                    ) : (
                                        <div className="w-14 h-20 rounded-lg bg-slate-100 border border-[var(--border-subtle)] flex items-center justify-center text-[var(--ink-subtle)] shrink-0">
                                            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.6}>
                                                <path strokeLinecap="round" strokeLinejoin="round" d="M12 6.042A8.967 8.967 0 006 3.75c-1.052 0-2.062.18-3 .512v14.25A8.987 8.987 0 016 18c2.305 0 4.408.867 6 2.292m0-14.25a8.966 8.966 0 016-2.292c1.052 0 2.062.18 3 .512v14.25A8.987 8.987 0 0018 18a8.967 8.967 0 00-6 2.292m0-14.25v14.25" />
                                            </svg>
                                        </div>
                                    )}
                                    <div className="flex-1 min-w-0">
                                        <p className="font-semibold text-sm text-[var(--ink-primary)] truncate">{result.judul}</p>
                                        <p className="text-xs text-[var(--ink-secondary)] mt-0.5 truncate">{result.penulis}</p>
                                        <div className="flex flex-wrap gap-2 mt-2 text-[11px] text-[var(--ink-muted)]">
                                            {result.penerbit && <span>{result.penerbit}</span>}
                                            {result.tahunTerbit && <span className="font-mono tabular-nums">({result.tahunTerbit})</span>}
                                            {result.isbn && <span className="font-mono tabular-nums">ISBN {result.isbn}</span>}
                                        </div>
                                    </div>
                                    <div className="self-center text-xs font-semibold text-[var(--brand-primary)] shrink-0">
                                        Pilih →
                                    </div>
                                </button>
                            ))
                        )}
                    </div>
                </div>
            </Modal>

            {/* Add/Edit Modal */}
            <Modal
                isOpen={showModal}
                onClose={closeFormModal}
                title={editingBuku ? "Edit Data Buku" : "Tambah Buku Baru"}
                description="Lengkapi informasi bibliografi dan lokasi penyimpanan buku."
                maxWidth="lg"
            >
                <form onSubmit={handleSubmit} className="space-y-4">
                    <div>
                        <label className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                            Judul Buku *
                        </label>
                        <input
                            type="text"
                            required
                            value={formData.judul}
                            onChange={(e) => setFormData({ ...formData, judul: e.target.value })}
                            className="input-field"
                            placeholder="Contoh: Matematika Kelas 4 Kurikulum Merdeka"
                        />
                    </div>
                    <div>
                        <label className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                            Penulis *
                        </label>
                        <input
                            type="text"
                            required
                            value={formData.penulis}
                            onChange={(e) => setFormData({ ...formData, penulis: e.target.value })}
                            className="input-field"
                            placeholder="Nama penulis atau tim penyusun"
                        />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        <div>
                            <label className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                Penerbit
                            </label>
                            <input
                                type="text"
                                value={formData.penerbit}
                                onChange={(e) => setFormData({ ...formData, penerbit: e.target.value })}
                                className="input-field"
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                Tahun Terbit
                            </label>
                            <input
                                type="number"
                                value={formData.tahunTerbit}
                                onChange={(e) => setFormData({ ...formData, tahunTerbit: e.target.value })}
                                className="input-field font-mono tabular-nums"
                                placeholder="2024"
                            />
                        </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                        <div>
                            <label className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                Kategori *
                            </label>
                            <select
                                value={formData.kategori}
                                onChange={(e) => setFormData({ ...formData, kategori: e.target.value })}
                                className="input-field cursor-pointer"
                            >
                                {KATEGORI_BUKU.map((k) => (
                                    <option key={k} value={k}>
                                        {k}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                Kelas
                            </label>
                            <select
                                value={formData.kelas}
                                onChange={(e) => setFormData({ ...formData, kelas: e.target.value })}
                                className="input-field cursor-pointer"
                            >
                                <option value="">Umum / Semua</option>
                                {[1, 2, 3, 4, 5, 6].map((k) => (
                                    <option key={k} value={k}>
                                        Kelas {k}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                Jumlah Eksemplar
                            </label>
                            <input
                                type="number"
                                min="1"
                                value={formData.jumlahCopy}
                                onChange={(e) => setFormData({ ...formData, jumlahCopy: e.target.value })}
                                className="input-field font-mono tabular-nums"
                            />
                        </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        <div>
                            <label className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                ISBN
                            </label>
                            <input
                                type="text"
                                value={formData.isbn}
                                onChange={(e) => setFormData({ ...formData, isbn: e.target.value })}
                                className="input-field font-mono tabular-nums"
                                placeholder="978-xxx-xxx-xxx-x"
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                Lokasi / Rak
                            </label>
                            <input
                                type="text"
                                value={formData.lokasi}
                                onChange={(e) => setFormData({ ...formData, lokasi: e.target.value })}
                                className="input-field"
                                placeholder="Contoh: Rak A-2"
                            />
                        </div>
                    </div>
                    <div className="flex justify-end gap-2.5 pt-4 border-t border-[var(--border-subtle)]">
                        <Button variant="outline" disabled={saving} onClick={closeFormModal}>
                            Batal
                        </Button>
                        <Button type="submit" variant="primary" loading={saving}>
                            {editingBuku ? "Simpan Perubahan" : "Tambah Buku"}
                        </Button>
                    </div>
                </form>
            </Modal>

            <ConfirmDialog
                open={pendingDelete !== null}
                title="Hapus Buku Perpustakaan"
                message={`Yakin ingin menghapus "${pendingDelete?.judul || ""}" dari katalog perpustakaan?`}
                confirmLabel="Hapus Buku"
                variant="danger"
                loading={deleting}
                onConfirm={executeDelete}
                onCancel={() => setPendingDelete(null)}
            />
        </div>
    )
}
