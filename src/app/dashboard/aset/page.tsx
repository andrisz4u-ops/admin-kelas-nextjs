"use client"

import { useSession } from "next-auth/react"
import { useEffect, useMemo, useRef, useState, useCallback } from "react"
import toast from "react-hot-toast"
import { exportJsonToExcel } from "@/lib/browserExcel"
import {
    DEFAULT_UMUR_EKONOMIS_BY_KIB,
    computeAssetDepreciation,
    type AssetDepreciationResult,
} from "@/lib/assetDepreciation"
import { generateQrSvgDataUrl } from "@/lib/qrSvg"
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
    kodeBarang: string | null
    nomorRegister: string | null
    kib: string
    kategori: string
    jumlah: number
    kondisi: string
    lokasi: string | null
    tahunPerolehan: number
    sumberDana: string
    hargaPerolehan: number
    nilaiPerUnit: number | null
    umurEkonomis: number | null
    statusAset: string
    buktiKepemilikan: string | null
    tanggalBeli: string | null
    keterangan: string | null
    depreciation?: AssetDepreciationResult
}

interface MutasiAsetRecord {
    id: string
    asetId: string
    jenis: string
    tanggal: string
    lokasiLama: string | null
    lokasiBaru: string | null
    kondisiLama: string | null
    kondisiBaru: string | null
    nomorBeritaAcara: string | null
    keterangan: string | null
    userId: string | null
    createdAt: string
    aset?: {
        id: string
        namaAset: string
        kodeBarang: string | null
        kib: string
    }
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

const MUTASI_JENIS_META: Record<string, { label: string; tone: StatusTone }> = {
    MUTASI_LOKASI: { label: "Mutasi Lokasi", tone: "info" },
    UBAH_KONDISI: { label: "Ubah Kondisi", tone: "warning" },
    PEMELIHARAAN: { label: "Pemeliharaan", tone: "success" },
    PENGHAPUSAN: { label: "BA Penghapusan", tone: "danger" },
}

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
    return `Rp ${Math.round(amount).toLocaleString("id-ID")}`
}

function getTodayInputDate(): string {
    const now = new Date()
    const y = now.getFullYear()
    const m = String(now.getMonth() + 1).padStart(2, "0")
    const d = String(now.getDate()).padStart(2, "0")
    return `${y}-${m}-${d}`
}

function formatDateID(dateStr: string): string {
    if (!dateStr) return "-"
    const datePart = dateStr.split("T")[0]
    const [y, m, d] = datePart.split("-").map(Number)
    if (!y || !m || !d) return dateStr
    const dt = new Date(Date.UTC(y, m - 1, d))
    return dt.toLocaleDateString("id-ID", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
    })
}

function getAssetDepreciation(aset: Aset): AssetDepreciationResult {
    return aset.depreciation ?? computeAssetDepreciation(aset)
}

function buildQrPayload(a: Aset): string {
    return `KIB:${a.kib}|${a.kodeBarang || a.id}|${a.namaAset}|${a.tahunPerolehan}|${a.lokasi || "-"}`
}

function QrStickerCard({ aset, schoolName }: { aset: Aset; schoolName: string }) {
    const qrDataUrl = useMemo(() => generateQrSvgDataUrl(buildQrPayload(aset)), [aset])
    return (
        <div className="border-2 border-slate-900 rounded-lg p-3 bg-white flex items-center gap-3 break-inside-avoid">
            <div className="shrink-0 bg-white p-1 border border-slate-200 rounded">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                    src={qrDataUrl}
                    alt={`QR Code ${aset.namaAset}`}
                    className="w-24 h-24 block"
                />
            </div>
            <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center justify-between gap-2 border-b border-slate-300 pb-1">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-900 truncate">
                        {schoolName}
                    </p>
                    <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 bg-slate-900 text-white rounded shrink-0">
                        KIB {aset.kib}
                    </span>
                </div>
                <p className="font-mono text-[11px] font-bold text-[var(--brand-primary)] truncate">
                    {aset.kodeBarang || aset.id}
                    {aset.nomorRegister ? ` / Reg. ${aset.nomorRegister}` : ""}
                </p>
                <p className="text-xs font-bold text-slate-900 leading-snug line-clamp-2">
                    {aset.namaAset}
                </p>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-slate-600 pt-0.5">
                    <span className="font-mono tabular-nums">Thn: {aset.tahunPerolehan}</span>
                    <span>•</span>
                    <span className="truncate">Lokasi: {aset.lokasi || "-"}</span>
                </div>
            </div>
        </div>
    )
}

