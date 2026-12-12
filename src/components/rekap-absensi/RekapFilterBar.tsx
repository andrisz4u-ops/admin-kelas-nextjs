"use client"

import React from "react"
import { SelectKelas, Button } from "@/components/ui"
import { MONTH_NAMES } from "./types"
import { getAcademicYearOptions } from "@/lib/academicYear"

interface RekapFilterBarProps {
    kelas: number
    setKelas: (k: number) => void
    canSelectKelas: boolean
    type: "month" | "semester"
    setType: (t: "month" | "semester") => void
    month: number
    setMonth: (m: number) => void
    year: number
    setYear: (y: number) => void
    semester: number
    setSemester: (s: number) => void
    tahunAjaran: string
    setTahunAjaran: (ta: string) => void
    onExport: () => void
    onPrint?: () => void
}

export function RekapFilterBar({
    kelas,
    setKelas,
    canSelectKelas,
    type,
    setType,
    month,
    setMonth,
    year,
    setYear,
    semester,
    setSemester,
    tahunAjaran,
    setTahunAjaran,
    onExport,
    onPrint,
}: RekapFilterBarProps) {
    const yearOptions = React.useMemo(() => getAcademicYearOptions(tahunAjaran), [tahunAjaran])

    const syncAcademicYearForMonth = (nextMonth: number, nextYear: number) => {
        const computedTa = nextMonth >= 6 ? `${nextYear}/${nextYear + 1}` : `${nextYear - 1}/${nextYear}`
        setTahunAjaran(computedTa)
    }

    return (
        <div className="flex flex-wrap items-center gap-2 no-print">
            {/* Class selector */}
            <SelectKelas
                value={kelas}
                onChange={setKelas}
                disabled={!canSelectKelas}
                label=""
            />

            {/* Type selector */}
            <div className="inline-flex rounded-[10px] border border-[var(--border-strong)] bg-white p-0.5 shadow-2xs">
                <button
                    type="button"
                    onClick={() => setType("month")}
                    className={`px-3 py-1.5 rounded-[8px] text-xs font-semibold transition-colors cursor-pointer ${
                        type === "month"
                            ? "bg-[var(--brand-primary)] text-white shadow-2xs"
                            : "text-[var(--ink-secondary)] hover:bg-slate-100"
                    }`}
                >
                    Bulanan
                </button>
                <button
                    type="button"
                    onClick={() => setType("semester")}
                    className={`px-3 py-1.5 rounded-[8px] text-xs font-semibold transition-colors cursor-pointer ${
                        type === "semester"
                            ? "bg-[var(--brand-primary)] text-white shadow-2xs"
                            : "text-[var(--ink-secondary)] hover:bg-slate-100"
                    }`}
                >
                    Semester
                </button>
            </div>

            {/* Period selector */}
            {type === "month" ? (
                <>
                    <select
                        aria-label="Pilih bulan"
                        value={month}
                        onChange={(e) => {
                            const nextMonth = Number(e.target.value)
                            setMonth(nextMonth)
                            syncAcademicYearForMonth(nextMonth, year)
                        }}
                        className="input-field !w-auto h-[38px] font-medium cursor-pointer"
                    >
                        {MONTH_NAMES.map((m, i) => (
                            <option key={i} value={i}>
                                {m}
                            </option>
                        ))}
                    </select>
                    <select
                        aria-label="Pilih tahun"
                        value={year}
                        onChange={(e) => {
                            const nextYear = Number(e.target.value)
                            setYear(nextYear)
                            syncAcademicYearForMonth(month, nextYear)
                        }}
                        className="input-field !w-auto h-[38px] font-mono tabular-nums font-medium cursor-pointer"
                    >
                        {Array.from(
                            new Set([
                                ...Array.from({ length: 7 }, (_, i) => new Date().getFullYear() - 3 + i),
                                year,
                            ])
                        )
                            .sort((a, b) => a - b)
                            .map((y) => (
                                <option key={y} value={y}>
                                    {y}
                                </option>
                            ))}
                    </select>
                </>
            ) : (
                <>
                    <select
                        aria-label="Pilih semester"
                        value={semester}
                        onChange={(e) => setSemester(Number(e.target.value))}
                        className="input-field !w-auto h-[38px] font-medium cursor-pointer"
                    >
                        <option value={1}>Semester 1</option>
                        <option value={2}>Semester 2</option>
                    </select>
                    <select
                        aria-label="Pilih tahun ajaran"
                        value={tahunAjaran}
                        onChange={(e) => {
                            const selectedTa = e.target.value
                            setTahunAjaran(selectedTa)
                            const endYear = parseInt(selectedTa.split("/")[1], 10) || new Date().getFullYear()
                            setYear(endYear)
                        }}
                        className="input-field !w-auto h-[38px] font-mono tabular-nums font-medium cursor-pointer"
                    >
                        {yearOptions.map((y) => (
                            <option key={y} value={y}>
                                TP {y}
                            </option>
                        ))}
                    </select>
                </>
            )}

            {/* Print button */}
            {onPrint && (
                <Button
                    onClick={onPrint}
                    variant="outline"
                    size="md"
                    className="no-print"
                    icon={
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <polyline points="6 9 6 2 18 2 18 9" />
                            <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
                            <rect x="6" y="14" width="12" height="8" />
                        </svg>
                    }
                >
                    Cetak
                </Button>
            )}

            {/* Export button */}
            <Button
                onClick={onExport}
                variant="success"
                size="md"
                className="no-print"
                icon={
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                        <polyline points="7 10 12 15 17 10" />
                        <line x1="12" y1="15" x2="12" y2="3" />
                    </svg>
                }
            >
                Export Excel
            </Button>
        </div>
    )
}
