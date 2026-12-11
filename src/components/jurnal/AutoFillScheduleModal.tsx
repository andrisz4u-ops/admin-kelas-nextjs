"use client"

import { useState, useEffect, useMemo } from "react"
import toast from "react-hot-toast"
import {
    Jurnal,
    JadwalPelajaranItem,
    DAY_NAMES_ID,
    toRoman,
    getItemYMD,
    getTodayYMD,
    groupScheduleForDay,
} from "./types"

interface AbsensiRow {
    status: string
    siswa?: { nama?: string }
}

export function AutoFillScheduleModal({
    kelas,
    isModePAI,
    schedule,
    existingJurnal,
    totalSiswa,
    initialDate,
    onClose,
    onSuccess,
}: {
    kelas: number
    isModePAI?: boolean
    schedule: JadwalPelajaranItem[]
    existingJurnal: Jurnal[]
    totalSiswa: number
    initialDate?: string
    onClose: () => void
    onSuccess: () => void
}) {
    const [selectedDate, setSelectedDate] = useState(() => initialDate || getTodayYMD())
    const [selectedSlots, setSelectedSlots] = useState<Record<number, boolean>>({})
    const [loading, setLoading] = useState(false)
    const [attendanceCount, setAttendanceCount] = useState({
        s: 0,
        i: 0,
        a: 0,
        h: totalSiswa,
        siswaAbsenText: null as string | null,
    })

    const [attendanceByClass, setAttendanceByClass] = useState<
        Record<number, { s: number; i: number; a: number; h: number; siswaAbsenText: string | null }>
    >({})

    const dayName = useMemo(() => {
        const [y, m, d] = selectedDate.split("-").map(Number)
        const dt = new Date(Date.UTC(y, m - 1, d))
        return DAY_NAMES_ID[dt.getUTCDay()] || "Senin"
    }, [selectedDate])

    const daySlots = useMemo(() => {
        return groupScheduleForDay(schedule, dayName, isModePAI ? undefined : kelas)
    }, [schedule, dayName, isModePAI, kelas])

    const targetClasses = useMemo(() => {
        if (!isModePAI) return [kelas]
        const uniq = new Set<number>()
        daySlots.forEach((s) => uniq.add(s.kelas || kelas))
        return Array.from(uniq)
    }, [isModePAI, daySlots, kelas])

    useEffect(() => {
        let cancelled = false

        const loadForClass = async (k: number) => {
            try {
                const [absRes, siswaRes] = await Promise.all([
                    fetch(`/api/absensi?kelas=${k}&tanggal=${selectedDate}`),
                    isModePAI ? fetch(`/api/siswa?kelas=${k}`) : Promise.resolve(null),
                ])
                const data: AbsensiRow[] = absRes.ok ? await absRes.json() : []
                let classTotal = totalSiswa
                if (isModePAI && siswaRes && siswaRes.ok) {
                    const sData = await siswaRes.json()
                    if (Array.isArray(sData)) classTotal = sData.length
                }

                if (Array.isArray(data) && data.length > 0) {
                    const sList = data.filter((x) => x.status === "S").map((x) => x.siswa?.nama || "Siswa")
                    const iList = data.filter((x) => x.status === "I").map((x) => x.siswa?.nama || "Siswa")
                    const aList = data.filter((x) => x.status === "A").map((x) => x.siswa?.nama || "Siswa")

                    const s = sList.length
                    const i = iList.length
                    const a = aList.length
                    const tdkHadir = s + i + a
                    const h = Math.max(0, classTotal - tdkHadir)

                    const parts: string[] = []
                    if (sList.length > 0) parts.push(`Sakit: ${sList.join(", ")}`)
                    if (iList.length > 0) parts.push(`Izin: ${iList.join(", ")}`)
                    if (aList.length > 0) parts.push(`Alpa: ${aList.join(", ")}`)
                    const siswaAbsenText = parts.length > 0 ? parts.join(" | ") : null
                    return [k, { s, i, a, h, siswaAbsenText }] as const
                }
                return [k, { s: 0, i: 0, a: 0, h: classTotal, siswaAbsenText: null }] as const
            } catch {
                return [k, { s: 0, i: 0, a: 0, h: isModePAI ? 0 : totalSiswa, siswaAbsenText: null }] as const
            }
        }

        Promise.all(targetClasses.map(loadForClass)).then((entries) => {
            if (cancelled) return
            const nextMap: Record<number, { s: number; i: number; a: number; h: number; siswaAbsenText: string | null }> = {}
            for (const [k, val] of entries) {
                nextMap[k] = val
            }
            setAttendanceByClass(nextMap)
            const primary = nextMap[kelas] || entries[0]?.[1] || { s: 0, i: 0, a: 0, h: totalSiswa, siswaAbsenText: null }
            setAttendanceCount(primary)
        })

        return () => {
            cancelled = true
        }
    }, [kelas, selectedDate, totalSiswa, isModePAI, targetClasses])

    const existingMap = useMemo(() => {
        const map: Record<string, boolean> = {}
        existingJurnal.forEach((j) => {
            if (getItemYMD(j.tanggal) === selectedDate) {
                const key = `${j.kelas || kelas}-${j.mapel.toLowerCase().trim()}`
                map[key] = true
            }
        })
        return map
    }, [existingJurnal, selectedDate, kelas])

    useEffect(() => {
        const initial: Record<number, boolean> = {}
        daySlots.forEach((slot, idx) => {
            const key = `${slot.kelas || kelas}-${slot.mapel.toLowerCase().trim()}`
            const alreadyExists = !!existingMap[key]
            initial[idx] = !alreadyExists
        })
        setSelectedSlots(initial)
    }, [daySlots, existingMap, kelas])

    const isWeekend = dayName === "Sabtu" || dayName === "Minggu"
    const selectedCount = Object.values(selectedSlots).filter(Boolean).length

    const handleToggleAll = (val: boolean) => {
        const updated: Record<number, boolean> = {}
        daySlots.forEach((slot, idx) => {
            const key = `${slot.kelas || kelas}-${slot.mapel.toLowerCase().trim()}`
            const alreadyExists = !!existingMap[key]
            updated[idx] = alreadyExists ? false : val
        })
        setSelectedSlots(updated)
    }

    const handleSubmit = async () => {
        const slotsToCreate = daySlots.filter((_, idx) => selectedSlots[idx])
        if (slotsToCreate.length === 0) {
            toast.error("Pilih setidaknya satu jadwal untuk dimasukkan")
            return
        }

        setLoading(true)
        try {
            const payload = slotsToCreate.map((slot) => {
                const slotKelas = slot.kelas || kelas
                const att = attendanceByClass[slotKelas] || attendanceCount
                const tdkHadir = att.s + att.i + att.a
                return {
                    tanggal: selectedDate,
                    jamKe: slot.jamKeStart === 0 ? "06.25 - 07.00" : slot.jamKeDisplay,
                    mapel: slot.mapel,
                    materi:
                        slot.kategori === "AGENDA"
                            ? `Pelaksanaan kegiatan ${slot.mapel}`
                            : `Pembelajaran ${slot.mapel} sesuai tujuan pembelajaran modul ajar`,
                    metode: "-",
                    catatan: null,
                    siswaAbsen: att.siswaAbsenText,
                    kategori: slot.kategori,
                    jmlSakit: att.s,
                    jmlIzin: att.i,
                    jmlAlpha: att.a,
                    jmlHadir: att.h,
                    jmlTdkHadir: tdkHadir,
                    paraf: "✓",
                    kelas: slotKelas,
                }
            })

            const res = await fetch("/api/jurnal", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload),
            })

            if (res.ok) {
                toast.success(`✨ Berhasil memasukkan ${payload.length} mata pelajaran ke agenda harian!`)
                onSuccess()
            } else {
                const err = await res.json().catch(() => null)
                toast.error(err?.error || "Gagal memasukkan jadwal otomatis")
            }
        } catch {
            toast.error("Terjadi kesalahan sistem")
        } finally {
            setLoading(false)
        }
    }

    return (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-50 overflow-y-auto" role="dialog" aria-modal="true">
            <div className="bg-white border border-[var(--border)] rounded-xl shadow-2xl w-full max-w-xl max-h-[92vh] flex flex-col my-auto">
                <div className="p-4 sm:p-5 border-b border-[var(--border)] flex justify-between items-center bg-purple-50 rounded-t-xl">
                    <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-lg bg-purple-600 text-white flex items-center justify-center font-bold">
                            ⚡
                        </div>
                        <div>
                            <h2 className="text-base sm:text-lg font-bold text-purple-950">
                                Isi Agenda Otomatis dari Jadwal Pelajaran
                            </h2>
                            <p className="text-xs text-purple-700 mt-0.5">
                                Terintegrasi dengan jadwal kelas dan nama-nama siswa yang tidak hadir
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        aria-label="Tutup modal"
                        onClick={onClose}
                        className="w-8 h-8 flex items-center justify-center rounded-md text-[var(--accents-5)] hover:text-black hover:bg-gray-100 transition-colors"
                    >
                        ✕
                    </button>
                </div>

                <div className="p-5 space-y-4 overflow-y-auto flex-1">
                    <div className="bg-gray-50 p-3.5 rounded-lg border border-[var(--border)] space-y-2.5">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div>
                                <label className="block text-xs font-semibold text-gray-700 mb-1">
                                    Pilih Tanggal Mengajar:
                                </label>
                                <input
                                    type="date"
                                    value={selectedDate}
                                    onChange={(e) => setSelectedDate(e.target.value)}
                                    className="px-3 py-1.5 bg-white border border-gray-300 rounded-md text-sm font-semibold outline-none focus:ring-1 focus:ring-purple-600"
                                />
                            </div>
                            <div className="text-left sm:text-right">
                                <span className="text-xs text-gray-500 block">Jadwal Untuk:</span>
                                <span className="text-sm font-bold text-purple-900">
                                    Hari {dayName}, {isModePAI ? "Semua Kelas (Lintas Kelas)" : `Kelas ${toRoman(kelas)}`}
                                </span>
                            </div>
                        </div>

                        <div className="pt-2 border-t border-gray-200 space-y-1.5 text-xs">
                            <div className="flex flex-wrap items-center gap-2">
                                <span className="text-gray-500 font-medium">Data Presensi Siswa:</span>
                                <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-900 font-bold">
                                    Hadir: {attendanceCount.h}
                                </span>
                                <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-bold">
                                    Sakit (S): {attendanceCount.s}
                                </span>
                                <span className="px-2 py-0.5 rounded bg-blue-100 text-blue-900 font-bold">
                                    Izin (I): {attendanceCount.i}
                                </span>
                                <span className="px-2 py-0.5 rounded bg-red-100 text-red-900 font-bold">
                                    Alpha (A): {attendanceCount.a}
                                </span>
                            </div>

                            {attendanceCount.siswaAbsenText ? (
                                <div className="p-2 bg-red-50 text-red-800 rounded border border-red-200 text-[11px] font-medium">
                                    <span className="font-bold">🔴 Rincian Tidak Hadir: </span>
                                    <span>{attendanceCount.siswaAbsenText}</span>
                                </div>
                            ) : (
                                <div className="text-[11px] text-emerald-700 font-medium">
                                    ✓ Seluruh siswa hadir lengkap (Nihil Absen).
                                </div>
                            )}
                        </div>
                    </div>

                    {isWeekend ? (
                        <div className="p-8 text-center bg-amber-50 rounded-lg border border-amber-200 text-amber-800">
                            <p className="font-semibold text-base mb-1">Hari Libur Akhir Pekan ({dayName})</p>
                            <p className="text-xs text-amber-700">
                                Tidak ada KBM terjadwal pada hari Sabtu &amp; Minggu. Silakan pilih hari Senin s.d. Jumat.
                            </p>
                        </div>
                    ) : daySlots.length === 0 ? (
                        <div className="p-8 text-center text-gray-500 bg-gray-50 rounded-lg border border-dashed border-gray-300">
                            <p className="text-sm font-medium">Belum ada jadwal untuk hari {dayName}</p>
                        </div>
                    ) : (
                        <div>
                            <div className="flex items-center justify-between mb-2">
                                <span className="text-xs font-semibold text-gray-700 uppercase tracking-wider">
                                    Mata Pelajaran Terjadwal ({daySlots.length} Sesi):
                                </span>
                                <div className="flex gap-2 text-xs">
                                    <button
                                        type="button"
                                        onClick={() => handleToggleAll(true)}
                                        className="text-purple-600 font-semibold hover:underline"
                                    >
                                        Pilih Semua
                                    </button>
                                    <span className="text-gray-300">|</span>
                                    <button
                                        type="button"
                                        onClick={() => handleToggleAll(false)}
                                        className="text-gray-500 font-medium hover:underline"
                                    >
                                        Batal Semua
                                    </button>
                                </div>
                            </div>

                            <div className="space-y-2">
                                {daySlots.map((slot, idx) => {
                                    const key = `${slot.kelas || kelas}-${slot.mapel.toLowerCase().trim()}`
                                    const alreadyExists = !!existingMap[key]
                                    const isChecked = !!selectedSlots[idx]

                                    return (
                                        <label
                                            key={idx}
                                            className={`p-3 rounded-lg border flex items-center justify-between gap-3 cursor-pointer transition-all ${
                                                alreadyExists
                                                    ? "bg-gray-50 border-gray-200 opacity-60 cursor-not-allowed"
                                                    : isChecked
                                                        ? "bg-purple-50/70 border-purple-300 shadow-2xs"
                                                        : "bg-white border-gray-200 hover:bg-gray-50"
                                            }`}
                                        >
                                            <div className="flex items-center gap-3">
                                                <input
                                                    type="checkbox"
                                                    disabled={alreadyExists}
                                                    checked={isChecked}
                                                    onChange={(e) => setSelectedSlots({ ...selectedSlots, [idx]: e.target.checked })}
                                                    className="w-4 h-4 rounded text-purple-600 focus:ring-purple-500 cursor-pointer"
                                                />
                                                <div>
                                                    <div className="flex items-center gap-2">
                                                        <span className="text-xs font-bold text-purple-900">
                                                            {slot.jamKeStart === 0 ? "Pagi (06.25 - 07.00)" : `Jam Ke-${slot.jamKeDisplay}`}
                                                        </span>
                                                        <span className="text-[11px] text-gray-500">({slot.waktuDisplay})</span>
                                                        {slot.kelas && (
                                                            <span className="text-[10px] font-bold bg-blue-100 text-blue-800 px-1.5 py-0.5 rounded">
                                                                Kelas {toRoman(slot.kelas)}
                                                            </span>
                                                        )}
                                                    </div>
                                                    <div className="text-sm font-bold text-gray-900 mt-0.5">{slot.mapel}</div>
                                                </div>
                                            </div>

                                            <div>
                                                {alreadyExists ? (
                                                    <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200 flex items-center gap-1">
                                                        <span>✓</span> Sudah Ada
                                                    </span>
                                                ) : (
                                                    <span className="text-[11px] text-gray-500 italic">
                                                        {slot.guru ? slot.guru.split(",")[0] : "Wali Kelas"}
                                                    </span>
                                                )}
                                            </div>
                                        </label>
                                    )
                                })}
                            </div>
                        </div>
                    )}
                </div>

                <div className="p-4 bg-gray-50 border-t border-[var(--border)] flex items-center justify-between rounded-b-xl gap-3">
                    <button
                        type="button"
                        onClick={onClose}
                        className="px-4 py-2 text-sm font-medium text-gray-600 hover:text-black transition-colors"
                    >
                        Batal
                    </button>
                    <button
                        type="button"
                        disabled={loading || selectedCount === 0 || isWeekend}
                        onClick={handleSubmit}
                        className="px-5 py-2.5 bg-purple-600 hover:bg-purple-700 text-white rounded-lg text-sm font-semibold transition-all disabled:opacity-50 flex items-center gap-2 shadow-sm"
                    >
                        {loading ? (
                            "Menyimpan..."
                        ) : (
                            <>
                                <span>✨</span>
                                <span>Masukkan ke Agenda ({selectedCount} Mapel)</span>
                            </>
                        )}
                    </button>
                </div>
            </div>
        </div>
    )
}
