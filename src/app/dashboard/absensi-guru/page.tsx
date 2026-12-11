"use client"

import { useState, useEffect, useRef, useCallback } from "react"
import { useSession } from "next-auth/react"
import { useRouter } from "next/navigation"
import toast from "react-hot-toast"
import { getWIBDateString, getWIBMonthString } from "@/lib/dateUtils"

interface TeacherAttendance {
    userId: string
    userName: string
    status?: string
    keterangan?: string
    waktuDatang: string
    ttdDatang: string
    waktuPulang: string
    ttdPulang: string
}

const TEACHER_STATUS_OPTIONS = [
    { value: "H", label: "Hadir" },
    { value: "S", label: "Sakit" },
    { value: "I", label: "Izin" },
    { value: "DL", label: "Dinas Luar" },
    { value: "C", label: "Cuti" },
    { value: "A", label: "Alpha" },
]

interface Teacher {
    id: string
    name: string
    role: string
    kelas: number | null
}

function getRoleLabel(teacher: Teacher) {
    if (teacher.role === "admin") return "Operator"
    if (teacher.role === "kepsek") return "Kepala Sekolah"
    if (teacher.role === "pengawas") return "Pengawas"
    if (teacher.role === "guru_mapel") return "Guru Mapel"
    if (teacher.role === "guru" && !teacher.kelas) return "Staf Sekolah"
    return `Wali Kelas ${teacher.kelas}`
}

