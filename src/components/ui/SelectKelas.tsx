"use client"

import React, { useId } from "react"

export interface SelectKelasProps {
    value: number
    onChange: (kelas: number) => void
    disabled?: boolean
    className?: string
    showAllOption?: boolean
    allValue?: number
    label?: string
}

export function SelectKelas({
    value,
    onChange,
    disabled = false,
    className = "",
    showAllOption = false,
    allValue = 0,
    label = "Kelas",
}: SelectKelasProps) {
    const selectId = useId()

    return (
        <div className={`inline-flex items-center gap-2 ${className}`}>
            {label && (
                <label
                    htmlFor={selectId}
                    className="text-xs font-semibold text-[var(--ink-muted)] uppercase tracking-wider shrink-0 cursor-pointer"
                >
                    {label}
                </label>
            )}
            <select
                id={selectId}
                aria-label={label || "Pilih Kelas"}
                value={value}
                disabled={disabled}
                onChange={(e) => onChange(Number(e.target.value))}
                className="h-[38px] px-3 bg-white border border-[var(--border-strong)] rounded-[10px] text-sm font-semibold text-[var(--ink-primary)] shadow-2xs focus:outline-none focus:border-[var(--brand-primary)] focus:ring-2 focus:ring-[var(--brand-ring)] disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed transition-all cursor-pointer"
            >
                {showAllOption && <option value={allValue}>Semua Kelas</option>}
                {[1, 2, 3, 4, 5, 6].map((k) => (
                    <option key={k} value={k}>
                        Kelas {k}
                    </option>
                ))}
            </select>
        </div>
    )
}
