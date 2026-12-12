"use client"

import { useSession } from "next-auth/react"
import { useCallback, useEffect, useRef, useState } from "react"
import toast from "react-hot-toast"
import { exportJsonToExcel } from "@/lib/browserExcel"
import { getWIBDateString } from "@/lib/dateUtils"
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
    sedangDipinjam?: number
    tersedia?: number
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

interface SiswaOption {
    id: string
    nis: string
    nama: string
    kelas: number
}

interface PeminjamanRecord {
    id: string
    bukuId: string
    siswaId: string | null
    namaPeminjam: string
    kelas: number | null
    tanggalPinjam: string
    jatuhTempo: string
    tanggalKembali: string | null
    jumlah: number
    status: "dipinjam" | "kembali" | "hilang" | string
    denda: number
    catatan: string | null
    isTerlambat?: boolean
    createdAt: string
    buku: {
        id: string
        judul: string
        penulis: string
        lokasi: string | null
        jumlahCopy: number
    }
    siswa: {
        id: string
        nis: string
        nama: string
        kelas: number
    } | null
}

interface PeminjamanSummary {
    totalDipinjam: number
    totalTerlambat: number
    totalKembali: number
    totalHilang: number
}

type ActiveTab = "katalog" | "sirkulasi"
type CirculationFilter = "all" | "dipinjam" | "terlambat" | "kembali" | "hilang"
type BorrowerMode = "siswa" | "guru"

const KATEGORI_BUKU = ["Fiksi", "Non-Fiksi", "Pelajaran", "Referensi", "Majalah"]

const CIRCULATION_FILTERS: Array<{ value: CirculationFilter; label: string }> = [
    { value: "all", label: "Semua" },
    { value: "dipinjam", label: "Dipinjam" },
    { value: "terlambat", label: "Terlambat" },
    { value: "kembali", label: "Kembali" },
    { value: "hilang", label: "Hilang" },
]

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

function addDaysISO(dateStr: string, days: number): string {
    const [y, m, d] = dateStr.split("-").map(Number)
    if (!y || !m || !d) return dateStr
    const dt = new Date(Date.UTC(y, m - 1, d + days))
    const yy = dt.getUTCFullYear()
    const mm = String(dt.getUTCMonth() + 1).padStart(2, "0")
    const dd = String(dt.getUTCDate()).padStart(2, "0")
    return `${yy}-${mm}-${dd}`
}

function toISODateOnly(value: string | null | undefined): string {
    if (!value) return ""
    return String(value).split("T")[0]
}

function formatDateID(value: string | null | undefined): string {
    const iso = toISODateOnly(value)
    if (!iso) return "-"
    const [y, m, d] = iso.split("-").map(Number)
    if (!y || !m || !d) return iso
    const dt = new Date(Date.UTC(y, m - 1, d))
    return dt.toLocaleDateString("id-ID", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
    })
}

function getDaysOverdue(jatuhTempo: string, todayWib: string): number {
    const dueIso = toISODateOnly(jatuhTempo)
    if (!dueIso || !todayWib || dueIso >= todayWib) return 0
    const [y1, m1, d1] = dueIso.split("-").map(Number)
    const [y2, m2, d2] = todayWib.split("-").map(Number)
    const diffMs = Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)
    return Math.max(0, Math.floor(diffMs / 86400000))
}

function formatRupiah(amount: number): string {
    return new Intl.NumberFormat("id-ID", {
        style: "currency",
        currency: "IDR",
        maximumFractionDigits: 0,
    }).format(amount)
}

