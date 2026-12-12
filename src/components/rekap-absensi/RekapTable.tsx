"use client"

import React from "react"
import { SectionCard, StatusBadge, TableSkeleton, EmptyState } from "@/components/ui"
import { RekapSiswa } from "./types"

interface RekapTableProps {
    recap: RekapSiswa[]
    loading: boolean
}

export function RekapTable({ recap, loading }: RekapTableProps) {
    return (
        <SectionCard
            title="Daftar Rekap Kehadiran Siswa"
            description="Persentase dihitung berdasarkan hari efektif belajar pada periode terpilih"
            noPadding
        >
            {loading ? (
                <div className="p-4">
                    <TableSkeleton rows={8} cols={8} />
                </div>
            ) : recap.length === 0 ? (
                <EmptyState
                    title="Belum ada data kehadiran"
                    description="Data siswa atau catatan presensi untuk kelas dan periode ini belum tersedia."
                />
            ) : (
                <div className="overflow-x-auto max-h-[68vh] print-expand">
                    <table className="table-ledger">
                        <thead>
                            <tr>
                                <th className="w-12 text-center">No</th>
                                <th className="w-28">NIS</th>
                                <th className="sticky left-0 z-20 bg-slate-50 min-w-[180px] shadow-[2px_0_4px_-2px_rgba(15,23,42,0.08)] print:static print:shadow-none">
                                    Nama Siswa
                                </th>
                                <th className="text-center w-16">
                                    <span className="inline-flex items-center gap-1">
                                        <span className="w-2 h-2 rounded-full bg-teal-600" aria-hidden="true" />
                                        H
                                    </span>
                                </th>
                                <th className="text-center w-16">
                                    <span className="inline-flex items-center gap-1">
                                        <span className="w-2 h-2 rounded-full bg-amber-500" aria-hidden="true" />
                                        S
                                    </span>
                                </th>
                                <th className="text-center w-16">
                                    <span className="inline-flex items-center gap-1">
                                        <span className="w-2 h-2 rounded-full bg-sky-600" aria-hidden="true" />
                                        I
                                    </span>
                                </th>
                                <th className="text-center w-16">
                                    <span className="inline-flex items-center gap-1">
                                        <span className="w-2 h-2 rounded-full bg-rose-600" aria-hidden="true" />
                                        A
                                    </span>
                                </th>
                                <th className="text-center w-28">Kehadiran</th>
                            </tr>
                        </thead>
                        <tbody>
                            {recap.map((s, i) => {
                                const hasRecordedAttendance = s.totalRecorded > 0
                                const isAtRisk = s.alpha >= 3 || (s.totalRecorded >= 3 && s.percentage < 80)
                                return (
                                    <tr key={s.id} className={isAtRisk ? "bg-rose-50/35" : ""}>
                                        <td className="text-center font-mono tabular-nums text-[var(--ink-muted)]">
                                            {i + 1}
                                        </td>
                                        <td className="font-mono tabular-nums text-xs font-medium text-[var(--ink-secondary)]">
                                            {s.nis}
                                        </td>
                                        <td className="sticky left-0 z-[5] bg-white font-semibold text-[var(--ink-primary)] shadow-[2px_0_4px_-2px_rgba(15,23,42,0.06)] print:static print:shadow-none">
                                            <div className="flex items-center gap-2">
                                                <span>{s.nama}</span>
                                                {isAtRisk && (
                                                    <StatusBadge tone="danger" size="xs">
                                                        Perhatian
                                                    </StatusBadge>
                                                )}
                                            </div>
                                        </td>
                                        <td className="text-center font-mono font-bold text-teal-700 tabular-nums">
                                            {s.hadir}
                                        </td>
                                        <td className="text-center font-mono font-bold text-amber-700 tabular-nums">
                                            {s.sakit}
                                        </td>
                                        <td className="text-center font-mono font-bold text-sky-700 tabular-nums">
                                            {s.izin}
                                        </td>
                                        <td className="text-center font-mono font-bold text-rose-700 tabular-nums">
                                            {s.alpha}
                                        </td>
                                        <td className="text-center">
                                            {hasRecordedAttendance ? (
                                                <StatusBadge
                                                    tone={
                                                        s.percentage >= 90
                                                            ? "success"
                                                            : s.percentage >= 75
                                                                ? "warning"
                                                                : "danger"
                                                    }
                                                    dot
                                                >
                                                    {s.percentage}%
                                                </StatusBadge>
                                            ) : (
                                                <StatusBadge tone="neutral">
                                                    Belum ada data
                                                </StatusBadge>
                                            )}
                                        </td>
                                    </tr>
                                )
                            })}
                        </tbody>
                    </table>
                </div>
            )}
        </SectionCard>
    )
}