function QrLabelModal({
    isOpen,
    onClose,
    assets,
    schoolName,
    onPrint,
}: {
    isOpen: boolean
    onClose: () => void
    assets: Aset[]
    schoolName: string
    onPrint: () => void
}) {
    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title={`Cetak Stiker QR Inventaris (${assets.length} Aset)`}
            description="Stiker QR inventaris KIB siap cetak untuk ditempel pada barang milik sekolah."
            maxWidth="4xl"
        >
            <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 border border-[var(--border-subtle)]">
                    <p className="text-xs text-[var(--ink-secondary)]">
                        Menampilkan <strong className="text-[var(--ink-primary)]">{assets.length}</strong> stiker QR aktif. Gunakan kertas stiker A4 saat mencetak.
                    </p>
                    <div className="flex items-center gap-2">
                        <Button variant="outline" size="sm" onClick={onClose}>
                            Tutup
                        </Button>
                        <Button
                            variant="primary"
                            size="sm"
                            onClick={onPrint}
                            disabled={assets.length === 0}
                            icon={
                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M6.72 13.829c-.24.03-.48.062-.72.096m.72-.096a42.415 42.415 0 0110.56 0m-10.56 0L6.34 18m10.94-4.171c.24.03.48.062.72.096m-.72-.096L17.66 18m0 0l.229 2.523a1.125 1.125 0 01-1.12 1.227H7.231c-.662 0-1.18-.568-1.12-1.227L6.34 18m11.318 0h1.091A2.25 2.25 0 0021 15.75V9.456c0-1.081-.768-2.015-1.837-2.175a48.055 48.055 0 00-1.913-.247M6.34 18H5.25A2.25 2.25 0 013 15.75V9.456c0-1.081.768-2.015 1.837-2.175a48.041 48.041 0 011.913-.247m10.5 0a48.536 48.536 0 00-10.5 0m10.5 0V3.375c0-.621-.504-1.125-1.125-1.125h-8.25c-.621 0-1.125.504-1.125 1.125v3.659M18 10.5h.008v.008H18V10.5zm-3 0h.008v.008H15V10.5z" />
                                </svg>
                            }
                        >
                            Cetak Stiker QR
                        </Button>
                    </div>
                </div>

                {assets.length === 0 ? (
                    <EmptyState
                        title="Tidak ada aset untuk dicetak"
                        description="Pilih minimal satu aset aktif untuk menghasilkan stiker QR."
                    />
                ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {assets.map((aset) => (
                            <QrStickerCard key={aset.id} aset={aset} schoolName={schoolName} />
                        ))}
                    </div>
                )}
            </div>
        </Modal>
    )
}

