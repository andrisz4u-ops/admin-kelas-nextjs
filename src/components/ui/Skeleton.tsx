import React from "react"

export function Skeleton({ className = "" }: { className?: string }) {
    return (
        <div
            aria-hidden="true"
            className={`animate-pulse rounded-lg bg-slate-200/80 ${className}`}
        />
    )
}

export function StatCardSkeleton({ count = 4 }: { count?: number }) {
    return (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4" aria-busy="true" aria-label="Memuat statistik">
            {Array.from({ length: count }).map((_, idx) => (
                <div
                    key={idx}
                    className="bg-white rounded-[14px] border border-[var(--border-subtle)] p-4 sm:p-5 space-y-3"
                >
                    <div className="flex items-start justify-between gap-2">
                        <Skeleton className="h-3.5 w-24" />
                        <Skeleton className="h-9 w-9 rounded-[10px]" />
                    </div>
                    <Skeleton className="h-8 w-16" />
                    <Skeleton className="h-3 w-28" />
                </div>
            ))}
        </div>
    )
}

export function TableSkeleton({ rows = 6, cols = 5 }: { rows?: number; cols?: number }) {
    return (
        <div
            className="bg-white rounded-[14px] border border-[var(--border-subtle)] overflow-hidden"
            aria-busy="true"
            aria-label="Memuat tabel"
        >
            <div className="px-5 py-3.5 bg-slate-50 border-b border-[var(--border-subtle)] flex gap-4">
                {Array.from({ length: cols }).map((_, idx) => (
                    <Skeleton key={idx} className="h-3.5 flex-1" />
                ))}
            </div>
            <div className="divide-y divide-slate-100">
                {Array.from({ length: rows }).map((_, rowIdx) => (
                    <div key={rowIdx} className="px-5 py-3.5 flex items-center gap-4">
                        {Array.from({ length: cols }).map((_, colIdx) => (
                            <Skeleton
                                key={colIdx}
                                className={`h-4 flex-1 ${colIdx === 0 ? "max-w-[180px]" : ""}`}
                            />
                        ))}
                    </div>
                ))}
            </div>
        </div>
    )
}

export function CardGridSkeleton({ count = 6 }: { count?: number }) {
    return (
        <div
            className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4"
            aria-busy="true"
            aria-label="Memuat kartu"
        >
            {Array.from({ length: count }).map((_, idx) => (
                <div
                    key={idx}
                    className="bg-white rounded-[14px] border border-[var(--border-subtle)] p-5 space-y-4"
                >
                    <div className="flex items-center justify-between">
                        <Skeleton className="h-5 w-24" />
                        <Skeleton className="h-6 w-20 rounded-full" />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <Skeleton className="h-12 w-full rounded-xl" />
                        <Skeleton className="h-12 w-full rounded-xl" />
                    </div>
                    <Skeleton className="h-9 w-full rounded-lg" />
                </div>
            ))}
        </div>
    )
}
