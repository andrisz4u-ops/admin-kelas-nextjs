"use client"

import React, { useEffect } from "react"
import Link from "next/link"
import { Button } from "@/components/ui"

export default function DashboardError({
    error,
    reset,
}: {
    error: Error & { digest?: string }
    reset: () => void
}) {
    useEffect(() => {
        console.error("[DashboardError]", error)
    }, [error])

    return (
        <div className="min-h-[60vh] flex items-center justify-center p-4">
            <div className="surface-card w-full max-w-md p-7 text-center space-y-4">
                <div className="w-12 h-12 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 flex items-center justify-center mx-auto">
                    <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
                    </svg>
                </div>
                <div className="space-y-1.5">
                    <h2 className="font-display text-lg font-bold text-[var(--ink-primary)]">
                        Halaman Gagal Dimuat
                    </h2>
                    <p className="text-sm text-[var(--ink-muted)] leading-relaxed">
                        Terjadi gangguan saat memuat modul ini. Coba ulangi atau kembali ke halaman utama dashboard.
                    </p>
                    {error?.digest && (
                        <p className="text-xs font-mono text-[var(--ink-subtle)] pt-1">
                            Referensi: {error.digest}
                        </p>
                    )}
                </div>
                <div className="flex items-center justify-center gap-2.5 pt-1">
                    <Button variant="primary" onClick={() => reset()}>
                        Muat Ulang Modul
                    </Button>
                    <Link
                        href="/dashboard"
                        className="inline-flex items-center justify-center px-4 h-[38px] rounded-[10px] text-sm font-semibold text-[var(--ink-secondary)] bg-white border border-[var(--border-strong)] hover:bg-slate-50 transition-colors"
                    >
                        Kembali ke Beranda
                    </Link>
                </div>
            </div>
        </div>
    )
}