function MutasiModal({
    aset,
    isOpen,
    onClose,
    isAdmin,
    canMutate,
    onMutated,
}: {
    aset: Aset | null
    isOpen: boolean
    onClose: () => void
    isAdmin: boolean
    canMutate: boolean
    onMutated: (updatedAset: Aset) => void
}) {
    const [timeline, setTimeline] = useState<MutasiAsetRecord[]>([])
    const [loadingTimeline, setLoadingTimeline] = useState(false)
    const [submitting, setSubmitting] = useState(false)

    const [jenis, setJenis] = useState("MUTASI_LOKASI")
    const [tanggal, setTanggal] = useState(getTodayInputDate())
    const [lokasiBaru, setLokasiBaru] = useState("")
    const [kondisiBaru, setKondisiBaru] = useState("Baik")
    const [nomorBeritaAcara, setNomorBeritaAcara] = useState("")
    const [keterangan, setKeterangan] = useState("")

    const loadTimeline = useCallback(async (asetId: string) => {
        setLoadingTimeline(true)
        try {
            const res = await fetch(`/api/aset/mutasi?asetId=${encodeURIComponent(asetId)}`, { cache: "no-store" })
            if (res.ok) {
                const data = await res.json()
                setTimeline(Array.isArray(data) ? data : [])
            } else {
                toast.error("Gagal memuat riwayat mutasi aset")
            }
        } catch (err) {
            console.error("Error loading mutasi timeline:", err)
            toast.error("Gagal memuat riwayat mutasi aset")
        } finally {
            setLoadingTimeline(false)
        }
    }, [])

    useEffect(() => {
        if (isOpen && aset) {
            setJenis("MUTASI_LOKASI")
            setTanggal(getTodayInputDate())
            setLokasiBaru(aset.lokasi || "")
            setKondisiBaru(aset.kondisi || "Baik")
            setNomorBeritaAcara("")
            setKeterangan("")
            loadTimeline(aset.id)
        }
    }, [isOpen, aset, loadTimeline])

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault()
        if (!aset || submitting) return

        if (jenis === "MUTASI_LOKASI" && !lokasiBaru.trim()) {
            toast.error("Lokasi baru wajib diisi")
            return
        }
        if (jenis === "PENGHAPUSAN" && !nomorBeritaAcara.trim()) {
            toast.error("Nomor Berita Acara wajib diisi untuk penghapusan aset")
            return
        }

        setSubmitting(true)
        try {
            const res = await fetch("/api/aset/mutasi", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    asetId: aset.id,
                    jenis,
                    tanggal,
                    lokasiBaru: jenis === "MUTASI_LOKASI" ? lokasiBaru.trim() : undefined,
                    kondisiBaru: jenis === "UBAH_KONDISI" ? kondisiBaru : undefined,
                    nomorBeritaAcara: nomorBeritaAcara.trim() || undefined,
                    keterangan: keterangan.trim() || undefined,
                }),
            })
            const data = await res.json().catch(() => null)
            if (!res.ok) {
                toast.error(data?.error || "Gagal mencatat mutasi aset")
                return
            }

            toast.success("Riwayat mutasi aset berhasil dicatat")
            setNomorBeritaAcara("")
            setKeterangan("")
            if (data?.mutasi) {
                setTimeline((prev) => [data.mutasi, ...prev])
            } else {
                loadTimeline(aset.id)
            }
            if (data?.aset) {
                onMutated(data.aset)
            }
        } catch (err) {
            console.error("Error submitting mutasi:", err)
            toast.error("Terjadi kesalahan saat mencatat mutasi aset")
        } finally {
            setSubmitting(false)
        }
    }

    if (!aset) return null

    const dep = getAssetDepreciation(aset)

    return (
        <Modal
            isOpen={isOpen}
            onClose={() => {
                if (!submitting) onClose()
            }}
            title="Mutasi & Berita Acara Aset"
            description="Catat perpindahan lokasi, perubahan kondisi, pemeliharaan, atau Berita Acara Penghapusan aset."
            maxWidth="2xl"
        >
            <div className="space-y-5">
                {/* Asset Summary Strip */}
                <div className="p-3.5 rounded-xl bg-slate-50 border border-[var(--border-subtle)] flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                            <StatusBadge tone={getKibTone(aset.kib)} size="xs">
                                KIB {aset.kib}
                            </StatusBadge>
                            {aset.statusAset === "dihapuskan" ? (
                                <StatusBadge tone="danger" size="xs">
                                    Dihapuskan
                                </StatusBadge>
                            ) : (
                                <StatusBadge tone={getKondisiTone(aset.kondisi)} dot size="xs">
                                    {aset.kondisi}
                                </StatusBadge>
                            )}
                            {aset.kodeBarang && (
                                <span className="font-mono text-[11px] text-[var(--brand-primary)] font-semibold">
                                    {aset.kodeBarang}
                                    {aset.nomorRegister ? ` / ${aset.nomorRegister}` : ""}
                                </span>
                            )}
                        </div>
                        <p className="font-semibold text-sm text-[var(--ink-primary)]">{aset.namaAset}</p>
                        <p className="text-xs text-[var(--ink-muted)]">
                            Lokasi saat ini: <strong className="text-[var(--ink-secondary)]">{aset.lokasi || "Belum diisi"}</strong> • Nilai Buku:{" "}
                            <span className="font-mono tabular-nums font-semibold text-[var(--ink-primary)]">
                                Rp {dep.nilaiBukuTotal.toLocaleString("id-ID")}
                            </span>{" "}
                            ({dep.persenTersisa}%)
                        </p>
                    </div>
                </div>

                {/* Record Mutation Form */}
                {canMutate && (
                    <form onSubmit={handleSubmit} className="space-y-3.5 p-4 rounded-xl border border-[var(--border-subtle)] bg-white">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--ink-muted)]">
                            Catat Mutasi / Berita Acara Baru
                        </h4>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                                <label htmlFor="mutasi-jenis" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1">
                                    Jenis Pencatatan *
                                </label>
                                <select
                                    id="mutasi-jenis"
                                    value={jenis}
                                    onChange={(e) => setJenis(e.target.value)}
                                    className="input-field cursor-pointer"
                                >
                                    <option value="MUTASI_LOKASI">Mutasi Lokasi</option>
                                    <option value="UBAH_KONDISI">Ubah Kondisi</option>
                                    <option value="PEMELIHARAAN">Pemeliharaan / Servis</option>
                                    {isAdmin && <option value="PENGHAPUSAN">Berita Acara Penghapusan</option>}
                                </select>
                            </div>
                            <div>
                                <label htmlFor="mutasi-tanggal" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1">
                                    Tanggal *
                                </label>
                                <input
                                    id="mutasi-tanggal"
                                    type="date"
                                    required
                                    value={tanggal}
                                    onChange={(e) => setTanggal(e.target.value)}
                                    className="input-field font-mono tabular-nums"
                                />
                            </div>
                        </div>

                        {jenis === "MUTASI_LOKASI" && (
                            <div>
                                <label htmlFor="mutasi-lokasi-baru" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1">
                                    Lokasi Baru *
                                </label>
                                <input
                                    id="mutasi-lokasi-baru"
                                    type="text"
                                    required
                                    value={lokasiBaru}
                                    onChange={(e) => setLokasiBaru(e.target.value)}
                                    className="input-field"
                                    placeholder="Contoh: Ruang Kelas 6 / Ruang Perpustakaan"
                                />
                            </div>
                        )}

                        {jenis === "UBAH_KONDISI" && (
                            <div>
                                <label htmlFor="mutasi-kondisi-baru" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1">
                                    Kondisi Baru *
                                </label>
                                <select
                                    id="mutasi-kondisi-baru"
                                    value={kondisiBaru}
                                    onChange={(e) => setKondisiBaru(e.target.value)}
                                    className="input-field cursor-pointer"
                                >
                                    {KONDISI_ASET.map((k) => (
                                        <option key={k} value={k}>
                                            {k}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        )}

                        <div>
                            <label htmlFor="mutasi-nomor-ba" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1">
                                Nomor Berita Acara {jenis === "PENGHAPUSAN" ? "*" : "(Opsional)"}
                            </label>
                            <input
                                id="mutasi-nomor-ba"
                                type="text"
                                required={jenis === "PENGHAPUSAN"}
                                value={nomorBeritaAcara}
                                onChange={(e) => setNomorBeritaAcara(e.target.value)}
                                className="input-field font-mono"
                                placeholder={jenis === "PENGHAPUSAN" ? "Contoh: BA/012/SDN2/2026" : "Opsional, misal No. BA / Surat Tugas"}
                            />
                            {jenis === "PENGHAPUSAN" && (
                                <p className="text-[11px] text-rose-700 mt-1">
                                    Penghapusan akan menandai status aset menjadi <strong>Dihapuskan</strong> dan nilai buku menjadi Rp 0.
                                </p>
                            )}
                        </div>

                        <div>
                            <label htmlFor="mutasi-keterangan" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1">
                                Keterangan
                            </label>
                            <textarea
                                id="mutasi-keterangan"
                                rows={2}
                                value={keterangan}
                                onChange={(e) => setKeterangan(e.target.value)}
                                className="input-field"
                                placeholder="Catatan kronologi mutasi, pemeliharaan, atau alasan penghapusan..."
                            />
                        </div>

                        <div className="flex justify-end pt-1">
                            <Button
                                type="submit"
                                variant={jenis === "PENGHAPUSAN" ? "danger" : "primary"}
                                size="sm"
                                loading={submitting}
                            >
                                {jenis === "PENGHAPUSAN" ? "Terbitkan BA Penghapusan" : "Simpan Riwayat Mutasi"}
                            </Button>
                        </div>
                    </form>
                )}

                {/* Mutation Timeline */}
                <div className="space-y-2.5">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--ink-muted)]">
                        Linimasa Mutasi &amp; Pemeliharaan ({timeline.length})
                    </h4>
                    {loadingTimeline ? (
                        <div className="p-6 text-center text-xs text-[var(--ink-muted)] bg-slate-50 rounded-xl border border-[var(--border-subtle)]">
                            Memuat riwayat mutasi...
                        </div>
                    ) : timeline.length === 0 ? (
                        <div className="p-6 text-center text-xs text-[var(--ink-muted)] bg-slate-50 rounded-xl border border-dashed border-[var(--border-strong)]">
                            Belum ada catatan mutasi, pemeliharaan, atau berita acara untuk aset ini.
                        </div>
                    ) : (
                        <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
                            {timeline.map((item) => {
                                const meta = MUTASI_JENIS_META[item.jenis] || { label: item.jenis, tone: "neutral" as StatusTone }
                                return (
                                    <div
                                        key={item.id}
                                        className="p-3 rounded-xl bg-white border border-[var(--border-subtle)] space-y-1.5"
                                    >
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <div className="flex items-center gap-2">
                                                <StatusBadge tone={meta.tone} size="xs">
                                                    {meta.label}
                                                </StatusBadge>
                                                {item.nomorBeritaAcara && (
                                                    <span className="font-mono text-[11px] font-semibold text-[var(--ink-secondary)] bg-slate-100 px-2 py-0.5 rounded">
                                                        BA: {item.nomorBeritaAcara}
                                                    </span>
                                                )}
                                            </div>
                                            <span className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
                                                {formatDateID(item.tanggal)}
                                            </span>
                                        </div>

                                        {item.jenis === "MUTASI_LOKASI" && (
                                            <p className="text-xs text-[var(--ink-secondary)]">
                                                Lokasi: <span className="text-[var(--ink-muted)]">{item.lokasiLama || "-"}</span>{" "}
                                                <span className="font-bold text-[var(--brand-primary)]">&rarr;</span>{" "}
                                                <strong className="text-[var(--ink-primary)]">{item.lokasiBaru || "-"}</strong>
                                            </p>
                                        )}
                                        {item.jenis === "UBAH_KONDISI" && (
                                            <p className="text-xs text-[var(--ink-secondary)]">
                                                Kondisi: <span className="text-[var(--ink-muted)]">{item.kondisiLama || "-"}</span>{" "}
                                                <span className="font-bold text-[var(--brand-primary)]">&rarr;</span>{" "}
                                                <strong className="text-[var(--ink-primary)]">{item.kondisiBaru || "-"}</strong>
                                            </p>
                                        )}
                                        {item.keterangan && (
                                            <p className="text-xs text-[var(--ink-muted)] leading-relaxed">{item.keterangan}</p>
                                        )}
                                    </div>
                                )
                            })}
                        </div>
                    )}
                </div>
            </div>
        </Modal>
    )
}

