"use client"

import { useState, useMemo, useEffect, useRef, useCallback } from "react"
import { useSession } from "next-auth/react"
import toast from "react-hot-toast"
import { useDialogA11y } from "@/lib/useDialogA11y"
import { Button } from "@/components/ui"
import {
    Jurnal,
    SchoolSettings,
    WaliKelasInfo,
    MONTH_NAMES,
    DAY_NAMES_ID,
    toRoman,
    getKelasWord,
    getItemYMD,
    getTodayYMD,
    parseJamKeOrder,
} from "./types"

export function PrintPreviewModal({
    allJurnal,
    kelas,
    isModePAI,
    activeMapel,
    subjectDisplayName,
    schoolSettings,
    waliKelas,
    initialDate,
    totalSiswa,
    onClose,
}: {
    allJurnal: Jurnal[]
    kelas: number
    isModePAI?: boolean
    activeMapel?: string | null
    subjectDisplayName?: string
    schoolSettings: SchoolSettings | null
    waliKelas?: WaliKelasInfo
    initialDate: string
    totalSiswa: number
    onClose: () => void
}) {
    const { data: session } = useSession()

    const [printMode, setPrintMode] = useState<"HARIAN" | "MINGGUAN" | "BULANAN">("HARIAN")
    const [currentDate, setCurrentDate] = useState<string>(initialDate || getTodayYMD())
    const [selectedMonth, setSelectedMonth] = useState<string>(() => {
        const ymd = initialDate || getTodayYMD()
        const monthNum = parseInt(ymd.split("-")[1] || "1", 10)
        return String(Math.max(0, Math.min(11, monthNum - 1)))
    })
    const dialogRef = useRef<HTMLDivElement>(null)
    const printMediaQueryRef = useRef<MediaQueryList | null>(null)
    const printMediaListenerRef = useRef<((e: MediaQueryListEvent) => void) | null>(null)

    useDialogA11y(true, dialogRef, onClose)

    const cleanupPrintClass = useCallback(() => {
        document.body.classList.remove("printing-jurnal")
        if (printMediaQueryRef.current && printMediaListenerRef.current) {
            if (typeof printMediaQueryRef.current.removeEventListener === "function") {
                printMediaQueryRef.current.removeEventListener("change", printMediaListenerRef.current)
            } else if (typeof printMediaQueryRef.current.removeListener === "function") {
                printMediaQueryRef.current.removeListener(printMediaListenerRef.current)
            }
            printMediaQueryRef.current = null
            printMediaListenerRef.current = null
        }
    }, [])

    useEffect(() => {
        return () => {
            window.removeEventListener("afterprint", cleanupPrintClass)
            cleanupPrintClass()
        }
    }, [cleanupPrintClass])

    const teacherName = isModePAI
        ? waliKelas?.nama ||
          (session?.user?.role === "guru_mapel" ? session.user.name : null) ||
          "Guru Mata Pelajaran"
        : waliKelas?.nama || session?.user?.name || "Guru Kelas"
    const schoolName = schoolSettings?.namaSekolah || "SD Negeri 2 Nangerang"
    const subjectName = isModePAI
        ? subjectDisplayName ||
          (activeMapel === "PAI"
              ? "Pendidikan Agama Islam dan Budi Pekerti (PAIBP)"
              : `${activeMapel || "Mata Pelajaran"} (Lintas Kelas)`)
        : `${getKelasWord(kelas)} (${toRoman(kelas)})`

    const weekInfo = useMemo(() => {
        const [y, m, d] = currentDate.split("-").map(Number)
        const dt = new Date(y, m - 1, d)
        const day = dt.getDay()
        const diffToMon = day === 0 ? -6 : 1 - day
        const mon = new Date(dt)
        mon.setDate(dt.getDate() + diffToMon)
        const fri = new Date(mon)
        fri.setDate(mon.getDate() + 4)

        const formatLocalYMD = (v: Date) =>
            `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, "0")}-${String(v.getDate()).padStart(2, "0")}`
        const monYMD = formatLocalYMD(mon)
        const friYMD = formatLocalYMD(fri)
        const monText = mon.toLocaleDateString("id-ID", { day: "numeric", month: "long" })
        const friText = fri.toLocaleDateString("id-ID", {
            day: "numeric",
            month: "long",
            year: "numeric",
        })

        return { monYMD, friYMD, monText, friText }
    }, [currentDate])

    const monthLabel =
        selectedMonth === "ALL"
            ? "SEMESTER"
            : MONTH_NAMES[parseInt(selectedMonth, 10)]?.toUpperCase() || "BULANAN"

    const printItems = useMemo(() => {
        if (printMode === "HARIAN") {
            return allJurnal
                .filter((item) => getItemYMD(item.tanggal) === currentDate)
                .sort((a, b) => parseJamKeOrder(a.jamKe) - parseJamKeOrder(b.jamKe))
        } else if (printMode === "MINGGUAN") {
            return allJurnal
                .filter((item) => {
                    const ymd = getItemYMD(item.tanggal)
                    return ymd >= weekInfo.monYMD && ymd <= weekInfo.friYMD
                })
                .sort((a, b) => {
                    const cmp = getItemYMD(a.tanggal).localeCompare(getItemYMD(b.tanggal))
                    if (cmp !== 0) return cmp
                    return parseJamKeOrder(a.jamKe) - parseJamKeOrder(b.jamKe)
                })
        } else {
            return allJurnal
                .filter((item) => {
                    if (selectedMonth === "ALL") return true
                    const monthPart = getItemYMD(item.tanggal).split("-")[1]
                    return (
                        Boolean(monthPart) &&
                        parseInt(monthPart, 10) - 1 === parseInt(selectedMonth, 10)
                    )
                })
                .sort((a, b) => {
                    const cmp = getItemYMD(a.tanggal).localeCompare(getItemYMD(b.tanggal))
                    if (cmp !== 0) return cmp
                    return parseJamKeOrder(a.jamKe) - parseJamKeOrder(b.jamKe)
                })
        }
    }, [allJurnal, printMode, currentDate, weekInfo, selectedMonth])

    const handleShiftDate = (offset: number) => {
        const [y, m, d] = currentDate.split("-").map(Number)
        const dt = new Date(y, m - 1, d)
        dt.setDate(dt.getDate() + (printMode === "MINGGUAN" ? offset * 7 : offset))
        const newY = dt.getFullYear()
        const newM = String(dt.getMonth() + 1).padStart(2, "0")
        const newD = String(dt.getDate()).padStart(2, "0")
        setCurrentDate(`${newY}-${newM}-${newD}`)
    }

    const handlePrint = () => {
        cleanupPrintClass()
        document.body.classList.add("printing-jurnal")
        window.addEventListener("afterprint", cleanupPrintClass, { once: true })

        if (typeof window.matchMedia === "function") {
            const mql = window.matchMedia("print")
            const onMediaChange = (e: MediaQueryListEvent) => {
                if (!e.matches) {
                    cleanupPrintClass()
                }
            }
            printMediaQueryRef.current = mql
            printMediaListenerRef.current = onMediaChange
            if (typeof mql.addEventListener === "function") {
                mql.addEventListener("change", onMediaChange)
            } else if (typeof mql.addListener === "function") {
                mql.addListener(onMediaChange)
            }
        }

        window.print()
    }

    const handleExportExcel = async () => {
        if (printItems.length === 0) {
            toast.error("Tidak ada data untuk diexport")
            return
        }

        try {
            toast.loading("Menyiapkan file Excel Landscape...", { id: "export-excel" })
            const response = await fetch("/api/jurnal/export", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    printItems,
                    printMode,
                    kelas,
                    isModePAI,
                    subjectName,
                    teacherName,
                    schoolName,
                    currentDate,
                    selectedMonth,
                    totalSiswa,
                    schoolSettings,
                    waliKelas,
                }),
            })

            if (!response.ok) {
                const errData = await response.json().catch(() => ({}))
                throw new Error(errData.error || "Gagal mengunduh Excel")
            }

            const blob = await response.blob()
            const url = window.URL.createObjectURL(blob)
            const a = document.createElement("a")
            a.href = url
            const fileSubject = isModePAI ? activeMapel || "Mapel" : `Kelas_${kelas}`
            const fileName =
                printMode === "HARIAN"
                    ? `Agenda_Mengajar_${fileSubject}_${currentDate}.xlsx`
                    : printMode === "MINGGUAN"
                        ? `Agenda_Mengajar_${fileSubject}_Pekan_${currentDate}.xlsx`
                        : `Agenda_Mengajar_${fileSubject}_${monthLabel}.xlsx`
            a.download = fileName
            document.body.appendChild(a)
            a.click()
            window.URL.revokeObjectURL(url)
            document.body.removeChild(a)

            toast.success("Excel Landscape berhasil diunduh!", { id: "export-excel" })
        } catch (err: unknown) {
            console.error("Export Excel error:", err)
            const message = err instanceof Error ? err.message : "Gagal mengexport Excel"
            toast.error(message, { id: "export-excel" })
        }
    }

    const dailySections = useMemo(() => {
        if (printMode === "HARIAN") {
            const sorted = allJurnal
                .filter((item) => getItemYMD(item.tanggal) === currentDate)
                .sort((a, b) => parseJamKeOrder(a.jamKe) - parseJamKeOrder(b.jamKe))
            const [y, m, d] = currentDate.split("-").map(Number)
            const dt = new Date(y, m - 1, d)
            return [
                {
                    ymd: currentDate,
                    dateObj: dt,
                    dayName: DAY_NAMES_ID[dt.getDay()] || "Senin",
                    fullDateText: dt.toLocaleDateString("id-ID", {
                        day: "numeric",
                        month: "long",
                        year: "numeric",
                    }),
                    items: sorted,
                },
            ]
        }

        const map = new Map<string, Jurnal[]>()
        for (const item of printItems) {
            const ymd = getItemYMD(item.tanggal)
            if (!ymd) continue
            if (!map.has(ymd)) map.set(ymd, [])
            map.get(ymd)!.push(item)
        }

        if (printMode === "MINGGUAN") {
            const [y, m, d] = currentDate.split("-").map(Number)
            const dt = new Date(y, m - 1, d)
            const dayOfWeek = dt.getDay()
            const diffToMon = dayOfWeek === 0 ? -6 : 1 - dayOfWeek
            const mon = new Date(dt)
            mon.setDate(dt.getDate() + diffToMon)

            const list = []
            for (let offset = 0; offset < 5; offset++) {
                const cur = new Date(mon)
                cur.setDate(mon.getDate() + offset)
                const ymd = `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, "0")}-${String(cur.getDate()).padStart(2, "0")}`
                const items = (map.get(ymd) || []).sort(
                    (a, b) => parseJamKeOrder(a.jamKe) - parseJamKeOrder(b.jamKe)
                )

                if (isModePAI && items.length === 0) continue

                list.push({
                    ymd,
                    dateObj: cur,
                    dayName: DAY_NAMES_ID[cur.getDay()] || "Senin",
                    fullDateText: cur.toLocaleDateString("id-ID", {
                        day: "numeric",
                        month: "long",
                        year: "numeric",
                    }),
                    items,
                })
            }
            return list
        }

        const uniqueYMDs = Array.from(map.keys()).sort()
        const list = []
        for (const ymd of uniqueYMDs) {
            const [y, m, d] = ymd.split("-").map(Number)
            const dt = new Date(y, m - 1, d)
            if (dt.getDay() === 0 || dt.getDay() === 6) continue

            const items = (map.get(ymd) || []).sort(
                (a, b) => parseJamKeOrder(a.jamKe) - parseJamKeOrder(b.jamKe)
            )
            list.push({
                ymd,
                dateObj: dt,
                dayName: DAY_NAMES_ID[dt.getDay()] || "Senin",
                fullDateText: dt.toLocaleDateString("id-ID", {
                    day: "numeric",
                    month: "long",
                    year: "numeric",
                }),
                items,
            })
        }
        return list
    }, [printMode, allJurnal, currentDate, printItems, isModePAI])

    return (
        <div
            ref={dialogRef}
            tabIndex={-1}
            className="fixed inset-0 bg-slate-900/70 backdrop-blur-[2px] flex flex-col z-[70] p-2 sm:p-4 overflow-y-auto focus:outline-none print:static print:inset-auto print:bg-white print:p-0 print:overflow-visible print:block"
            role="dialog"
            aria-modal="true"
            aria-label="Pratinjau & Cetak Agenda Mengajar Guru"
        >
            <div className="bg-white rounded-[14px] shadow-[var(--shadow-modal)] border border-[var(--border-subtle)] p-4 max-w-5xl w-full mx-auto mb-4 no-print space-y-3">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div>
                        <h2 className="font-display text-base sm:text-lg font-bold text-[var(--ink-primary)]">
                            Pratinjau & Cetak Agenda Mengajar Guru
                        </h2>
                        <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                            Format dinas A4 Landscape — pilih per hari (1 lembar), mingguan, atau bulanan
                        </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        <Button
                            variant="primary"
                            size="sm"
                            onClick={handlePrint}
                            icon={
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                                    <polyline points="6 9 6 2 18 2 18 9" />
                                    <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
                                    <rect x="6" y="14" width="12" height="8" />
                                </svg>
                            }
                        >
                            Cetak / Simpan PDF
                        </Button>

                        <Button
                            variant="success"
                            size="sm"
                            onClick={handleExportExcel}
                            icon={
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                                    <polyline points="7 10 12 15 17 10" />
                                    <line x1="12" y1="15" x2="12" y2="3" />
                                </svg>
                            }
                        >
                            Export Excel
                        </Button>

                        <Button variant="outline" size="sm" onClick={onClose}>
                            Tutup
                        </Button>
                    </div>
                </div>

                <div className="pt-3 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="inline-flex rounded-[10px] border border-[var(--border-strong)] p-0.5 bg-slate-50 font-semibold">
                        <button
                            type="button"
                            onClick={() => setPrintMode("HARIAN")}
                            className={`px-3 py-1.5 rounded-[8px] transition-colors cursor-pointer ${
                                printMode === "HARIAN"
                                    ? "bg-[var(--brand-primary)] text-white shadow-2xs"
                                    : "text-[var(--ink-secondary)] hover:bg-slate-200/60"
                            }`}
                        >
                            Per Hari (1 Lembar)
                        </button>
                        <button
                            type="button"
                            onClick={() => setPrintMode("MINGGUAN")}
                            className={`px-3 py-1.5 rounded-[8px] transition-colors cursor-pointer ${
                                printMode === "MINGGUAN"
                                    ? "bg-[var(--brand-primary)] text-white shadow-2xs"
                                    : "text-[var(--ink-secondary)] hover:bg-slate-200/60"
                            }`}
                        >
                            Mingguan (Senin–Jumat)
                        </button>
                        <button
                            type="button"
                            onClick={() => setPrintMode("BULANAN")}
                            className={`px-3 py-1.5 rounded-[8px] transition-colors cursor-pointer ${
                                printMode === "BULANAN"
                                    ? "bg-[var(--brand-primary)] text-white shadow-2xs"
                                    : "text-[var(--ink-secondary)] hover:bg-slate-200/60"
                            }`}
                        >
                            1 Bulan Penuh
                        </button>
                    </div>

                    {printMode !== "BULANAN" ? (
                        <div className="flex items-center gap-1.5 bg-slate-50 p-1 rounded-[10px] border border-[var(--border-subtle)]">
                            <span className="text-[var(--ink-muted)] font-medium px-1">
                                {printMode === "MINGGUAN" ? "Pekan:" : "Hari:"}
                            </span>
                            <button
                                type="button"
                                aria-label="Sebelumnya"
                                onClick={() => handleShiftDate(-1)}
                                className="w-7 h-7 flex items-center justify-center rounded-[7px] bg-white hover:bg-slate-100 border border-[var(--border-subtle)] text-[var(--ink-secondary)] cursor-pointer"
                            >
                                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
                                </svg>
                            </button>
                            <input
                                type="date"
                                value={currentDate}
                                onChange={(e) => setCurrentDate(e.target.value)}
                                className="h-7 px-2 bg-white border border-[var(--border-strong)] rounded-[7px] font-mono font-bold tabular-nums text-[var(--ink-primary)]"
                            />
                            <button
                                type="button"
                                aria-label="Berikutnya"
                                onClick={() => handleShiftDate(1)}
                                className="w-7 h-7 flex items-center justify-center rounded-[7px] bg-white hover:bg-slate-100 border border-[var(--border-subtle)] text-[var(--ink-secondary)] cursor-pointer"
                            >
                                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                                </svg>
                            </button>
                            <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => setCurrentDate(getTodayYMD())}
                            >
                                Hari Ini
                            </Button>
                        </div>
                    ) : (
                        <div className="flex items-center gap-2">
                            <span className="text-[var(--ink-muted)] font-medium">Bulan:</span>
                            <select
                                value={selectedMonth}
                                onChange={(e) => setSelectedMonth(e.target.value)}
                                className="input-field !w-auto h-8 text-xs font-semibold cursor-pointer"
                            >
                                <option value="ALL">Semua Bulan (Semester)</option>
                                {MONTH_NAMES.map((name, idx) => (
                                    <option key={idx} value={idx.toString()}>
                                        {name}
                                    </option>
                                ))}
                            </select>
                        </div>
                    )}
                </div>
            </div>

            <div
                id="print-section"
                className="flex-1 overflow-auto flex flex-col items-center pb-8 gap-8 print:overflow-visible print:block print:gap-0 print:p-0"
            >
                <style jsx global>{`
                    @media print {
                        @page {
                            size: A4 landscape;
                            margin: 8mm;
                        }
                        .lembar-harian {
                            page-break-after: always !important;
                            break-after: page !important;
                            margin-bottom: 0 !important;
                            box-shadow: none !important;
                            padding: 0 !important;
                            max-width: none !important;
                            min-height: auto !important;
                        }
                        .lembar-harian:last-child {
                            page-break-after: auto !important;
                            break-after: auto !important;
                        }
                    }
                `}</style>

                {dailySections.length === 0 ? (
                    <div className="bg-white shadow-xl p-10 max-w-[1100px] w-full text-center text-[var(--ink-muted)] italic rounded-xl border border-[var(--border-subtle)]">
                        Belum ada catatan agenda mengajar pada periode ini.
                    </div>
                ) : (
                    dailySections.map((sec, secIdx) => {
                        const sItems = sec.items
                        return (
                            <div
                                key={sec.ymd}
                                id={`print-section-${secIdx}`}
                                className="lembar-harian bg-white shadow-2xl p-6 sm:p-10 max-w-[1100px] w-full text-black font-sans print:shadow-none print:max-w-none print:p-0"
                                style={{ minHeight: "210mm" }}
                            >
                                <div className="text-center mb-6">
                                    <h1 className="text-lg sm:text-xl font-bold tracking-wide uppercase">
                                        AGENDA MENGAJAR GURU
                                    </h1>
                                    <h2 className="text-base sm:text-lg font-bold tracking-wide">
                                        (JURNAL HARIAN)
                                    </h2>
                                </div>

                                <div className="text-xs sm:text-sm mb-4 space-y-1">
                                    <div className="flex">
                                        <span className="w-36 font-semibold">Nama Guru</span>
                                        <span>: {teacherName}</span>
                                    </div>
                                    <div className="flex">
                                        <span className="w-36 font-semibold">Nama Sekolah</span>
                                        <span>: {schoolName}</span>
                                    </div>
                                    <div className="flex">
                                        <span className="w-36 font-semibold">
                                            {isModePAI ? "Mata Pelajaran" : "Kelas"}
                                        </span>
                                        <span>
                                            :{" "}
                                            {isModePAI
                                                ? subjectName
                                                : `${getKelasWord(kelas)} (${toRoman(kelas)})`}
                                        </span>
                                    </div>
                                </div>

                                <div className="text-xs sm:text-sm font-bold uppercase mb-2">
                                    <span>
                                        HARI / TANGGAL : {sec.dayName.toUpperCase()},{" "}
                                        {sec.fullDateText.toUpperCase()}
                                    </span>
                                </div>

                                <div className="overflow-x-auto print:overflow-visible">
                                    <table className="w-full border-collapse border border-black text-xs font-sans">
                                    <thead>
                                        <tr className="bg-[#dae3f3] text-black text-center font-bold">
                                            <th rowSpan={2} className="border border-black px-2 py-2 w-8">
                                                NO
                                            </th>
                                            <th rowSpan={2} className="border border-black px-2 py-2 w-20">
                                                JAM PELAJARAN
                                            </th>
                                            {isModePAI && (
                                                <th rowSpan={2} className="border border-black px-2 py-2 w-12">
                                                    KELAS
                                                </th>
                                            )}
                                            <th rowSpan={2} className="border border-black px-2.5 py-2 w-28 text-center">
                                                MATA PELAJARAN
                                            </th>
                                            <th rowSpan={2} className="border border-black px-3 py-2 text-center">
                                                MATERI AJAR
                                            </th>
                                            <th colSpan={3} className="border border-black px-2 py-1">
                                                KEHADIRAN SISWA
                                            </th>
                                            <th rowSpan={2} className="border border-black px-2 py-2 w-14">
                                                JML HADIR
                                            </th>
                                            <th rowSpan={2} className="border border-black px-2 py-2 w-14">
                                                JML TDK HADIR
                                            </th>
                                            <th rowSpan={2} className="border border-black px-2 py-2 w-44 text-center">
                                                KET
                                            </th>
                                            <th rowSpan={2} className="border border-black px-2 py-2 w-12">
                                                PARAF
                                            </th>
                                        </tr>
                                        <tr className="bg-[#dae3f3] text-black text-center font-bold">
                                            <th className="border border-black px-1.5 py-1 w-7">S</th>
                                            <th className="border border-black px-1.5 py-1 w-7">I</th>
                                            <th className="border border-black px-1.5 py-1 w-7">A</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {sItems.length === 0 ? (
                                            Array.from({ length: 6 }).map((_, emptyIdx) => (
                                                <tr key={`empty-${emptyIdx}`} className="h-8">
                                                    <td className="border border-black px-2 py-2 text-center text-slate-400">
                                                        {emptyIdx + 1}
                                                    </td>
                                                    <td className="border border-black px-2 py-2 text-center"></td>
                                                    {isModePAI && (
                                                        <td className="border border-black px-2 py-2 text-center"></td>
                                                    )}
                                                    <td className="border border-black px-2.5 py-2 text-center"></td>
                                                    <td className="border border-black px-3 py-2"></td>
                                                    <td className="border border-black px-1 py-2 text-center"></td>
                                                    <td className="border border-black px-1 py-2 text-center"></td>
                                                    <td className="border border-black px-1 py-2 text-center"></td>
                                                    <td className="border border-black px-2 py-2 text-center"></td>
                                                    <td className="border border-black px-2 py-2 text-center"></td>
                                                    <td className="border border-black px-2 py-2 text-center"></td>
                                                    <td className="border border-black px-2 py-2 text-center"></td>
                                                </tr>
                                            ))
                                        ) : (
                                            <>
                                                {sItems.map((item, index) => {
                                                    const s = item.jmlSakit || 0
                                                    const i = item.jmlIzin || 0
                                                    const a = item.jmlAlpha || 0
                                                    const tdkHadir =
                                                        item.jmlTdkHadir !== undefined &&
                                                        item.jmlTdkHadir !== null
                                                            ? item.jmlTdkHadir
                                                            : s + i + a
                                                    const hadir =
                                                        item.jmlHadir !== undefined &&
                                                        item.jmlHadir !== null
                                                            ? item.jmlHadir
                                                            : Math.max(0, totalSiswa - tdkHadir)

                                                    return (
                                                        <tr key={item.id} className="align-middle">
                                                            <td className="border border-black px-2 py-2 text-center">
                                                                {index + 1}
                                                            </td>
                                                            <td className="border border-black px-2 py-2 text-center font-semibold">
                                                                {item.jamKe}
                                                            </td>
                                                            {isModePAI && (
                                                                <td className="border border-black px-2 py-2 text-center font-bold">
                                                                    {toRoman(item.kelas || kelas)}
                                                                </td>
                                                            )}
                                                            <td className="border border-black px-2.5 py-2 text-center font-bold text-black leading-tight">
                                                                {item.mapel}
                                                            </td>
                                                            <td className="border border-black px-3 py-2 leading-snug">
                                                                {item.materi}
                                                            </td>
                                                            <td className="border border-black px-1 py-2 text-center">
                                                                {s > 0 ? s : ""}
                                                            </td>
                                                            <td className="border border-black px-1 py-2 text-center">
                                                                {i > 0 ? i : ""}
                                                            </td>
                                                            <td className="border border-black px-1 py-2 text-center">
                                                                {a > 0 ? a : ""}
                                                            </td>
                                                            <td className="border border-black px-2 py-2 text-center font-semibold">
                                                                {hadir}
                                                            </td>
                                                            <td className="border border-black px-2 py-2 text-center font-semibold">
                                                                {tdkHadir > 0 ? tdkHadir : ""}
                                                            </td>
                                                            <td className="border border-black px-2 py-1.5 text-[11px] leading-tight">
                                                                {item.siswaAbsen ? (
                                                                    <div>
                                                                        <div className="font-medium">
                                                                            {item.siswaAbsen}
                                                                        </div>
                                                                        {item.catatan && (
                                                                            <div className="text-[9.5px] text-slate-600 italic mt-0.5">
                                                                                * {item.catatan}
                                                                            </div>
                                                                        )}
                                                                    </div>
                                                                ) : item.catatan ? (
                                                                    <div className="text-[10px] text-slate-700 italic">
                                                                        * {item.catatan}
                                                                    </div>
                                                                ) : (
                                                                    <div className="text-center text-slate-400">
                                                                        -
                                                                    </div>
                                                                )}
                                                            </td>
                                                            <td className="border border-black px-2 py-2 text-center font-bold">
                                                                {item.paraf || ""}
                                                            </td>
                                                        </tr>
                                                    )
                                                })}

                                                {sItems.length < 6 &&
                                                    Array.from({ length: 6 - sItems.length }).map(
                                                        (_, emptyIdx) => (
                                                            <tr
                                                                key={`empty-${emptyIdx}`}
                                                                className="h-8"
                                                            >
                                                                <td className="border border-black px-2 py-2 text-center text-slate-400">
                                                                    {sItems.length + emptyIdx + 1}
                                                                </td>
                                                                <td className="border border-black px-2 py-2 text-center"></td>
                                                                {isModePAI && (
                                                                    <td className="border border-black px-2 py-2 text-center"></td>
                                                                )}
                                                                <td className="border border-black px-2.5 py-2 text-center"></td>
                                                                <td className="border border-black px-3 py-2"></td>
                                                                <td className="border border-black px-1 py-2 text-center"></td>
                                                                <td className="border border-black px-1 py-2 text-center"></td>
                                                                <td className="border border-black px-1 py-2 text-center"></td>
                                                                <td className="border border-black px-2 py-2 text-center"></td>
                                                                <td className="border border-black px-2 py-2 text-center"></td>
                                                                <td className="border border-black px-2 py-2 text-center"></td>
                                                                <td className="border border-black px-2 py-2 text-center"></td>
                                                            </tr>
                                                        )
                                                    )}
                                            </>
                                        )}
                                    </tbody>
                                    </table>
                                </div>

                                <div className="mt-8 pt-4 break-inside-avoid text-xs sm:text-sm">
                                    <div className="flex justify-between items-start">
                                        <div className="text-center w-72">
                                            <p className="mb-1">Mengetahui,</p>
                                            <p className="font-semibold">Kepala Sekolah</p>
                                            <div className="h-20"></div>
                                            <p className="font-bold underline uppercase">
                                                {schoolSettings?.kepalaSekolah || "-"}
                                            </p>
                                            <p className="text-[11px] mt-0.5">
                                                {schoolSettings?.nipKepsek
                                                    ? `NIP. ${schoolSettings.nipKepsek}`
                                                    : "-"}
                                            </p>
                                        </div>

                                        <div className="text-center w-72">
                                            <p className="mb-1">
                                                {schoolSettings?.kecamatan || "Wanayasa"},{" "}
                                                {sec.fullDateText}
                                            </p>
                                            <p className="font-semibold">
                                                {isModePAI
                                                    ? `Guru Mata Pelajaran ${activeMapel || ""}`.trim()
                                                    : `Guru Pengampu / Wali Kelas ${getKelasWord(kelas)} (${toRoman(kelas)})`}
                                            </p>
                                            <div className="h-20"></div>
                                            <p className="font-bold underline uppercase">
                                                {teacherName}
                                            </p>
                                            <p className="text-[11px] mt-0.5">
                                                NIP.{" "}
                                                {waliKelas?.nip && waliKelas.nip !== "-"
                                                    ? waliKelas.nip
                                                    : "-"}
                                            </p>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        )
                    })
                )}
            </div>
        </div>
    )
}