export default function PerpustakaanPage() {
    const { data: session } = useSession()
    const role = session?.user?.role
    const isAdmin = role === "admin"
    const canManageCirculation = role === "admin" || role === "guru"

    const [activeTab, setActiveTab] = useState<ActiveTab>("katalog")

    // Catalog states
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
    const importFileInputRef = useRef<HTMLInputElement>(null)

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

    // Circulation states
    const [peminjamanList, setPeminjamanList] = useState<PeminjamanRecord[]>([])
    const [peminjamanSummary, setPeminjamanSummary] = useState<PeminjamanSummary>({
        totalDipinjam: 0,
        totalTerlambat: 0,
        totalKembali: 0,
        totalHilang: 0,
    })
    const [todayWib, setTodayWib] = useState<string>(() => getWIBDateString())
    const [loadingPeminjaman, setLoadingPeminjaman] = useState(true)
    const [peminjamanStatusFilter, setPeminjamanStatusFilter] = useState<CirculationFilter>("all")
    const [peminjamanSearch, setPeminjamanSearch] = useState("")
    const [sirkulasiPage, setSirkulasiPage] = useState(1)
    const [returningId, setReturningId] = useState<string | null>(null)
    const [pendingMarkLost, setPendingMarkLost] = useState<PeminjamanRecord | null>(null)
    const [markingLost, setMarkingLost] = useState(false)
    const [pendingDeletePeminjaman, setPendingDeletePeminjaman] = useState<PeminjamanRecord | null>(null)
    const [deletingPeminjaman, setDeletingPeminjaman] = useState(false)
    const [exportingSirkulasi, setExportingSirkulasi] = useState(false)

    // Borrow modal states
    const [showPinjamModal, setShowPinjamModal] = useState(false)
    const [savingPinjam, setSavingPinjam] = useState(false)
    const [borrowerMode, setBorrowerMode] = useState<BorrowerMode>("siswa")
    const [pinjamBukuId, setPinjamBukuId] = useState("")
    const [pinjamKelas, setPinjamKelas] = useState("1")
    const [pinjamSiswaId, setPinjamSiswaId] = useState("")
    const [pinjamNama, setPinjamNama] = useState("")
    const [pinjamTanggal, setPinjamTanggal] = useState(() => getWIBDateString())
    const [pinjamJatuhTempo, setPinjamJatuhTempo] = useState(() => addDaysISO(getWIBDateString(), 7))
    const [pinjamJumlah, setPinjamJumlah] = useState("1")
    const [pinjamCatatan, setPinjamCatatan] = useState("")
    const [siswaOptions, setSiswaOptions] = useState<SiswaOption[]>([])
    const [loadingSiswa, setLoadingSiswa] = useState(false)
    const [siswaLoadError, setSiswaLoadError] = useState<string | null>(null)

    const fetchBuku = useCallback(async () => {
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
    }, [])

    const fetchPeminjaman = useCallback(async (statusFilter: CirculationFilter = peminjamanStatusFilter) => {
        setLoadingPeminjaman(true)
        try {
            const params = new URLSearchParams()
            if (statusFilter !== "all") {
                params.set("status", statusFilter)
            }
            const qs = params.toString()
            const res = await fetch(`/api/buku/peminjaman${qs ? `?${qs}` : ""}`, { cache: "no-store" })
            if (res.ok) {
                const payload = await res.json()
                setPeminjamanList(Array.isArray(payload?.data) ? payload.data : [])
                if (payload?.summary) {
                    setPeminjamanSummary(payload.summary)
                }
                if (typeof payload?.today === "string" && payload.today) {
                    setTodayWib(payload.today)
                }
            } else {
                toast.error("Gagal memuat data sirkulasi peminjaman")
            }
        } catch (error) {
            console.error("Error fetching peminjaman:", error)
            toast.error("Gagal memuat data sirkulasi peminjaman")
        } finally {
            setLoadingPeminjaman(false)
        }
    }, [peminjamanStatusFilter])

    useEffect(() => {
        fetchBuku()
    }, [fetchBuku])

    useEffect(() => {
        fetchPeminjaman(peminjamanStatusFilter)
    }, [fetchPeminjaman, peminjamanStatusFilter])

    // Fetch active students when borrow modal is open in Siswa mode
    useEffect(() => {
        if (!showPinjamModal || borrowerMode !== "siswa" || !pinjamKelas) return

        let cancelled = false
        const loadSiswa = async () => {
            setLoadingSiswa(true)
            setSiswaLoadError(null)
            try {
                const res = await fetch(`/api/siswa?kelas=${encodeURIComponent(pinjamKelas)}&status=aktif`, {
                    cache: "no-store",
                })
                if (cancelled) return
                if (res.ok) {
                    const raw = await res.json()
                    const list = Array.isArray(raw) ? raw : Array.isArray(raw?.data) ? raw.data : []
                    setSiswaOptions(list)
                } else {
                    const err = await res.json().catch(() => null)
                    setSiswaOptions([])
                    setSiswaLoadError(err?.error || "Gagal memuat daftar siswa")
                }
            } catch (error) {
                if (cancelled) return
                console.error("Error fetching siswa:", error)
                setSiswaOptions([])
                setSiswaLoadError("Gagal terhubung saat memuat daftar siswa")
            } finally {
                if (!cancelled) {
                    setLoadingSiswa(false)
                }
            }
        }

        loadSiswa()
        return () => {
            cancelled = true
        }
    }, [showPinjamModal, borrowerMode, pinjamKelas])

    const getBookAvailable = (buku: Buku): number => {
        return typeof buku.tersedia === "number" ? buku.tersedia : buku.jumlahCopy
    }

    const openPinjamModal = (preselectedBook?: Buku) => {
        const today = getWIBDateString()
        const defaultBook =
            preselectedBook ||
            bukuList.find((b) => getBookAvailable(b) > 0) ||
            bukuList[0]
        const defaultKelas =
            role === "guru" && session?.user?.kelas
                ? String(session.user.kelas)
                : "1"

        setPinjamBukuId(defaultBook?.id || "")
        setBorrowerMode("siswa")
        setPinjamKelas(defaultKelas)
        setPinjamSiswaId("")
        setPinjamNama("")
        setPinjamTanggal(today)
        setPinjamJatuhTempo(addDaysISO(today, 7))
        setPinjamJumlah("1")
        setPinjamCatatan("")
        setSiswaLoadError(null)
        setShowPinjamModal(true)
    }

    const closePinjamModal = () => {
        if (savingPinjam) return
        setShowPinjamModal(false)
    }

    const handleSubmitPinjam = async (e: React.FormEvent) => {
        e.preventDefault()
        if (savingPinjam) return

        if (!pinjamBukuId) {
            toast.error("Pilih buku yang akan dipinjam")
            return
        }

        const trimmedNama = pinjamNama.trim()
        if (borrowerMode === "siswa" && !pinjamSiswaId) {
            toast.error("Pilih siswa peminjam terlebih dahulu")
            return
        }
        if (!trimmedNama) {
            toast.error("Nama peminjam wajib diisi")
            return
        }

        const parsedJumlah = parseInt(pinjamJumlah, 10)
        if (Number.isNaN(parsedJumlah) || parsedJumlah < 1) {
            toast.error("Jumlah peminjaman minimal 1 eksemplar")
            return
        }

        if (!pinjamTanggal || !pinjamJatuhTempo) {
            toast.error("Tanggal pinjam dan jatuh tempo wajib diisi")
            return
        }

        if (pinjamJatuhTempo < pinjamTanggal) {
            toast.error("Tanggal jatuh tempo tidak boleh lebih awal dari tanggal pinjam")
            return
        }

        setSavingPinjam(true)
        try {
            const res = await fetch("/api/buku/peminjaman", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    bukuId: pinjamBukuId,
                    siswaId: borrowerMode === "siswa" ? pinjamSiswaId : null,
                    namaPeminjam: trimmedNama,
                    kelas: borrowerMode === "siswa" && pinjamKelas ? parseInt(pinjamKelas, 10) : null,
                    tanggalPinjam: pinjamTanggal,
                    jatuhTempo: pinjamJatuhTempo,
                    jumlah: parsedJumlah,
                    catatan: pinjamCatatan.trim() || null,
                }),
            })

            const data = await res.json().catch(() => null)
            if (!res.ok) {
                toast.error(data?.error || "Gagal mencatat peminjaman buku")
                return
            }

            toast.success("Peminjaman buku berhasil dicatat")
            setShowPinjamModal(false)
            await Promise.all([fetchBuku(), fetchPeminjaman(peminjamanStatusFilter)])
        } catch (error) {
            console.error("Error submitting peminjaman:", error)
            toast.error("Terjadi kesalahan saat mencatat peminjaman")
        } finally {
            setSavingPinjam(false)
        }
    }

    const handleReturnBook = async (record: PeminjamanRecord) => {
        if (returningId) return
        setReturningId(record.id)
        try {
            const res = await fetch("/api/buku/peminjaman", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    id: record.id,
                    status: "kembali",
                    tanggalKembali: getWIBDateString(),
                }),
            })
            const data = await res.json().catch(() => null)
            if (!res.ok) {
                toast.error(data?.error || "Gagal memproses pengembalian buku")
                return
            }
            toast.success(`"${record.buku.judul}" telah dikembalikan`)
            await Promise.all([fetchBuku(), fetchPeminjaman(peminjamanStatusFilter)])
        } catch (error) {
            console.error("Error returning book:", error)
            toast.error("Gagal memproses pengembalian buku")
        } finally {
            setReturningId(null)
        }
    }

    const executeMarkLost = async () => {
        if (!pendingMarkLost || markingLost) return
        setMarkingLost(true)
        try {
            const res = await fetch("/api/buku/peminjaman", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    id: pendingMarkLost.id,
                    status: "hilang",
                }),
            })
            const data = await res.json().catch(() => null)
            if (!res.ok) {
                toast.error(data?.error || "Gagal menandai buku hilang")
                return
            }
            toast.success(`Peminjaman "${pendingMarkLost.buku.judul}" ditandai hilang`)
            setPendingMarkLost(null)
            await Promise.all([fetchBuku(), fetchPeminjaman(peminjamanStatusFilter)])
        } catch (error) {
            console.error("Error marking lost:", error)
            toast.error("Gagal menandai buku hilang")
        } finally {
            setMarkingLost(false)
        }
    }

    const executeDeletePeminjaman = async () => {
        if (!pendingDeletePeminjaman || deletingPeminjaman) return
        setDeletingPeminjaman(true)
        try {
            const res = await fetch(
                `/api/buku/peminjaman?id=${encodeURIComponent(pendingDeletePeminjaman.id)}`,
                { method: "DELETE" }
            )
            const data = await res.json().catch(() => null)
            if (!res.ok) {
                toast.error(data?.error || "Gagal menghapus catatan peminjaman")
                return
            }
            toast.success("Catatan peminjaman berhasil dihapus")
            setPendingDeletePeminjaman(null)
            await Promise.all([fetchBuku(), fetchPeminjaman(peminjamanStatusFilter)])
        } catch (error) {
            console.error("Error deleting peminjaman:", error)
            toast.error("Gagal menghapus catatan peminjaman")
        } finally {
            setDeletingPeminjaman(false)
        }
    }

    const handleExportSirkulasi = async () => {
        if (exportingSirkulasi) return
        if (filteredPeminjaman.length === 0) {
            toast.error("Tidak ada data sirkulasi untuk diexport")
            return
        }
        setExportingSirkulasi(true)
        try {
            const rows = filteredPeminjaman.map((item, idx) => {
                const overdueDays =
                    item.status === "dipinjam" ? getDaysOverdue(item.jatuhTempo, todayWib) : 0
                const statusLabel =
                    item.status === "dipinjam"
                        ? overdueDays > 0
                            ? `Terlambat (${overdueDays} hari)`
                            : "Dipinjam"
                        : item.status === "kembali"
                            ? "Kembali"
                            : "Hilang"

                return {
                    No: idx + 1,
                    "Judul Buku": item.buku.judul,
                    Penulis: item.buku.penulis,
                    "Lokasi Rak": item.buku.lokasi || "-",
                    "Nama Peminjam": item.namaPeminjam,
                    NIS: item.siswa?.nis || "-",
                    Kelas: item.kelas ? `Kelas ${item.kelas}` : "Guru / Staf",
                    "Tanggal Pinjam": toISODateOnly(item.tanggalPinjam),
                    "Jatuh Tempo": toISODateOnly(item.jatuhTempo),
                    "Tanggal Kembali": toISODateOnly(item.tanggalKembali) || "-",
                    Jumlah: item.jumlah,
                    Status: statusLabel,
                    "Denda (Rp)": item.denda || 0,
                    Catatan: item.catatan || "-",
                }
            })

            await exportJsonToExcel({
                rows,
                sheetName: "Sirkulasi Peminjaman",
                fileName: `Sirkulasi_Perpustakaan_${getWIBDateString()}.xlsx`,
                colWidths: [6, 32, 22, 14, 24, 14, 14, 14, 14, 14, 10, 20, 14, 28],
            })
            toast.success("Data sirkulasi peminjaman berhasil diexport")
        } catch (error) {
            console.error("Error exporting sirkulasi:", error)
            toast.error("Gagal export data sirkulasi")
        } finally {
            setExportingSirkulasi(false)
        }
    }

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
                await Promise.all([fetchBuku(), fetchPeminjaman(peminjamanStatusFilter)])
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

    const handleDownloadTemplate = async () => {
        try {
            await exportJsonToExcel({
                rows: [
                    {
                        Judul: "Matematika SD Kelas 4 Kurikulum Merdeka",
                        Penulis: "Tim Penyusun Kemendikbud",
                        Penerbit: "Pusat Perbukuan",
                        "Tahun Terbit": 2023,
                        ISBN: "978-602-244-540-1",
                        Kategori: "Pelajaran",
                        Kelas: 4,
                        Jumlah: 25,
                        Lokasi: "Rak A-1",
                    },
                    {
                        Judul: "Laskar Pelangi",
                        Penulis: "Andrea Hirata",
                        Penerbit: "Bentang Pustaka",
                        "Tahun Terbit": 2005,
                        ISBN: "978-979-3062-79-2",
                        Kategori: "Fiksi",
                        Kelas: "",
                        Jumlah: 3,
                        Lokasi: "Rak B-2",
                    },
                ],
                sheetName: "Template Import Buku",
                fileName: "Template_Import_Buku_Perpustakaan.xlsx",
                colWidths: [34, 24, 22, 14, 20, 14, 10, 10, 14],
            })
            toast.success("Template Excel perpustakaan berhasil diunduh")
        } catch {
            toast.error("Gagal membuat template Excel")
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

    const filteredPeminjaman = peminjamanList.filter((item) => {
        const q = peminjamanSearch.toLowerCase().trim()
        if (!q) return true
        return (
            item.namaPeminjam.toLowerCase().includes(q) ||
            item.buku.judul.toLowerCase().includes(q) ||
            item.buku.penulis.toLowerCase().includes(q) ||
            (item.siswa?.nis && item.siswa.nis.toLowerCase().includes(q)) ||
            (item.catatan && item.catatan.toLowerCase().includes(q))
        )
    })

    const totalPages = Math.max(1, Math.ceil(filteredBuku.length / itemsPerPage))
    const sirkulasiTotalPages = Math.max(1, Math.ceil(filteredPeminjaman.length / itemsPerPage))

    useEffect(() => {
        if (currentPage > totalPages) {
            setCurrentPage(totalPages)
        }
    }, [currentPage, totalPages])

    useEffect(() => {
        if (sirkulasiPage > sirkulasiTotalPages) {
            setSirkulasiPage(sirkulasiTotalPages)
        }
    }, [sirkulasiPage, sirkulasiTotalPages])

    const startIndex = (currentPage - 1) * itemsPerPage
    const paginatedBuku = filteredBuku.slice(startIndex, startIndex + itemsPerPage)
    const sirkulasiStartIndex = (sirkulasiPage - 1) * itemsPerPage
    const paginatedPeminjaman = filteredPeminjaman.slice(sirkulasiStartIndex, sirkulasiStartIndex + itemsPerPage)
    const hasActiveFilters = Boolean(searchQuery || filterKategori || filterKelas)

    const totalEksemplar = bukuList.reduce((acc, b) => acc + b.jumlahCopy, 0)
    const uniqueKategori = new Set(bukuList.map((b) => b.kategori)).size

    const selectedPinjamBook = bukuList.find((b) => b.id === pinjamBukuId)
    const selectedBookAvailable = selectedPinjamBook ? getBookAvailable(selectedPinjamBook) : 0

    return (
        <div className="space-y-6">
            <PageHeader
                eyebrow="Katalog & Sirkulasi Pustaka"
                title="Perpustakaan Sekolah"
                description="Kelola katalog buku pelajaran, fiksi, referensi, stok eksemplar, dan sirkulasi peminjaman perpustakaan."
                actions={
                    canManageCirculation ? (
                        <>
                            <Button
                                variant="primary"
                                size="sm"
                                onClick={() => openPinjamModal()}
                                disabled={bukuList.length === 0}
                                icon={
                                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 6.042A8.967 8.967 0 006 3.75c-1.052 0-2.062.18-3 .512v14.25A8.987 8.987 0 016 18c2.305 0 4.408.867 6 2.292m0-14.25a8.966 8.966 0 016-2.292c1.052 0 2.062.18 3 .512v14.25A8.987 8.987 0 0018 18a8.967 8.967 0 00-6 2.292m0-14.25v14.25" />
                                    </svg>
                                }
                            >
                                Pinjam Buku
                            </Button>
                            {isAdmin && activeTab === "katalog" && (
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
                                        variant="secondary"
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
                                    <Button
                                        variant="secondary"
                                        size="sm"
                                        onClick={handleDownloadTemplate}
                                        icon={
                                            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                                <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" />
                                            </svg>
                                        }
                                    >
                                        Template Excel
                                    </Button>
                                    <input
                                        ref={importFileInputRef}
                                        type="file"
                                        accept=".xlsx,.xls"
                                        onChange={handleImport}
                                        disabled={importing}
                                        className="sr-only"
                                        tabIndex={-1}
                                        aria-hidden="true"
                                    />
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        loading={importing}
                                        onClick={() => importFileInputRef.current?.click()}
                                    >
                                        {importing ? "Mengimpor..." : "Import Excel"}
                                    </Button>
                                </>
                            )}
                        </>
                    ) : undefined
                }
            />

            {/* 2-Tab Segmented Switcher */}
            <div
                role="tablist"
                aria-label="Navigasi modul perpustakaan"
                className="inline-flex items-center p-1 bg-slate-100 rounded-xl border border-[var(--border-subtle)] gap-1"
            >
                <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === "katalog"}
                    onClick={() => setActiveTab("katalog")}
                    className={`inline-flex items-center gap-2 px-4 py-2 rounded-[10px] text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                        activeTab === "katalog"
                            ? "bg-white text-[var(--brand-primary)] shadow-xs"
                            : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                    }`}
                >
                    <span>Katalog Buku</span>
                    <span className="px-1.5 py-0.5 rounded-md text-[11px] font-mono tabular-nums bg-slate-100 text-[var(--ink-secondary)]">
                        {bukuList.length}
                    </span>
                </button>
                <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === "sirkulasi"}
                    onClick={() => setActiveTab("sirkulasi")}
                    className={`inline-flex items-center gap-2 px-4 py-2 rounded-[10px] text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                        activeTab === "sirkulasi"
                            ? "bg-white text-[var(--brand-primary)] shadow-xs"
                            : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                    }`}
                >
                    <span>Sirkulasi Peminjaman</span>
                    {peminjamanSummary.totalTerlambat > 0 ? (
                        <span className="px-1.5 py-0.5 rounded-md text-[11px] font-mono tabular-nums bg-rose-100 text-rose-700">
                            {peminjamanSummary.totalTerlambat} terlambat
                        </span>
                    ) : (
                        <span className="px-1.5 py-0.5 rounded-md text-[11px] font-mono tabular-nums bg-slate-100 text-[var(--ink-secondary)]">
                            {peminjamanSummary.totalDipinjam}
                        </span>
                    )}
                </button>
            </div>

            {activeTab === "katalog" ? (
                <>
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
                                    aria-label="Cari buku berdasarkan judul, penulis, ISBN, atau lokasi rak"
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
                                        aria-pressed={viewMode === "table"}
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
                                        aria-pressed={viewMode === "grid"}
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
                        <TableSkeleton rows={6} cols={canManageCirculation ? 7 : 6} />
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
                                            <th className="text-center">Tersedia / Total</th>
                                            <th>Lokasi / Rak</th>
                                            {canManageCirculation && <th className="text-right">Aksi</th>}
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {paginatedBuku.map((buku) => {
                                            const tersedia = getBookAvailable(buku)
                                            const sedangDipinjam = buku.sedangDipinjam ?? 0
                                            return (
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
                                                    <td className="text-center">
                                                        <div className="inline-flex flex-col items-center gap-0.5">
                                                            <StatusBadge
                                                                tone={tersedia > 0 ? "success" : "danger"}
                                                                dot
                                                                size="xs"
                                                            >
                                                                {tersedia} / {buku.jumlahCopy}
                                                            </StatusBadge>
                                                            {sedangDipinjam > 0 && (
                                                                <span className="text-[10px] text-[var(--ink-subtle)] tabular-nums">
                                                                    {sedangDipinjam} dipinjam
                                                                </span>
                                                            )}
                                                        </div>
                                                    </td>
                                                    <td className="text-[var(--ink-muted)]">{buku.lokasi || "-"}</td>
                                                    {canManageCirculation && (
                                                        <td className="text-right">
                                                            <div className="inline-flex items-center gap-1.5">
                                                                <button
                                                                    type="button"
                                                                    disabled={tersedia === 0}
                                                                    onClick={() => openPinjamModal(buku)}
                                                                    className="px-2.5 py-1 text-xs font-semibold text-teal-800 bg-teal-50 hover:bg-teal-100 rounded-lg transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                                                                >
                                                                    Pinjam
                                                                </button>
                                                                {isAdmin && (
                                                                    <>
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
                                                                    </>
                                                                )}
                                                            </div>
                                                        </td>
                                                    )}
                                                </tr>
                                            )
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                            {paginatedBuku.map((buku) => {
                                const tersedia = getBookAvailable(buku)
                                return (
                                    <div key={buku.id} className="surface-card p-5 flex flex-col justify-between gap-4">
                                        <div className="space-y-2.5">
                                            <div className="flex items-start justify-between gap-2">
                                                <StatusBadge tone={getKategoriTone(buku.kategori)} size="xs">
                                                    {buku.kategori}
                                                </StatusBadge>
                                                <div className="flex items-center gap-1.5">
                                                    {buku.kelas && (
                                                        <StatusBadge tone="info" size="xs">
                                                            Kelas {buku.kelas}
                                                        </StatusBadge>
                                                    )}
                                                    <StatusBadge
                                                        tone={tersedia > 0 ? "success" : "danger"}
                                                        dot
                                                        size="xs"
                                                    >
                                                        {tersedia}/{buku.jumlahCopy}
                                                    </StatusBadge>
                                                </div>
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
                                                {buku.lokasi ? `Rak ${buku.lokasi}` : "Lokasi belum diatur"}
                                            </div>
                                            {canManageCirculation && (
                                                <div className="flex items-center gap-1.5">
                                                    <button
                                                        type="button"
                                                        disabled={tersedia === 0}
                                                        onClick={() => openPinjamModal(buku)}
                                                        className="px-2.5 py-1 text-xs font-semibold text-teal-800 bg-teal-50 hover:bg-teal-100 rounded-lg transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                                                    >
                                                        Pinjam
                                                    </button>
                                                    {isAdmin && (
                                                        <>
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
                                                        </>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                )
                            })}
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
                </>
            ) : (
                /* Sirkulasi Peminjaman Tab */
                <>
                    {/* KPI StatCards */}
                    {loadingPeminjaman && peminjamanList.length === 0 ? (
                        <StatCardSkeleton count={4} />
                    ) : (
                        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                            <StatCard
                                label="Sedang Dipinjam"
                                value={peminjamanSummary.totalDipinjam}
                                hint="Transaksi peminjaman aktif"
                                tone="brand"
                                icon={
                                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 6.042A8.967 8.967 0 006 3.75c-1.052 0-2.062.18-3 .512v14.25A8.987 8.987 0 016 18c2.305 0 4.408.867 6 2.292m0-14.25a8.966 8.966 0 016-2.292c1.052 0 2.062.18 3 .512v14.25A8.987 8.987 0 0018 18a8.967 8.967 0 00-6 2.292m0-14.25v14.25" />
                                    </svg>
                                }
                            />
                            <StatCard
                                label="Terlambat / Jatuh Tempo"
                                value={peminjamanSummary.totalTerlambat}
                                hint="Melewati batas jatuh tempo WIB"
                                tone="danger"
                                icon={
                                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z" />
                                    </svg>
                                }
                            />
                            <StatCard
                                label="Sudah Dikembalikan"
                                value={peminjamanSummary.totalKembali}
                                hint="Sirkulasi selesai dikembalikan"
                                tone="success"
                                icon={
                                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                                    </svg>
                                }
                            />
                            <StatCard
                                label="Hilang"
                                value={peminjamanSummary.totalHilang}
                                hint="Perlu tindak lanjut penggantian"
                                tone="warning"
                                icon={
                                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
                                    </svg>
                                }
                            />
                        </div>
                    )}

                    {/* Overdue Alert Banner */}
                    {peminjamanSummary.totalTerlambat > 0 && (
                        <div
                            role="alert"
                            className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3.5 rounded-xl border border-rose-200 bg-rose-50/90 text-rose-900"
                        >
                            <div className="flex items-start gap-3">
                                <svg
                                    className="w-5 h-5 text-rose-600 shrink-0 mt-0.5"
                                    fill="none"
                                    viewBox="0 0 24 24"
                                    stroke="currentColor"
                                    strokeWidth={2}
                                >
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
                                </svg>
                                <div>
                                    <p className="text-sm font-bold">
                                        {peminjamanSummary.totalTerlambat} peminjaman buku telah melewati jatuh tempo!
                                    </p>
                                    <p className="text-xs text-rose-700 mt-0.5">
                                        Segera ingatkan peminjam untuk mengembalikan buku ke perpustakaan.
                                    </p>
                                </div>
                            </div>
                            {peminjamanStatusFilter !== "terlambat" && (
                                <Button
                                    variant="danger"
                                    size="sm"
                                    onClick={() => {
                                        setPeminjamanStatusFilter("terlambat")
                                        setSirkulasiPage(1)
                                    }}
                                >
                                    Lihat Terlambat
                                </Button>
                            )}
                        </div>
                    )}

                    {/* Filter Pills, Search & Export Toolbar */}
                    <div className="surface-card p-4 space-y-3">
                        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                            <div className="flex flex-wrap items-center gap-1.5">
                                {CIRCULATION_FILTERS.map((f) => {
                                    const active = peminjamanStatusFilter === f.value
                                    return (
                                        <button
                                            key={f.value}
                                            type="button"
                                            aria-pressed={active}
                                            onClick={() => {
                                                setPeminjamanStatusFilter(f.value)
                                                setSirkulasiPage(1)
                                            }}
                                            className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer border ${
                                                active
                                                    ? "bg-[var(--brand-primary)] text-white border-[var(--brand-primary)] shadow-2xs"
                                                    : "bg-white text-[var(--ink-secondary)] border-[var(--border-subtle)] hover:bg-slate-50 hover:text-[var(--ink-primary)]"
                                            }`}
                                        >
                                            {f.label}
                                        </button>
                                    )
                                })}
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                                <div className="relative flex-1 sm:flex-initial sm:w-64">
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
                                        aria-label="Cari sirkulasi berdasarkan peminjam, NIS, atau judul buku"
                                        placeholder="Cari peminjam, NIS, judul..."
                                        value={peminjamanSearch}
                                        onChange={(e) => {
                                            setPeminjamanSearch(e.target.value)
                                            setSirkulasiPage(1)
                                        }}
                                        className="input-field pl-9 pr-8"
                                    />
                                    {peminjamanSearch && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setPeminjamanSearch("")
                                                setSirkulasiPage(1)
                                            }}
                                            aria-label="Hapus pencarian sirkulasi"
                                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-[var(--ink-primary)] cursor-pointer"
                                        >
                                            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                                            </svg>
                                        </button>
                                    )}
                                </div>

                                <Button
                                    variant="outline"
                                    size="sm"
                                    loading={exportingSirkulasi}
                                    onClick={handleExportSirkulasi}
                                    icon={
                                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" />
                                        </svg>
                                    }
                                >
                                    Export Sirkulasi Excel
                                </Button>
                            </div>
                        </div>
                    </div>

                    {/* Circulation Ledger Table */}
                    {loadingPeminjaman ? (
                        <TableSkeleton rows={5} cols={canManageCirculation ? 7 : 6} />
                    ) : filteredPeminjaman.length === 0 ? (
                        <div className="surface-card">
                            <EmptyState
                                title={
                                    peminjamanSearch || peminjamanStatusFilter !== "all"
                                        ? "Tidak ada catatan sirkulasi yang cocok"
                                        : "Belum ada catatan peminjaman buku"
                                }
                                description={
                                    peminjamanSearch || peminjamanStatusFilter !== "all"
                                        ? "Ubah filter status atau kata kunci pencarian untuk melihat catatan lainnya."
                                        : canManageCirculation
                                            ? "Klik tombol Pinjam Buku untuk mencatat peminjaman pertama."
                                            : "Belum ada aktivitas peminjaman buku perpustakaan yang tercatat."
                                }
                                action={
                                    peminjamanSearch || peminjamanStatusFilter !== "all" ? (
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            onClick={() => {
                                                setPeminjamanStatusFilter("all")
                                                setPeminjamanSearch("")
                                            }}
                                        >
                                            Tampilkan Semua
                                        </Button>
                                    ) : canManageCirculation ? (
                                        <Button
                                            variant="primary"
                                            size="sm"
                                            disabled={bukuList.length === 0}
                                            onClick={() => openPinjamModal()}
                                        >
                                            + Catat Peminjaman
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
                                            <th>Buku</th>
                                            <th>Peminjam</th>
                                            <th>Pinjam &amp; Jatuh Tempo</th>
                                            <th className="text-center">Jml</th>
                                            <th className="text-center">Status</th>
                                            <th className="text-right">Denda</th>
                                            {canManageCirculation && <th className="text-right">Aksi</th>}
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {paginatedPeminjaman.map((item) => {
                                            const overdueDays =
                                                item.status === "dipinjam"
                                                    ? getDaysOverdue(item.jatuhTempo, todayWib)
                                                    : 0
                                            const isOverdue = item.status === "dipinjam" && overdueDays > 0
                                            const isReturning = returningId === item.id

                                            return (
                                                <tr key={item.id} className={isOverdue ? "bg-rose-50/35" : undefined}>
                                                    <td>
                                                        <p className="font-semibold text-[var(--ink-primary)]">
                                                            {item.buku.judul}
                                                        </p>
                                                        <div className="flex flex-wrap items-center gap-2 mt-0.5 text-xs text-[var(--ink-muted)]">
                                                            <span>{item.buku.penulis}</span>
                                                            {item.buku.lokasi && (
                                                                <span className="text-[11px] text-[var(--ink-subtle)]">
                                                                    • Rak {item.buku.lokasi}
                                                                </span>
                                                            )}
                                                        </div>
                                                    </td>
                                                    <td>
                                                        <p className="font-semibold text-[var(--ink-primary)]">
                                                            {item.namaPeminjam}
                                                        </p>
                                                        <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-xs text-[var(--ink-muted)]">
                                                            {item.kelas ? (
                                                                <span>Kelas {item.kelas}</span>
                                                            ) : (
                                                                <span>Guru / Staf</span>
                                                            )}
                                                            {item.siswa?.nis && (
                                                                <span className="font-mono text-[11px] text-[var(--ink-subtle)] tabular-nums">
                                                                    • NIS {item.siswa.nis}
                                                                </span>
                                                            )}
                                                        </div>
                                                        {item.catatan && (
                                                            <p className="text-[11px] text-[var(--ink-subtle)] mt-0.5 line-clamp-1">
                                                                {item.catatan}
                                                            </p>
                                                        )}
                                                    </td>
                                                    <td className="text-xs">
                                                        <div className="space-y-0.5 tabular-nums">
                                                            <p className="text-[var(--ink-secondary)]">
                                                                Pinjam: <span className="font-medium">{formatDateID(item.tanggalPinjam)}</span>
                                                            </p>
                                                            <p className={isOverdue ? "text-rose-700 font-semibold" : "text-[var(--ink-muted)]"}>
                                                                Tempo: <span>{formatDateID(item.jatuhTempo)}</span>
                                                            </p>
                                                            {item.tanggalKembali && (
                                                                <p className="text-teal-700">
                                                                    Kembali: <span className="font-medium">{formatDateID(item.tanggalKembali)}</span>
                                                                </p>
                                                            )}
                                                        </div>
                                                    </td>
                                                    <td className="text-center font-mono font-semibold text-[var(--ink-primary)] tabular-nums">
                                                        {item.jumlah}
                                                    </td>
                                                    <td className="text-center">
                                                        {item.status === "dipinjam" ? (
                                                            isOverdue ? (
                                                                <StatusBadge tone="danger" dot size="xs">
                                                                    Terlambat {overdueDays} hr
                                                                </StatusBadge>
                                                            ) : (
                                                                <StatusBadge tone="info" dot size="xs">
                                                                    Dipinjam
                                                                </StatusBadge>
                                                            )
                                                        ) : item.status === "kembali" ? (
                                                            <StatusBadge tone="success" dot size="xs">
                                                                Kembali
                                                            </StatusBadge>
                                                        ) : (
                                                            <StatusBadge tone="warning" dot size="xs">
                                                                Hilang
                                                            </StatusBadge>
                                                        )}
                                                    </td>
                                                    <td className="text-right font-mono text-xs tabular-nums text-[var(--ink-secondary)]">
                                                        {item.denda > 0 ? formatRupiah(item.denda) : "-"}
                                                    </td>
                                                    {canManageCirculation && (
                                                        <td className="text-right">
                                                            <div className="inline-flex items-center gap-1.5">
                                                                {item.status === "dipinjam" && (
                                                                    <>
                                                                        <button
                                                                            type="button"
                                                                            disabled={isReturning}
                                                                            onClick={() => handleReturnBook(item)}
                                                                            className="px-2.5 py-1 text-xs font-semibold text-teal-800 bg-teal-50 hover:bg-teal-100 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                                                                        >
                                                                            {isReturning ? "Menyimpan..." : "Kembalikan"}
                                                                        </button>
                                                                        <button
                                                                            type="button"
                                                                            disabled={isReturning}
                                                                            onClick={() => setPendingMarkLost(item)}
                                                                            className="px-2.5 py-1 text-xs font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                                                                        >
                                                                            Tandai Hilang
                                                                        </button>
                                                                    </>
                                                                )}
                                                                {isAdmin && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => setPendingDeletePeminjaman(item)}
                                                                        className="px-2.5 py-1 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-lg transition-colors cursor-pointer"
                                                                    >
                                                                        Hapus
                                                                    </button>
                                                                )}
                                                            </div>
                                                        </td>
                                                    )}
                                                </tr>
                                            )
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    )}

                    {/* Sirkulasi Pagination */}
                    {filteredPeminjaman.length > itemsPerPage && (
                        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-1">
                            <p className="text-xs text-[var(--ink-muted)] tabular-nums">
                                Menampilkan {sirkulasiStartIndex + 1}–{Math.min(sirkulasiStartIndex + itemsPerPage, filteredPeminjaman.length)} dari{" "}
                                <strong className="text-[var(--ink-primary)]">{filteredPeminjaman.length}</strong> catatan peminjaman
                            </p>
                            <div className="flex items-center gap-1.5">
                                <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => setSirkulasiPage((p) => Math.max(1, p - 1))}
                                    disabled={sirkulasiPage === 1}
                                >
                                    Sebelumnya
                                </Button>
                                <div className="flex items-center gap-1">
                                    {Array.from({ length: sirkulasiTotalPages }, (_, i) => i + 1)
                                        .filter((page) => page === 1 || page === sirkulasiTotalPages || Math.abs(page - sirkulasiPage) <= 1)
                                        .map((page, idx, arr) => (
                                            <span key={page} className="flex items-center">
                                                {idx > 0 && arr[idx - 1] !== page - 1 && (
                                                    <span className="px-1.5 text-xs text-[var(--ink-subtle)]">...</span>
                                                )}
                                                <button
                                                    type="button"
                                                    onClick={() => setSirkulasiPage(page)}
                                                    className={`w-8 h-8 rounded-[10px] text-xs font-semibold tabular-nums transition-colors cursor-pointer ${
                                                        sirkulasiPage === page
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
                                    onClick={() => setSirkulasiPage((p) => Math.min(sirkulasiTotalPages, p + 1))}
                                    disabled={sirkulasiPage === sirkulasiTotalPages}
                                >
                                    Berikutnya
                                </Button>
                            </div>
                        </div>
                    )}
                </>
            )}

            {/* Modal Pinjam Buku */}
            <Modal
                isOpen={showPinjamModal}
                onClose={closePinjamModal}
                title="Catat Peminjaman Buku"
                description="Pilih buku dari katalog serta data peminjam untuk mencatat transaksi sirkulasi."
                maxWidth="lg"
            >
                <form onSubmit={handleSubmitPinjam} className="space-y-4">
                    <div>
                        <label htmlFor="pinjam-buku" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                            Pilih Buku *
                        </label>
                        <select
                            id="pinjam-buku"
                            required
                            value={pinjamBukuId}
                            onChange={(e) => setPinjamBukuId(e.target.value)}
                            className="input-field cursor-pointer"
                        >
                            <option value="">-- Pilih Judul Buku --</option>
                            {bukuList.map((b) => {
                                const avail = getBookAvailable(b)
                                return (
                                    <option key={b.id} value={b.id} disabled={avail === 0 && b.id !== pinjamBukuId}>
                                        {b.judul} (Tersedia: {avail}/{b.jumlahCopy})
                                    </option>
                                )
                            })}
                        </select>
                        {selectedPinjamBook && (
                            <div className="mt-1.5 flex items-center justify-between text-xs text-[var(--ink-muted)]">
                                <span>Penulis: {selectedPinjamBook.penulis}</span>
                                <StatusBadge tone={selectedBookAvailable > 0 ? "success" : "danger"} size="xs">
                                    Tersedia {selectedBookAvailable} / {selectedPinjamBook.jumlahCopy}
                                </StatusBadge>
                            </div>
                        )}
                    </div>

                    {/* Borrower Mode Toggle */}
                    <div>
                        <span className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                            Jenis Peminjam *
                        </span>
                        <div className="inline-flex items-center p-1 bg-slate-100 rounded-[10px] border border-[var(--border-subtle)] w-full">
                            <button
                                type="button"
                                aria-pressed={borrowerMode === "siswa"}
                                onClick={() => {
                                    setBorrowerMode("siswa")
                                    setPinjamSiswaId("")
                                    setPinjamNama("")
                                }}
                                className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                                    borrowerMode === "siswa"
                                        ? "bg-white text-[var(--brand-primary)] shadow-2xs"
                                        : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                                }`}
                            >
                                Siswa
                            </button>
                            <button
                                type="button"
                                aria-pressed={borrowerMode === "guru"}
                                onClick={() => {
                                    setBorrowerMode("guru")
                                    setPinjamSiswaId("")
                                    setPinjamNama("")
                                }}
                                className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                                    borrowerMode === "guru"
                                        ? "bg-white text-[var(--brand-primary)] shadow-2xs"
                                        : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                                }`}
                            >
                                Guru / Staf
                            </button>
                        </div>
                    </div>

                    {borrowerMode === "siswa" ? (
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                            <div>
                                <label htmlFor="pinjam-kelas" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                    Kelas *
                                </label>
                                <select
                                    id="pinjam-kelas"
                                    value={pinjamKelas}
                                    onChange={(e) => {
                                        setPinjamKelas(e.target.value)
                                        setPinjamSiswaId("")
                                        setPinjamNama("")
                                    }}
                                    className="input-field cursor-pointer"
                                >
                                    {[1, 2, 3, 4, 5, 6].map((k) => (
                                        <option key={k} value={k}>
                                            Kelas {k}
                                        </option>
                                    ))}
                                </select>
                            </div>
                            <div className="sm:col-span-2">
                                <label htmlFor="pinjam-siswa" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                    Nama Siswa *
                                </label>
                                <select
                                    id="pinjam-siswa"
                                    required
                                    disabled={loadingSiswa}
                                    value={pinjamSiswaId}
                                    onChange={(e) => {
                                        const selectedId = e.target.value
                                        setPinjamSiswaId(selectedId)
                                        const found = siswaOptions.find((s) => s.id === selectedId)
                                        setPinjamNama(found ? found.nama : "")
                                        if (found) {
                                            setPinjamKelas(String(found.kelas))
                                        }
                                    }}
                                    className="input-field cursor-pointer"
                                >
                                    <option value="">
                                        {loadingSiswa
                                            ? "Memuat daftar siswa..."
                                            : siswaOptions.length === 0
                                                ? "Tidak ada siswa aktif di kelas ini"
                                                : "-- Pilih Siswa --"}
                                    </option>
                                    {siswaOptions.map((s) => (
                                        <option key={s.id} value={s.id}>
                                            {s.nama} ({s.nis})
                                        </option>
                                    ))}
                                </select>
                                {siswaLoadError && (
                                    <p className="text-[11px] text-rose-600 mt-1">{siswaLoadError}</p>
                                )}
                            </div>
                        </div>
                    ) : (
                        <div>
                            <label htmlFor="pinjam-nama" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                Nama Guru / Staf *
                            </label>
                            <input
                                id="pinjam-nama"
                                type="text"
                                required
                                value={pinjamNama}
                                onChange={(e) => setPinjamNama(e.target.value)}
                                className="input-field"
                                placeholder="Masukkan nama lengkap guru atau staf"
                            />
                        </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                        <div>
                            <label htmlFor="pinjam-tanggal" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                Tanggal Pinjam *
                            </label>
                            <input
                                id="pinjam-tanggal"
                                type="date"
                                required
                                value={pinjamTanggal}
                                onChange={(e) => {
                                    const next = e.target.value
                                    setPinjamTanggal(next)
                                    if (next && (!pinjamJatuhTempo || pinjamJatuhTempo < next)) {
                                        setPinjamJatuhTempo(addDaysISO(next, 7))
                                    }
                                }}
                                className="input-field font-mono tabular-nums"
                            />
                        </div>
                        <div>
                            <label htmlFor="pinjam-jatuh-tempo" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                Jatuh Tempo *
                            </label>
                            <input
                                id="pinjam-jatuh-tempo"
                                type="date"
                                required
                                min={pinjamTanggal || undefined}
                                value={pinjamJatuhTempo}
                                onChange={(e) => setPinjamJatuhTempo(e.target.value)}
                                className="input-field font-mono tabular-nums"
                            />
                        </div>
                        <div>
                            <label htmlFor="pinjam-jumlah" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                Jumlah *
                            </label>
                            <input
                                id="pinjam-jumlah"
                                type="number"
                                min="1"
                                max={selectedBookAvailable > 0 ? selectedBookAvailable : undefined}
                                required
                                value={pinjamJumlah}
                                onChange={(e) => setPinjamJumlah(e.target.value)}
                                className="input-field font-mono tabular-nums"
                            />
                        </div>
                    </div>

                    <div>
                        <label htmlFor="pinjam-catatan" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                            Catatan (Opsional)
                        </label>
                        <textarea
                            id="pinjam-catatan"
                            rows={2}
                            value={pinjamCatatan}
                            onChange={(e) => setPinjamCatatan(e.target.value)}
                            className="input-field resize-none"
                            placeholder="Contoh: Untuk kegiatan literasi pagi / tugas kelompok"
                        />
                    </div>

                    <div className="flex justify-end gap-2.5 pt-4 border-t border-[var(--border-subtle)]">
                        <Button variant="outline" disabled={savingPinjam} onClick={closePinjamModal}>
                            Batal
                        </Button>
                        <Button
                            type="submit"
                            variant="primary"
                            loading={savingPinjam}
                            disabled={Boolean(selectedPinjamBook && selectedBookAvailable === 0)}
                        >
                            Simpan Peminjaman
                        </Button>
                    </div>
                </form>
            </Modal>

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
                            aria-label="Cari buku online berdasarkan judul, penulis, atau ISBN"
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

            {/* Add/Edit Book Modal */}
            <Modal
                isOpen={showModal}
                onClose={closeFormModal}
                title={editingBuku ? "Edit Data Buku" : "Tambah Buku Baru"}
                description="Lengkapi informasi bibliografi dan lokasi penyimpanan buku."
                maxWidth="lg"
            >
                <form onSubmit={handleSubmit} className="space-y-4">
                    <div>
                        <label htmlFor="buku-judul" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                            Judul Buku *
                        </label>
                        <input
                            id="buku-judul"
                            type="text"
                            required
                            value={formData.judul}
                            onChange={(e) => setFormData({ ...formData, judul: e.target.value })}
                            className="input-field"
                            placeholder="Contoh: Matematika Kelas 4 Kurikulum Merdeka"
                        />
                    </div>
                    <div>
                        <label htmlFor="buku-penulis" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                            Penulis *
                        </label>
                        <input
                            id="buku-penulis"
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
                            <label htmlFor="buku-penerbit" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                Penerbit
                            </label>
                            <input
                                id="buku-penerbit"
                                type="text"
                                value={formData.penerbit}
                                onChange={(e) => setFormData({ ...formData, penerbit: e.target.value })}
                                className="input-field"
                            />
                        </div>
                        <div>
                            <label htmlFor="buku-tahun" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                Tahun Terbit
                            </label>
                            <input
                                id="buku-tahun"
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
                            <label htmlFor="buku-kategori" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                Kategori *
                            </label>
                            <select
                                id="buku-kategori"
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
                            <label htmlFor="buku-kelas" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                Kelas
                            </label>
                            <select
                                id="buku-kelas"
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
                            <label htmlFor="buku-jumlah" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                Jumlah Eksemplar
                            </label>
                            <input
                                id="buku-jumlah"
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
                            <label htmlFor="buku-isbn" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                ISBN
                            </label>
                            <input
                                id="buku-isbn"
                                type="text"
                                value={formData.isbn}
                                onChange={(e) => setFormData({ ...formData, isbn: e.target.value })}
                                className="input-field font-mono tabular-nums"
                                placeholder="978-xxx-xxx-xxx-x"
                            />
                        </div>
                        <div>
                            <label htmlFor="buku-lokasi" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                Lokasi / Rak
                            </label>
                            <input
                                id="buku-lokasi"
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

            {/* Confirm Delete Book */}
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

            {/* Confirm Mark Lost */}
            <ConfirmDialog
                open={pendingMarkLost !== null}
                title="Tandai Buku Hilang"
                message={`Tandai peminjaman buku "${pendingMarkLost?.buku.judul || ""}" oleh ${pendingMarkLost?.namaPeminjam || ""} (${pendingMarkLost?.jumlah || 1} eks) sebagai hilang?`}
                confirmLabel="Tandai Hilang"
                variant="warning"
                loading={markingLost}
                onConfirm={executeMarkLost}
                onCancel={() => setPendingMarkLost(null)}
            />

            {/* Confirm Delete Circulation Record */}
            <ConfirmDialog
                open={pendingDeletePeminjaman !== null}
                title="Hapus Catatan Sirkulasi"
                message={`Yakin ingin menghapus catatan peminjaman "${pendingDeletePeminjaman?.buku.judul || ""}" oleh ${pendingDeletePeminjaman?.namaPeminjam || ""}?`}
                confirmLabel="Hapus Catatan"
                variant="danger"
                loading={deletingPeminjaman}
                onConfirm={executeDeletePeminjaman}
                onCancel={() => setPendingDeletePeminjaman(null)}
            />
        </div>
    )
}