export default function AsetPage() {
    const { data: session } = useSession()
    const role = session?.user?.role
    const isAdmin = role === "admin"
    const canMutate = role === "admin" || role === "guru"

    const [asetList, setAsetList] = useState<Aset[]>([])
    const [schoolName, setSchoolName] = useState("SDN 2 Nangerang")
    const [loading, setLoading] = useState(true)
    const [searchQuery, setSearchQuery] = useState("")
    const [filterKib, setFilterKib] = useState("")
    const [filterKondisi, setFilterKondisi] = useState("")
    const [filterSumberDana, setFilterSumberDana] = useState("")
    const [filterStatus, setFilterStatus] = useState("")
    const [currentPage, setCurrentPage] = useState(1)
    const itemsPerPage = 10

    const [showModal, setShowModal] = useState(false)
    const [editingAset, setEditingAset] = useState<Aset | null>(null)
    const [saving, setSaving] = useState(false)
    const [exporting, setExporting] = useState(false)
    const [importing, setImporting] = useState(false)
    const importFileInputRef = useRef<HTMLInputElement>(null)

    const [pendingDelete, setPendingDelete] = useState<Aset | null>(null)
    const [deleting, setDeleting] = useState(false)

    const [mutasiAset, setMutasiAset] = useState<Aset | null>(null)
    const [qrAssets, setQrAssets] = useState<Aset[]>([])
    const [showQrModal, setShowQrModal] = useState(false)

    const currentYear = new Date().getFullYear()
    const [formData, setFormData] = useState({
        namaAset: "",
        kodeBarang: "",
        nomorRegister: "",
        kib: "B",
        kategori: "Perabot",
        jumlah: "1",
        kondisi: "Baik",
        lokasi: "",
        tahunPerolehan: currentYear.toString(),
        sumberDana: "BOS Reguler",
        hargaPerolehan: "",
        nilaiPerUnit: "",
        umurEkonomis: "",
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
        fetch("/api/settings/school")
            .then((r) => (r.ok ? r.json() : null))
            .then((data) => {
                if (data?.namaSekolah) setSchoolName(data.namaSekolah)
            })
            .catch(() => {})
    }, [])

    useEffect(() => {
        const handleAfterPrint = () => {
            document.body.classList.remove("printing-jurnal")
        }
        window.addEventListener("afterprint", handleAfterPrint)
        return () => {
            window.removeEventListener("afterprint", handleAfterPrint)
            document.body.classList.remove("printing-jurnal")
        }
    }, [])

    const handlePrintQr = () => {
        document.body.classList.add("printing-jurnal")
        setTimeout(() => {
            window.print()
        }, 60)
    }

    const resetForm = () => {
        setFormData({
            namaAset: "",
            kodeBarang: "",
            nomorRegister: "",
            kib: "B",
            kategori: "Perabot",
            jumlah: "1",
            kondisi: "Baik",
            lokasi: "",
            tahunPerolehan: currentYear.toString(),
            sumberDana: "BOS Reguler",
            hargaPerolehan: "",
            nilaiPerUnit: "",
            umurEkonomis: "",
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
            kodeBarang: formData.kodeBarang.trim() || null,
            nomorRegister: formData.nomorRegister.trim() || null,
            kib: formData.kib,
            kategori: formData.kategori,
            jumlah: parseInt(formData.jumlah, 10) || 1,
            kondisi: formData.kondisi,
            lokasi: formData.lokasi.trim() || null,
            tahunPerolehan: parseInt(formData.tahunPerolehan, 10),
            sumberDana: formData.sumberDana,
            hargaPerolehan: parseFloat(formData.hargaPerolehan) || 0,
            nilaiPerUnit: formData.nilaiPerUnit !== "" ? parseFloat(formData.nilaiPerUnit) : null,
            umurEkonomis: formData.umurEkonomis.trim() !== "" ? parseInt(formData.umurEkonomis, 10) : null,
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
            kodeBarang: aset.kodeBarang || "",
            nomorRegister: aset.nomorRegister || "",
            kib: aset.kib,
            kategori: aset.kategori,
            jumlah: aset.jumlah.toString(),
            kondisi: aset.kondisi,
            lokasi: aset.lokasi || "",
            tahunPerolehan: aset.tahunPerolehan.toString(),
            sumberDana: aset.sumberDana,
            hargaPerolehan: aset.hargaPerolehan.toString(),
            nilaiPerUnit: aset.nilaiPerUnit != null ? aset.nilaiPerUnit.toString() : "",
            umurEkonomis: aset.umurEkonomis != null ? aset.umurEkonomis.toString() : "",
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

    const handleDownloadTemplate = async () => {
        try {
            await exportJsonToExcel({
                rows: [
                    {
                        "Nama Aset": "Meja Siswa Kayu Jati",
                        KIB: "B",
                        Kategori: "Perabot",
                        Jumlah: 28,
                        Kondisi: "Baik",
                        Lokasi: "Ruang Kelas 4",
                        Tahun: currentYear,
                        "Sumber Dana": "BOS Reguler",
                        "Harga Satuan": 450000,
                        "Nilai Per Unit": 400000,
                        "Tgl Beli": `${currentYear}-01-15`,
                        "Bukti Kepemilikan": "Faktur No. 01/BOS/2026",
                        Keterangan: "Pengadaan mebel kelas",
                    },
                    {
                        "Nama Aset": "Proyektor LCD Epson",
                        KIB: "B",
                        Kategori: "Elektronik",
                        Jumlah: 2,
                        Kondisi: "Baik",
                        Lokasi: "Ruang Guru",
                        Tahun: currentYear - 1,
                        "Sumber Dana": "BOS Kinerja",
                        "Harga Satuan": 6500000,
                        "Nilai Per Unit": 5500000,
                        "Tgl Beli": `${currentYear - 1}-07-20`,
                        "Bukti Kepemilikan": "Kwitansi #088",
                        Keterangan: "Media pembelajaran multimedia",
                    },
                ],
                sheetName: "Template Import Aset",
                fileName: "Template_Import_Aset_KIB.xlsx",
                colWidths: [28, 8, 18, 10, 14, 18, 10, 16, 16, 16, 14, 24, 28],
            })
            toast.success("Template Excel aset KIB berhasil diunduh")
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
            (aset.kodeBarang && aset.kodeBarang.toLowerCase().includes(q)) ||
            (aset.nomorRegister && aset.nomorRegister.toLowerCase().includes(q)) ||
            (aset.lokasi && aset.lokasi.toLowerCase().includes(q)) ||
            (aset.buktiKepemilikan && aset.buktiKepemilikan.toLowerCase().includes(q)) ||
            aset.kategori.toLowerCase().includes(q)
        const matchKib = !filterKib || aset.kib === filterKib
        const matchKondisi = !filterKondisi || aset.kondisi === filterKondisi
        const matchSumberDana = !filterSumberDana || aset.sumberDana === filterSumberDana
        const normalizedStatus = aset.statusAset || "aktif"
        const matchStatus = !filterStatus || normalizedStatus === filterStatus
        return matchSearch && matchKib && matchKondisi && matchSumberDana && matchStatus
    })

    const filteredActiveAssets = filteredAset.filter((a) => (a.statusAset || "aktif") !== "dihapuskan")

    const totalPages = Math.max(1, Math.ceil(filteredAset.length / itemsPerPage))

    useEffect(() => {
        if (currentPage > totalPages) {
            setCurrentPage(totalPages)
        }
    }, [currentPage, totalPages])

    const startIndex = (currentPage - 1) * itemsPerPage
    const paginatedAset = filteredAset.slice(startIndex, startIndex + itemsPerPage)
    const hasActiveFilters = Boolean(searchQuery || filterKib || filterKondisi || filterSumberDana || filterStatus)

    // KPI Metrics (Active Assets + Depreciation)
    const activeAsetList = asetList.filter((a) => (a.statusAset || "aktif") !== "dihapuskan")
    const disposedCount = asetList.length - activeAsetList.length
    const totalUnitAktif = activeAsetList.reduce((acc, a) => acc + a.jumlah, 0)
    const totalNilaiPerolehan = activeAsetList.reduce((acc, a) => acc + getAssetDepreciation(a).nilaiPerolehanTotal, 0)
    const totalNilaiBuku = activeAsetList.reduce((acc, a) => acc + getAssetDepreciation(a).nilaiBukuTotal, 0)
    const persenBukuTersisa = totalNilaiPerolehan > 0 ? Math.round((totalNilaiBuku / totalNilaiPerolehan) * 100) : 100
    const baikCount = activeAsetList.filter((a) => a.kondisi === "Baik").length
    const rusakRinganCount = activeAsetList.filter((a) => a.kondisi === "Rusak Ringan").length
    const rusakBeratCount = activeAsetList.filter((a) => a.kondisi === "Rusak Berat").length
    const perluPerhatianCount = rusakRinganCount + rusakBeratCount

    const activeKategoriOptions = (() => {
        const base = KATEGORI_PER_KIB[formData.kib] || []
        if (formData.kategori && !base.includes(formData.kategori)) {
            return [formData.kategori, ...base]
        }
        return base
    })()

    const defaultLifeForSelectedKib = DEFAULT_UMUR_EKONOMIS_BY_KIB[formData.kib] ?? 5
    const umurEkonomisHint =
        defaultLifeForSelectedKib === null
            ? `Default KIB ${formData.kib}: Tidak Menyusut`
            : `Default KIB ${formData.kib}: ${defaultLifeForSelectedKib} tahun (kosongkan untuk otomatis)`

    const openBulkQr = () => {
        if (filteredActiveAssets.length === 0) {
            toast.error("Tidak ada aset aktif pada filter saat ini untuk dicetak stiker QR")
            return
        }
        setQrAssets(filteredActiveAssets)
        setShowQrModal(true)
    }

    const openSingleQr = (aset: Aset) => {
        setQrAssets([aset])
        setShowQrModal(true)
    }

    return (
        <div className="space-y-6">
            <PageHeader
                eyebrow="Inventaris Sarana & Prasarana"
                title="Data Aset Sekolah (KIB A–E)"
                description="Kartu Inventaris Barang sekolah meliputi tanah, peralatan, bangunan, jaringan, penyusutan nilai buku, mutasi, dan label QR."
                actions={
                    <>
                        {isAdmin && (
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
                        )}
                        <Button
                            variant="secondary"
                            size="sm"
                            onClick={openBulkQr}
                            disabled={loading || filteredActiveAssets.length === 0}
                            icon={
                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 013.75 9.375v-4.5zM3.75 14.625c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5a1.125 1.125 0 01-1.125-1.125v-4.5zM13.5 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 0113.5 9.375v-4.5z" />
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 14.625h2.25v2.25H13.5v-2.25zm4.5 0h2.25v2.25H18v-2.25zm-2.25 2.25H18v2.25h-2.25v-2.25zm2.25 2.25h2.25v1.125H18v-1.125z" />
                                </svg>
                            }
                        >
                            Cetak Stiker QR
                        </Button>
                        {isAdmin && (
                            <>
                                <Button variant="secondary" size="sm" loading={exporting} onClick={handleExport}>
                                    Export KIB A–E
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
                }
            />

            {/* Primary Summary StatCards */}
            {loading ? (
                <StatCardSkeleton count={4} />
            ) : (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                    <StatCard
                        label="Total Aset Aktif"
                        value={activeAsetList.length}
                        hint={
                            disposedCount > 0
                                ? `${totalUnitAktif.toLocaleString("id-ID")} unit aktif • ${disposedCount} dihapuskan`
                                : `${totalUnitAktif.toLocaleString("id-ID")} total unit tercatat`
                        }
                        tone="brand"
                        icon={
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M20.25 7.5l-.625 10.632a2.25 2.25 0 01-2.247 2.118H6.622a2.25 2.25 0 01-2.247-2.118L3.75 7.5M10 11.25h4M3.375 7.5h17.25c.621 0 1.125-.504 1.125-1.125v-1.5c0-.621-.504-1.125-1.125-1.125H3.375c-.621 0-1.125.504-1.125 1.125v1.5c0 .621.504 1.125 1.125 1.125z" />
                            </svg>
                        }
                    />
                    <StatCard
                        label="Total Nilai Perolehan"
                        value={formatCompactRupiah(totalNilaiPerolehan)}
                        hint={`Rp ${totalNilaiPerolehan.toLocaleString("id-ID")}`}
                        tone="purple"
                        icon={
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 18.75a60.07 60.07 0 0115.797 2.101c.727.198 1.453-.342 1.453-1.096V18.75M3.75 4.5v.75A.75.75 0 013 6h-.75m0 0v-.375c0-.621.504-1.125 1.125-1.125H20.25M2.25 6v9m18-10.5v.75c0 .414.336.75.75.75h.75m-1.5-1.5h.375c.621 0 1.125.504 1.125 1.125v9.75c0 .621-.504 1.125-1.125 1.125h-.375m1.5-1.5H21a.75.75 0 00-.75.75v.75m0 0H3.75m0 0h-.375a1.125 1.125 0 01-1.125-1.125V15m1.5 1.5v-.75A.75.75 0 003 15h-.75M15 10.5a3 3 0 11-6 0 3 3 0 016 0zm3 0h.008v.008H18V10.5zm-12 0h.008v.008H6V10.5z" />
                            </svg>
                        }
                    />
                    <StatCard
                        label="Total Nilai Buku (Setelah Penyusutan)"
                        value={formatCompactRupiah(totalNilaiBuku)}
                        hint={`${persenBukuTersisa}% tersisa • Rp ${totalNilaiBuku.toLocaleString("id-ID")}`}
                        tone="info"
                        icon={
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 013 19.875v-6.75zM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V8.625zM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V4.125z" />
                            </svg>
                        }
                    />
                    <StatCard
                        label="Kondisi Baik / Perlu Perhatian"
                        value={`${baikCount} / ${perluPerhatianCount}`}
                        hint={`${rusakRinganCount} rusak ringan • ${rusakBeratCount} rusak berat`}
                        tone={rusakBeratCount > 0 ? "danger" : rusakRinganCount > 0 ? "warning" : "success"}
                        icon={
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                            </svg>
                        }
                    />
                </div>
            )}

            {/* Interactive KIB A-E Summary Cards */}
            {!loading && (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                    {KIB_OPTIONS.map((kib) => {
                        const items = activeAsetList.filter((a) => a.kib === kib.value)
                        const active = filterKib === kib.value
                        return (
                            <button
                                key={kib.value}
                                type="button"
                                aria-pressed={active}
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
                            aria-label="Cari aset berdasarkan nama, kode barang, kategori, lokasi, atau bukti kepemilikan"
                            placeholder="Cari nama aset, kode barang, kategori, lokasi, atau bukti kepemilikan..."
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
                        <select
                            aria-label="Filter status aset"
                            value={filterStatus}
                            onChange={(e) => {
                                setFilterStatus(e.target.value)
                                setCurrentPage(1)
                            }}
                            className="input-field w-auto min-w-[135px] cursor-pointer"
                        >
                            <option value="">Semua Status</option>
                            <option value="aktif">Aktif</option>
                            <option value="dihapuskan">Dihapuskan</option>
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
                                    setFilterStatus("")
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
                <TableSkeleton rows={6} cols={9} />
            ) : filteredAset.length === 0 ? (
                <div className="surface-card">
                    <EmptyState
                        title={hasActiveFilters ? "Tidak ada aset yang cocok" : "Belum ada data aset terdaftar"}
                        description={
                            hasActiveFilters
                                ? "Coba reset filter KIB, kondisi, sumber dana, atau status untuk melihat seluruh inventaris."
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
                                        setFilterStatus("")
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
                                    <th className="text-center w-16">Jml</th>
                                    <th className="text-center w-32">Kondisi</th>
                                    <th className="text-right">Harga Perolehan</th>
                                    <th className="text-right">Nilai Buku</th>
                                    <th>Sumber Dana</th>
                                    <th className="text-right">Aksi</th>
                                </tr>
                            </thead>
                            <tbody>
                                {paginatedAset.map((aset) => {
                                    const dep = getAssetDepreciation(aset)
                                    const isDisposed = aset.statusAset === "dihapuskan"
                                    return (
                                        <tr key={aset.id} className={isDisposed ? "opacity-75 bg-rose-50/20" : undefined}>
                                            <td>
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                    <p className="font-semibold text-[var(--ink-primary)]">{aset.namaAset}</p>
                                                    {isDisposed && (
                                                        <StatusBadge tone="danger" size="xs">
                                                            Dihapuskan
                                                        </StatusBadge>
                                                    )}
                                                </div>
                                                {(aset.kodeBarang || aset.nomorRegister) && (
                                                    <p className="font-mono text-[11px] font-medium text-[var(--brand-primary)] mt-0.5 tabular-nums">
                                                        {aset.kodeBarang ? `Kode: ${aset.kodeBarang}` : ""}
                                                        {aset.kodeBarang && aset.nomorRegister ? " • " : ""}
                                                        {aset.nomorRegister ? `Reg: ${aset.nomorRegister}` : ""}
                                                    </p>
                                                )}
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
                                                {aset.jumlah > 1 && (
                                                    <p className="text-[11px] font-normal text-[var(--ink-muted)]">
                                                        Total: Rp {dep.nilaiPerolehanTotal.toLocaleString("id-ID")}
                                                    </p>
                                                )}
                                            </td>
                                            <td className="text-right font-mono tabular-nums whitespace-nowrap">
                                                <p className="text-xs font-semibold text-[var(--ink-primary)]">
                                                    Rp {dep.nilaiBukuTotal.toLocaleString("id-ID")}
                                                </p>
                                                <p
                                                    className={`text-[11px] mt-0.5 ${
                                                        isDisposed
                                                            ? "text-rose-600"
                                                            : dep.persenTersisa <= 20
                                                                ? "text-amber-700"
                                                                : "text-[var(--ink-muted)]"
                                                    }`}
                                                >
                                                    {isDisposed
                                                        ? "0% • Dihapuskan"
                                                        : !dep.isDepreciable
                                                            ? "100% • Tidak menyusut"
                                                            : `${dep.persenTersisa}% tersisa`}
                                                </p>
                                            </td>
                                            <td className="text-xs text-[var(--ink-muted)] whitespace-nowrap">{aset.sumberDana}</td>
                                            <td className="text-right">
                                                <div className="inline-flex flex-wrap items-center justify-end gap-1">
                                                    <button
                                                        type="button"
                                                        onClick={() => setMutasiAset(aset)}
                                                        className="px-2 py-1 text-[11px] font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                                                    >
                                                        Mutasi / BA
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => openSingleQr(aset)}
                                                        className="px-2 py-1 text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                                                    >
                                                        Stiker QR
                                                    </button>
                                                    {isAdmin && (
                                                        <>
                                                            <button
                                                                type="button"
                                                                onClick={() => handleEdit(aset)}
                                                                className="px-2 py-1 text-[11px] font-semibold text-[var(--brand-primary)] bg-[var(--brand-soft)] hover:bg-[#dceaf3] rounded-lg transition-colors cursor-pointer"
                                                            >
                                                                Edit
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => setPendingDelete(aset)}
                                                                className="px-2 py-1 text-[11px] font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-lg transition-colors cursor-pointer"
                                                            >
                                                                Hapus
                                                            </button>
                                                        </>
                                                    )}
                                                </div>
                                            </td>
                                        </tr>
                                    )
                                })}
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
                description="Masukkan klasifikasi KIB, kode barang BMD, umur ekonomis, kondisi, sumber dana, dan nilai perolehan aset."
                maxWidth="2xl"
            >
                <form onSubmit={handleSubmit} className="space-y-4">
                    <div>
                        <label htmlFor="aset-nama" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                            Nama Aset *
                        </label>
                        <input
                            id="aset-nama"
                            type="text"
                            required
                            value={formData.namaAset}
                            onChange={(e) => setFormData({ ...formData, namaAset: e.target.value })}
                            className="input-field"
                            placeholder="Contoh: Meja Siswa Kayu Jati"
                        />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                        <div>
                            <label htmlFor="aset-kode-barang" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                Kode Barang
                            </label>
                            <input
                                id="aset-kode-barang"
                                type="text"
                                value={formData.kodeBarang}
                                onChange={(e) => setFormData({ ...formData, kodeBarang: e.target.value })}
                                className="input-field font-mono"
                                placeholder="Contoh: 1.3.2.05.01"
                            />
                        </div>
                        <div>
                            <label htmlFor="aset-nomor-register" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                No. Register
                            </label>
                            <input
                                id="aset-nomor-register"
                                type="text"
                                value={formData.nomorRegister}
                                onChange={(e) => setFormData({ ...formData, nomorRegister: e.target.value })}
                                className="input-field font-mono"
                                placeholder="Contoh: 0001"
                            />
                        </div>
                        <div>
                            <label htmlFor="aset-umur-ekonomis" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                Umur Ekonomis (tahun)
                            </label>
                            <input
                                id="aset-umur-ekonomis"
                                type="number"
                                min="1"
                                max="100"
                                value={formData.umurEkonomis}
                                onChange={(e) => setFormData({ ...formData, umurEkonomis: e.target.value })}
                                className="input-field font-mono tabular-nums"
                                placeholder={
                                    defaultLifeForSelectedKib === null
                                        ? "Tidak Menyusut"
                                        : `Default ${defaultLifeForSelectedKib} thn`
                                }
                            />
                            <p className="text-[11px] text-[var(--ink-muted)] mt-1">{umurEkonomisHint}</p>
                        </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        <div>
                            <label htmlFor="aset-kib" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                Jenis KIB *
                            </label>
                            <select
                                id="aset-kib"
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
                            <label htmlFor="aset-kategori" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                Kategori *
                            </label>
                            <select
                                id="aset-kategori"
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
                            <label htmlFor="aset-jumlah" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                Jumlah
                            </label>
                            <input
                                id="aset-jumlah"
                                type="number"
                                min="1"
                                value={formData.jumlah}
                                onChange={(e) => setFormData({ ...formData, jumlah: e.target.value })}
                                className="input-field font-mono tabular-nums"
                            />
                        </div>
                        <div>
                            <label htmlFor="aset-kondisi" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                Kondisi *
                            </label>
                            <select
                                id="aset-kondisi"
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
                            <label htmlFor="aset-lokasi" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                Lokasi
                            </label>
                            <input
                                id="aset-lokasi"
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
                            <label htmlFor="aset-tahun" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                Tahun Perolehan *
                            </label>
                            <input
                                id="aset-tahun"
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
                            <label htmlFor="aset-sumber-dana" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                Sumber Dana *
                            </label>
                            <select
                                id="aset-sumber-dana"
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
                            <label htmlFor="aset-harga" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                Harga Perolehan (Rp) *
                            </label>
                            <input
                                id="aset-harga"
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
                            <label htmlFor="aset-bukti" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                Bukti Kepemilikan
                            </label>
                            <input
                                id="aset-bukti"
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
                            <label htmlFor="aset-nilai-unit" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                Nilai Saat Ini / Unit (Rp)
                            </label>
                            <input
                                id="aset-nilai-unit"
                                type="number"
                                min="0"
                                value={formData.nilaiPerUnit}
                                onChange={(e) => setFormData({ ...formData, nilaiPerUnit: e.target.value })}
                                className="input-field font-mono tabular-nums"
                                placeholder="Opsional"
                            />
                        </div>
                        <div>
                            <label htmlFor="aset-tgl-beli" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                Tanggal Beli
                            </label>
                            <input
                                id="aset-tgl-beli"
                                type="date"
                                value={formData.tanggalBeli}
                                onChange={(e) => setFormData({ ...formData, tanggalBeli: e.target.value })}
                                className="input-field font-mono tabular-nums"
                            />
                        </div>
                    </div>
                    <div>
                        <label htmlFor="aset-keterangan" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                            Keterangan
                        </label>
                        <textarea
                            id="aset-keterangan"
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

            {/* Mutasi / BA Modal */}
            <MutasiModal
                aset={mutasiAset}
                isOpen={mutasiAset !== null}
                onClose={() => setMutasiAset(null)}
                isAdmin={isAdmin}
                canMutate={canMutate}
                onMutated={(updated) => {
                    setMutasiAset(updated)
                    setAsetList((prev) => prev.map((item) => (item.id === updated.id ? updated : item)))
                }}
            />

            {/* QR Sticker Modal */}
            <QrLabelModal
                isOpen={showQrModal}
                onClose={() => setShowQrModal(false)}
                assets={qrAssets}
                schoolName={schoolName}
                onPrint={handlePrintQr}
            />

            {/* Dedicated Print Sheet for QR Stickers (isolated cleanly via body.printing-jurnal) */}
            {showQrModal && qrAssets.length > 0 && (
                <div id="print-section" className="hidden print:block">
                    <div className="mb-3 pb-2 border-b border-slate-300 flex items-center justify-between">
                        <div>
                            <h2 className="text-sm font-bold uppercase text-slate-900">
                                Stiker QR Inventaris Barang (KIB A–E) — {schoolName}
                            </h2>
                            <p className="text-[10px] text-slate-600">
                                Total {qrAssets.length} label inventaris aktif
                            </p>
                        </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        {qrAssets.map((aset) => (
                            <QrStickerCard key={`print-${aset.id}`} aset={aset} schoolName={schoolName} />
                        ))}
                    </div>
                </div>
            )}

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
