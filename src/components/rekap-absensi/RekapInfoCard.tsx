"use client"

import React from "react"
import { RekapMeta } from "./types"
import { StatusBadge } from "@/components/ui"

interface RekapInfoCardProps {
    meta: RekapMeta
}

export function RekapInfoCard({ meta }: RekapInfoCardProps) {
    const formatDate = (dateStr: string) => {
        const date = new Date(dateStr)
        return date.toLocaleDateString("id-ID", {
            day: "numeric",
            month: "long",
            year: "numeric",
            timeZone: "UTC",
        })
    }

    return (
        <div className="surface-card px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
                <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                        Periode
                    </span>
                    <span className="font-semibold text-[var(--ink-primary)] tabular-nums">
                        {formatDate(meta.startDate)} – {formatDate(meta.endDate)}
                    </span>
                </div>
                <StatusBadge tone="success" dot>
                    {meta.totalSchoolDays} hari efektif
                </StatusBadge>
                {meta.holidaysInPeriod && meta.holidaysInPeriod.length > 0 && (
                    <StatusBadge tone="danger" dot>
                        {meta.holidaysInPeriod.length} hari libur
                    </StatusBadge>
                )}
            </div>
            <p className="text-xs text-[var(--ink-muted)]">
                Tidak termasuk Sabtu, Minggu, dan hari libur nasional/sekolah
            </p>
        </div>
    )
}
