"use client"

import { useState, useEffect, useMemo } from "react"
import { useSession } from "next-auth/react"
import toast from "react-hot-toast"
import { isExclusiveMapel } from "@/lib/mapelConfig"
import { Modal, Button, StatusBadge, EmptyState } from "@/components/ui"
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
    const { data: session } = useSession()
    const isHomeroomGuru = session?.user?.role === "guru"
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
        Record<
            number,
            { s: number; i: number; a: number; h: number; siswaAbsenText: string | null }
        >
    >({})

    const dayName = useMemo(() => {
        const [y, m, d] = selectedDate.split("-").map(Number)
        if (!y || !m || !d) return "Senin"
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
                    const sList = data
                        .filter((x) => x.status === "S")
                        .map((x) => x.siswa?.nama || "Siswa")
                    const iList = data
                        .filter((x) => x.status === "I")
                        .map((x) => x.siswa?.nama || "Siswa")
                    const aList = data
                        .filter((x) => x.status === "A")
                        .map((x) => x.siswa?.nama || "Siswa")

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
                return [
                    k,
                    { s: 0, i: 0, a: 0, h: classTotal, siswaAbsenText: null },
                ] as const
            } catch {
                return [
                    k,
                    { s: 0, i: 0, a: 0, h: isModePAI ? 0 : totalSiswa, siswaAbsenText: null },
                ] as const
            }
        }

        Promise.all(targetClasses.map(loadForClass)).then((entries) => {
            if (cancelled) return
            const nextMap: Record<
                number,
                { s: number; i: number; a: number; h: number; siswaAbsenText: string | null }
            > = {}
            for (const [k, val] of entries) {
                nextMap[k] = val
            }
            setAttendanceByClass(nextMap)
            const primary =
                nextMap[kelas] ||
                entries[0]?.[1] || {
                    s: 0,
                    i: 0,
                    a: 0,
                    h: totalSiswa,
                    siswaAbsenText: null,
                }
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
                const jamKey = String(j.jamKe || "").toLowerCase().trim()
                const key = `${j.kelas || kelas}-${j.mapel.toLowerCase().trim()}-${jamKey}`
                map[key] = true
            }
        })
        return map
    }, [existingJurnal, selectedDate, kelas])

    const getSlotKey = (slot: (typeof daySlots)[number]) => {
        const slotJamKe = (slot.jamKeStart === 0 ? "06.25 - 07.00" : slot.jamKeDisplay)
            .toLowerCase()
            .trim()
        return `${slot.kelas || kelas}-${slot.mapel.toLowerCase().trim()}-${slotJamKe}`
    }

    const isSlotExclusiveBlocked = (slot: (typeof daySlots)[number]) =>
        isHomeroomGuru && isExclusiveMapel(slot.mapel)

    useEffect(() => {
        const initial: Record<number, boolean> = {}
        daySlots.forEach((slot, idx) => {
            const alreadyExists = !!existingMap[getSlotKey(slot)]
            const blocked = isSlotExclusiveBlocked(slot)
            initial[idx] = !alreadyExists && !blocked
        })
        setSelectedSlots(initial)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [daySlots, existingMap, kelas, isHomeroomGuru])

    const isWeekend = dayName === "Sabtu" || dayName === "Minggu"
    const selectedCount = Object.values(selectedSlots).filter(Boolean).length

    const handleToggleAll = (val: boolean) => {
        const updated: Record<number, boolean> = {}
        daySlots.forEach((slot, idx) => {
            const alreadyExists = !!existingMap[getSlotKey(slot)]
            const blocked = isSlotExclusiveBlocked(slot)
            updated[idx] = alreadyExists || blocked ? false : val
        })
        setSelectedSlots(updated)
    }

    const handleSubmit = async () => {
        if (loading) return
        const slotsToCreate = daySlots.filter(
            (slot, idx) => selectedSlots[idx] && !isSlotExclusiveBlocked(slot)
        )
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
                toast.success(
                    `Berhasil memasukkan ${payload.length} mata pelajaran ke agenda harian!`
                )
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
        <Modal
            isOpen
            onClose={onClose}
            title="Isi Agenda Otomatis dari Jadwal"
            description="Terintegrasi langsung dengan jadwal pelajaran dan presensi siswa pada tanggal terpilih"
            maxWidth="xl"
        >
            <div className="space-y-4">
                <div className="bg-slate-50 p-4 rounded-[12px] border border-[var(--border-subtle)] space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div>
                            <label
                                htmlFor="autofill-date"
                                className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1"
                            >
                                Pilih Tanggal Mengajar
                            </label>
                            <input
                                id="autofill-date"
                                type="date"
                                value={selectedDate}
                                onChange={(e) => setSelectedDate(e.target.value)}
                                className="input-field !w-auto font-mono font-semibold tabular-nums"
                            />
                        </div>
                        <div className="text-left sm:text-right">
                            <span className="text-[11px] uppercase tracking-wider text-[var(--ink-muted)] font-semibold block">
                                Jadwal Untuk
                            </span>
                            <span className="text-sm font-bold text-[var(--brand-primary)]">
                                Hari {dayName},{" "}
                                {isModePAI
                                    ? "Semua Kelas (Lintas Kelas)"
                                    : `Kelas ${toRoman(kelas)}`}
                            </span>
                        </div>
                    </div>

                    <div className="pt-2.5 border-t border-[var(--border-subtle)] space-y-2 text-xs">
                        <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[var(--ink-muted)] font-medium mr-1">
                                Presensi Siswa:
                            </span>
                            <StatusBadge tone="success" size="xs">
                                Hadir: {attendanceCount.h}
                            </StatusBadge>
                            <StatusBadge tone="warning" size="xs">
                                Sakit: {attendanceCount.s}
                            </StatusBadge>
                            <StatusBadge tone="info" size="xs">
                                Izin: {attendanceCount.i}
                            </StatusBadge>
                            <StatusBadge tone="danger" size="xs">
                                Alpha: {attendanceCount.a}
                            </StatusBadge>
                        </div>

                        {attendanceCount.siswaAbsenText ? (
                            <div className="p-2.5 bg-rose-50 text-rose-800 rounded-[8px] border border-rose-200 text-xs font-medium">
                                <span className="font-bold">Rincian Tidak Hadir: </span>
                                <span>{attendanceCount.siswaAbsenText}</span>
                            </div>
                        ) : (
                            <div className="text-xs text-teal-700 font-medium">
                                Seluruh siswa hadir lengkap (nihil absen).
                            </div>
                        )}
                    </div>
                </div>

                {isWeekend ? (
                    <EmptyState
                        compact
                        title={`Hari Libur Akhir Pekan (${dayName})`}
                        description="Tidak ada KBM terjadwal pada hari Sabtu & Minggu. Pilih tanggal hari Senin s.d. Jumat."
                    />
                ) : daySlots.length === 0 ? (
                    <EmptyState
                        compact
                        title={`Belum ada jadwal untuk hari ${dayName}`}
                        description="Tambahkan jadwal pelajaran terlebih dahulu di menu Jadwal Pelajaran."
                    />
                ) : (
                    <div>
                        <div className="flex items-center justify-between mb-2">
                            <span className="text-xs font-bold text-[var(--ink-secondary)] uppercase tracking-wider">
                                Mata Pelajaran Terjadwal ({daySlots.length} Sesi)
                            </span>
                            <div className="flex gap-2 text-xs">
                                <button
                                    type="button"
                                    onClick={() => handleToggleAll(true)}
                                    className="text-[var(--brand-primary)] font-semibold hover:underline cursor-pointer"
                                >
                                    Pilih Semua
                                </button>
                                <span className="text-slate-300">|</span>
                                <button
                                    type="button"
                                    onClick={() => handleToggleAll(false)}
                                    className="text-[var(--ink-muted)] font-medium hover:underline cursor-pointer"
                                >
                                    Batal Semua
                                </button>
                            </div>
                        </div>

                        <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                            {daySlots.map((slot, idx) => {
                                const alreadyExists = !!existingMap[getSlotKey(slot)]
                                const isBlockedExclusive = isSlotExclusiveBlocked(slot)
                                const isDisabled = alreadyExists || isBlockedExclusive
                                const isChecked = !!selectedSlots[idx]

                                return (
                                    <label
                                        key={idx}
                                        className={`p-3 rounded-[10px] border flex items-center justify-between gap-3 transition-all ${
                                            isDisabled
                                                ? "bg-slate-50 border-[var(--border-subtle)] opacity-65 cursor-not-allowed"
                                                : isChecked
                                                    ? "bg-[var(--brand-soft)]/50 border-[#b6d2e4] cursor-pointer"
                                                    : "bg-white border-[var(--border-subtle)] hover:bg-slate-50 cursor-pointer"
                                        }`}
                                    >
                                        <div className="flex items-center gap-3 min-w-0">
                                            <input
                                                type="checkbox"
                                                disabled={isDisabled}
                                                checked={isChecked}
                                                onChange={(e) =>
                                                    setSelectedSlots({
                                                        ...selectedSlots,
                                                        [idx]: e.target.checked,
                                                    })
                                                }
                                                className="w-4 h-4 rounded accent-[var(--brand-primary)] cursor-pointer shrink-0 disabled:cursor-not-allowed"
                                            />
                                            <div className="min-w-0">
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                    <span className="text-xs font-mono font-bold text-[var(--brand-primary)]">
                                                        {slot.jamKeStart === 0
                                                            ? "Pagi (06.25 - 07.00)"
                                                            : `Jam Ke-${slot.jamKeDisplay}`}
                                                    </span>
                                                    <span className="text-[11px] font-mono text-[var(--ink-muted)]">
                                                        ({slot.waktuDisplay})
                                                    </span>
                                                    {slot.kelas && (
                                                        <StatusBadge tone="brand" size="xs">
                                                            Kelas {toRoman(slot.kelas)}
                                                        </StatusBadge>
                                                    )}
                                                </div>
                                                <div className="text-sm font-bold text-[var(--ink-primary)] mt-0.5 truncate">
                                                    {slot.mapel}
                                                </div>
                                            </div>
                                        </div>

                                        <div className="shrink-0">
                                            {isBlockedExclusive ? (
                                                <StatusBadge tone="purple" size="xs">
                                                    Khusus Guru Mapel
                                                </StatusBadge>
                                            ) : alreadyExists ? (
                                                <StatusBadge tone="success" size="xs" dot>
                                                    Sudah Ada
                                                </StatusBadge>
                                            ) : (
                                                <span className="text-[11px] text-[var(--ink-muted)] italic">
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

                <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-[var(--border-subtle)]">
                    <Button variant="outline" onClick={onClose}>
                        Batal
                    </Button>
                    <Button
                        variant="primary"
                        disabled={selectedCount === 0 || isWeekend}
                        loading={loading}
                        onClick={handleSubmit}
                    >
                        {loading
                            ? "Menyimpan..."
                            : `Masukkan ke Agenda (${selectedCount} Mapel)`}
                    </Button>
                </div>
            </div>
        </Modal>
    )
}