export default function AbsensiGuruPage() {
    const { data: session, status: sessionStatus } = useSession()
    const router = useRouter()
    const isAdmin = session?.user?.role === "admin"
    const isSupervisor = session?.user?.role === "kepsek" || session?.user?.role === "pengawas"
    const canView = isAdmin || isSupervisor
    const isReadOnly = !isAdmin

    const [tanggal, setTanggal] = useState(getWIBDateString())
    const [bulan, setBulan] = useState(getWIBMonthString())
    const [teachers, setTeachers] = useState<Teacher[]>([])
    const [attendance, setAttendance] = useState<TeacherAttendance[]>([])
    const [loading, setLoading] = useState(true)
    const [saving, setSaving] = useState(false)
    const [activeSignature, setActiveSignature] = useState<{ userId: string; type: "datang" | "pulang" } | null>(null)

    // Redirect unauthorized roles
    useEffect(() => {
        if (sessionStatus === "loading") return
        if (session && !canView) {
            toast.error("Akses ditolak. Hanya admin, kepala sekolah, atau pengawas yang dapat mengakses halaman ini.")
            router.push("/dashboard")
        }
    }, [session, sessionStatus, canView, router])

    // Fetch teachers and attendance
    const fetchData = useCallback(async () => {
        try {
            setLoading(true)
            const [teachersRes, attendanceRes] = await Promise.all([
                fetch("/api/users?role=guru,guru_mapel,kepsek,admin"),
                fetch(`/api/absensi-guru?tanggal=${tanggal}`)
            ])

            if (teachersRes.ok) {
                const data = await teachersRes.json()

                // Dynamic sort aligned with Excel export: Kepsek -> Wali Kelas (1..6) -> Guru Mapel -> Staff -> Alfabetis
                const roleRank = (t: Teacher) => {
                    if (t.role === "kepsek") return 0
                    if (t.role === "guru" && t.kelas) return 1
                    if (t.role === "guru_mapel") return 2
                    return 3
                }

                const sortedData = [...data].sort((a: Teacher, b: Teacher) => {
                    const rDiff = roleRank(a) - roleRank(b)
                    if (rDiff !== 0) return rDiff
                    if (a.role === "guru" && b.role === "guru") {
                        const kDiff = (a.kelas ?? 99) - (b.kelas ?? 99)
                        if (kDiff !== 0) return kDiff
                    }
                    return a.name.localeCompare(b.name, "id")
                })

                setTeachers(sortedData)
            }

            if (attendanceRes.ok) {
                const data = await attendanceRes.json()
                // Merge with teachers
                setAttendance(data)
            }
        } catch {
            console.error("Failed to fetch data")
        } finally {
            setLoading(false)
        }
    }, [tanggal])

    useEffect(() => {
        if (isAdmin) fetchData()
    }, [isAdmin, fetchData])

    const updateAttendance = (userId: string, field: keyof TeacherAttendance, value: string) => {
        if (isReadOnly) return
        setAttendance(prev => {
            const existing = prev.find(a => a.userId === userId)
            if (existing) {
                return prev.map(a => a.userId === userId ? { ...a, [field]: value } : a)
            }
            const teacher = teachers.find(t => t.id === userId)
            return [...prev, {
                userId,
                userName: teacher?.name || "",
                status: field === "status" ? value : "H",
                keterangan: field === "keterangan" ? value : "",
                waktuDatang: field === "waktuDatang" ? value : "",
                ttdDatang: field === "ttdDatang" ? value : "",
                waktuPulang: field === "waktuPulang" ? value : "",
                ttdPulang: field === "ttdPulang" ? value : "",
            }]
        })
    }

    const handleSave = async () => {
        if (isReadOnly) return
        if (attendance.length === 0) {
            toast.error("Belum ada data kehadiran guru yang diisi")
            return
        }
        setSaving(true)
        try {
            const res = await fetch("/api/absensi-guru", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ tanggal, attendance }),
            })
            if (res.ok) toast.success("Absensi guru berhasil disimpan!")
            else {
                const err = await res.json().catch(() => null)
                toast.error(err?.error || "Gagal menyimpan")
            }
        } catch {
            toast.error("Terjadi kesalahan")
        } finally {
            setSaving(false)
        }
    }

    const handleExportDaily = async () => {
        try {
            const res = await fetch("/api/absensi-guru/export", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ tanggal, type: "daily" }),
            })
            if (res.ok) {
                const blob = await res.blob()
                const url = window.URL.createObjectURL(blob)
                const a = document.createElement("a")
                a.href = url
                a.download = `absensi-guru-${tanggal}.xlsx`
                a.click()
                window.URL.revokeObjectURL(url)
                toast.success("Excel Harian berhasil diunduh!")
            } else {
                toast.error("Gagal export Excel")
            }
        } catch {
            toast.error("Terjadi kesalahan")
        }
    }

    const handleExportMonthly = async () => {
        try {
            const res = await fetch("/api/absensi-guru/export", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ bulan, type: "monthly" }),
            })
            if (res.ok) {
                const blob = await res.blob()
                const url = window.URL.createObjectURL(blob)
                const a = document.createElement("a")
                a.href = url
                a.download = `rekap-absensi-${bulan}.xlsx`
                a.click()
                window.URL.revokeObjectURL(url)
                toast.success("Excel Bulanan berhasil diunduh!")
            } else {
                toast.error("Gagal export Excel")
            }
        } catch {
            toast.error("Terjadi kesalahan")
        }
    }

    const getAttendanceForTeacher = (userId: string): TeacherAttendance | undefined => {
        return attendance.find(a => a.userId === userId)
    }

    if (sessionStatus === "loading") {
        return <div className="text-center text-[var(--accents-5)] py-12">Memuat data...</div>
    }

    if (!canView) {
        return (
            <div className="flex items-center justify-center min-h-[50vh]">
                <div className="text-center">
                    <span className="text-6xl">🔒</span>
                    <p className="text-lg text-[var(--accents-5)] mt-4">Akses ditolak</p>
                </div>
            </div>
        )
    }

    if (loading) {
        return <div className="text-center text-[var(--accents-5)] py-12">Memuat data...</div>
    }

    return (
        <div className="space-y-6">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                    <div className="flex items-center gap-2">
                        <h1 className="text-2xl font-bold tracking-tight text-[var(--foreground)]">Daftar Hadir Guru</h1>
                        {isReadOnly && (
                            <span className="px-2 py-0.5 rounded text-xs bg-purple-100 text-purple-700 font-semibold border border-purple-200">
                                Mode Supervisi
                            </span>
                        )}
                    </div>
                    <p className="text-sm text-[var(--accents-5)] mt-1">Absensi harian guru dan staf pengajar (Hadir, Sakit, Izin, Dinas Luar, Cuti, Alpha)</p>
                </div>
                <div className="flex flex-col sm:flex-row items-end sm:items-center gap-4">
                    {/* Harian */}
                    <div className="flex items-center gap-2 p-1 border border-[var(--border)] rounded-md bg-[var(--accents-1)]/30">
                        <input
                            type="date"
                            value={tanggal}
                            onChange={(e) => setTanggal(e.target.value)}
                            className="h-8 px-2 bg-transparent text-sm text-[var(--foreground)] outline-none w-32 cursor-pointer"
                        />
                        <button
                            onClick={handleExportDaily}
                            className="h-8 px-3 bg-black text-white rounded text-xs font-medium hover:bg-gray-800 transition-colors"
                            title="Download Laporan Harian"
                        >
                            Harian
                        </button>
                    </div>

                    {/* Bulanan */}
                    <div className="flex items-center gap-2 p-1 border border-[var(--border)] rounded-md bg-[var(--accents-1)]/30">
                        <input
                            type="month"
                            value={bulan}
                            onChange={(e) => setBulan(e.target.value)}
                            className="h-8 px-2 bg-transparent text-sm text-[var(--foreground)] outline-none w-32 cursor-pointer"
                        />
                        <button
                            onClick={handleExportMonthly}
                            className="h-8 px-3 bg-emerald-600 text-white rounded text-xs font-medium hover:bg-emerald-700 transition-colors"
                            title="Download Rekap Bulanan"
                        >
                            Bulanan
                        </button>
                    </div>
                </div>
            </div>

            {/* Attendance Table */}
            <div className="turbo-card overflow-hidden">
                <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                        <thead className="bg-[var(--accents-1)] border-b border-[var(--border)]">
                            <tr>
                                <th className="text-left px-4 py-3 font-semibold text-[var(--accents-6)]">No</th>
                                <th className="text-left px-4 py-3 font-semibold text-[var(--accents-6)]">Nama Guru</th>
                                <th className="text-center px-3 py-3 font-semibold text-[var(--accents-6)]">Status</th>
                                <th className="text-center px-3 py-3 font-semibold text-[var(--accents-6)]">Waktu Datang</th>
                                <th className="text-center px-3 py-3 font-semibold text-[var(--accents-6)]">TTD Datang</th>
                                <th className="text-center px-3 py-3 font-semibold text-[var(--accents-6)]">Waktu Pulang</th>
                                <th className="text-center px-3 py-3 font-semibold text-[var(--accents-6)]">TTD Pulang</th>
                                <th className="text-left px-3 py-3 font-semibold text-[var(--accents-6)]">Keterangan</th>
                            </tr>
                        </thead>
                        <tbody>
                            {teachers.map((teacher, idx) => {
                                const att = getAttendanceForTeacher(teacher.id)
                                const curStatus = att?.status || "H"
                                return (
                                    <tr key={teacher.id} className="border-b border-[var(--border)] hover:bg-[var(--accents-1)]/50">
                                        <td className="px-4 py-3 text-[var(--foreground)]">{idx + 1}</td>
                                        <td className="px-4 py-3">
                                            <div className="font-medium text-[var(--foreground)]">{teacher.name}</div>
                                            <div className="text-xs text-[var(--accents-5)]">
                                                {getRoleLabel(teacher)}
                                            </div>
                                        </td>
                                        <td className="px-3 py-3 text-center">
                                            <select
                                                aria-label={`Status kehadiran ${teacher.name}`}
                                                disabled={isReadOnly}
                                                value={curStatus}
                                                onChange={(e) => updateAttendance(teacher.id, "status", e.target.value)}
                                                className={`h-8 px-2 rounded text-xs font-semibold border outline-none ${
                                                    curStatus === "H"
                                                        ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                                                        : curStatus === "DL"
                                                            ? "bg-blue-50 border-blue-200 text-blue-700"
                                                            : curStatus === "A"
                                                                ? "bg-red-50 border-red-200 text-red-700"
                                                                : "bg-amber-50 border-amber-200 text-amber-700"
                                                }`}
                                            >
                                                {TEACHER_STATUS_OPTIONS.map((opt) => (
                                                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                                                ))}
                                            </select>
                                        </td>
                                        <td className="px-3 py-3 text-center">
                                            <input
                                                type="time"
                                                disabled={isReadOnly}
                                                value={att?.waktuDatang || ""}
                                                onChange={(e) => updateAttendance(teacher.id, "waktuDatang", e.target.value)}
                                                className="h-8 px-2 bg-white border border-[var(--border)] rounded text-sm text-center disabled:bg-gray-50"
                                            />
                                        </td>
                                        <td className="px-3 py-3 text-center">
                                            <button
                                                disabled={isReadOnly}
                                                onClick={() => setActiveSignature({ userId: teacher.id, type: "datang" })}
                                                className={`h-8 px-3 rounded text-sm font-medium transition-colors disabled:opacity-70 ${att?.ttdDatang
                                                    ? "bg-emerald-100 text-emerald-700 border border-emerald-200"
                                                    : "bg-gray-100 text-gray-500 border border-gray-200 hover:bg-gray-200"
                                                    }`}
                                            >
                                                {att?.ttdDatang ? "✓ Sudah" : isReadOnly ? "-" : "Tanda Tangan"}
                                            </button>
                                        </td>
                                        <td className="px-3 py-3 text-center">
                                            <input
                                                type="time"
                                                disabled={isReadOnly}
                                                value={att?.waktuPulang || ""}
                                                onChange={(e) => updateAttendance(teacher.id, "waktuPulang", e.target.value)}
                                                className="h-8 px-2 bg-white border border-[var(--border)] rounded text-sm text-center disabled:bg-gray-50"
                                            />
                                        </td>
                                        <td className="px-3 py-3 text-center">
                                            <button
                                                disabled={isReadOnly}
                                                onClick={() => setActiveSignature({ userId: teacher.id, type: "pulang" })}
                                                className={`h-8 px-3 rounded text-sm font-medium transition-colors disabled:opacity-70 ${att?.ttdPulang
                                                    ? "bg-emerald-100 text-emerald-700 border border-emerald-200"
                                                    : "bg-gray-100 text-gray-500 border border-gray-200 hover:bg-gray-200"
                                                    }`}
                                            >
                                                {att?.ttdPulang ? "✓ Sudah" : isReadOnly ? "-" : "Tanda Tangan"}
                                            </button>
                                        </td>
                                        <td className="px-3 py-3">
                                            <input
                                                type="text"
                                                disabled={isReadOnly}
                                                value={att?.keterangan || ""}
                                                onChange={(e) => updateAttendance(teacher.id, "keterangan", e.target.value)}
                                                placeholder={isReadOnly ? "-" : "Catatan..."}
                                                className="h-8 px-2 bg-white border border-[var(--border)] rounded text-xs w-36 disabled:bg-gray-50"
                                            />
                                        </td>
                                    </tr>
                                )
                            })}
                            {teachers.length === 0 && (
                                <tr>
                                    <td colSpan={8} className="px-4 py-8 text-center text-[var(--accents-5)]">
                                        Tidak ada data guru
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </div>

            {/* Save Button */}
            {!isReadOnly && (
                <div className="flex justify-end">
                    <button
                        onClick={handleSave}
                        disabled={saving}
                        className="h-10 px-6 bg-black text-white rounded-md text-sm font-medium hover:bg-gray-800 transition-colors disabled:opacity-50"
                    >
                        {saving ? "Menyimpan..." : "Simpan Absensi"}
                    </button>
                </div>
            )}

            {/* Signature Modal */}
            {activeSignature && (
                <SignatureModal
                    onClose={() => setActiveSignature(null)}
                    onSave={(signature) => {
                        const field = activeSignature.type === "datang" ? "ttdDatang" : "ttdPulang"
                        updateAttendance(activeSignature.userId, field, signature)
                        setActiveSignature(null)
                    }}
                    title={`Tanda Tangan ${activeSignature.type === "datang" ? "Datang" : "Pulang"}`}
                />
            )}
        </div>
    )
}

function SignatureModal({ onClose, onSave, title }: { onClose: () => void; onSave: (signature: string) => void; title: string }) {
    const canvasRef = useRef<HTMLCanvasElement>(null)
    const [isDrawing, setIsDrawing] = useState(false)
    const [hasDrawn, setHasDrawn] = useState(false)

    useEffect(() => {
        const canvas = canvasRef.current
        if (!canvas) return
        const ctx = canvas.getContext("2d")
        if (!ctx) return
        ctx.fillStyle = "white"
        ctx.fillRect(0, 0, canvas.width, canvas.height)
        ctx.strokeStyle = "black"
        ctx.lineWidth = 2
        ctx.lineCap = "round"
        ctx.lineJoin = "round"
    }, [])

    const getCanvasCoords = (e: React.MouseEvent | React.TouchEvent, canvas: HTMLCanvasElement) => {
        const rect = canvas.getBoundingClientRect()
        const scaleX = rect.width > 0 ? canvas.width / rect.width : 1
        const scaleY = rect.height > 0 ? canvas.height / rect.height : 1
        const clientX = "touches" in e ? e.touches[0].clientX : e.clientX
        const clientY = "touches" in e ? e.touches[0].clientY : e.clientY
        return {
            x: (clientX - rect.left) * scaleX,
            y: (clientY - rect.top) * scaleY,
        }
    }

    const startDrawing = (e: React.MouseEvent | React.TouchEvent) => {
        setIsDrawing(true)
        setHasDrawn(true)
        const canvas = canvasRef.current
        if (!canvas) return
        const ctx = canvas.getContext("2d")
        if (!ctx) return
        const { x, y } = getCanvasCoords(e, canvas)
        ctx.beginPath()
        ctx.moveTo(x, y)
    }

    const draw = (e: React.MouseEvent | React.TouchEvent) => {
        if (!isDrawing) return
        const canvas = canvasRef.current
        if (!canvas) return
        const ctx = canvas.getContext("2d")
        if (!ctx) return
        const { x, y } = getCanvasCoords(e, canvas)
        ctx.lineTo(x, y)
        ctx.stroke()
    }

    const stopDrawing = () => {
        setIsDrawing(false)
    }

    const clearCanvas = () => {
        const canvas = canvasRef.current
        if (!canvas) return
        const ctx = canvas.getContext("2d")
        if (!ctx) return
        ctx.fillStyle = "white"
        ctx.fillRect(0, 0, canvas.width, canvas.height)
        setHasDrawn(false)
    }

    const saveSignature = () => {
        if (!hasDrawn) {
            toast.error("Silakan gambar tanda tangan terlebih dahulu")
            return
        }
        const canvas = canvasRef.current
        if (!canvas) return
        const dataUrl = canvas.toDataURL("image/png")
        onSave(dataUrl)
    }

    return (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4 z-50">
            <div className="bg-white border border-[var(--border)] rounded-lg shadow-2xl w-full max-w-md">
                <div className="p-4 border-b border-[var(--border)] flex justify-between items-center bg-[var(--accents-1)]">
                    <h2 className="text-lg font-semibold">{title}</h2>
                    <button onClick={onClose} className="text-[var(--accents-5)] hover:text-black">✕</button>
                </div>
                <div className="p-4">
                    <div className="border border-[var(--border)] rounded-lg overflow-hidden">
                        <canvas
                            ref={canvasRef}
                            width={350}
                            height={150}
                            className="w-full cursor-crosshair touch-none"
                            onMouseDown={startDrawing}
                            onMouseMove={draw}
                            onMouseUp={stopDrawing}
                            onMouseLeave={stopDrawing}
                            onTouchStart={startDrawing}
                            onTouchMove={draw}
                            onTouchEnd={stopDrawing}
                        />
                    </div>
                    <p className="text-xs text-[var(--accents-5)] mt-2 text-center">
                        Gambar tanda tangan di atas
                    </p>
                </div>
                <div className="p-4 border-t border-[var(--border)] flex gap-3">
                    <button onClick={clearCanvas} className="flex-1 h-10 border border-[var(--border)] rounded-md text-sm font-medium hover:bg-[var(--accents-1)]">
                        Hapus
                    </button>
                    <button onClick={saveSignature} className="flex-1 h-10 bg-black text-white rounded-md text-sm font-medium hover:bg-gray-800">
                        Simpan
                    </button>
                </div>
            </div>
        </div>
    )
}
