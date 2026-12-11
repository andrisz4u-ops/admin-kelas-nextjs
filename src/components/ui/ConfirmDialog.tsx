"use client"

import React, { useEffect } from "react"

export interface ConfirmDialogProps {
    open: boolean
    title: string
    message: string
    confirmLabel?: string
    cancelLabel?: string
    variant?: "danger" | "warning" | "default"
    loading?: boolean
    onConfirm: () => void
    onCancel: () => void
}

export function ConfirmDialog({
    open,
    title,
    message,
    confirmLabel = "Ya, Lanjutkan",
    cancelLabel = "Batal",
    variant = "danger",
    loading = false,
    onConfirm,
    onCancel,
}: ConfirmDialogProps) {
    useEffect(() => {
        if (!open) return
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape" && !loading) onCancel()
        }
        window.addEventListener("keydown", onKeyDown)
        return () => window.removeEventListener("keydown", onKeyDown)
    }, [open, loading, onCancel])

    if (!open) return null

    const confirmBtnClass =
        variant === "danger"
            ? "bg-rose-600 hover:bg-rose-700 text-white focus-visible:ring-rose-500"
            : variant === "warning"
                ? "bg-amber-600 hover:bg-amber-700 text-white focus-visible:ring-amber-500"
                : "bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white focus-visible:ring-[var(--brand-primary)]"

    const iconWrapClass =
        variant === "danger"
            ? "bg-rose-50 text-rose-600 border-rose-200"
            : variant === "warning"
                ? "bg-amber-50 text-amber-700 border-amber-200"
                : "bg-[var(--brand-soft)] text-[var(--brand-primary)] border-[#c9ddea]"

    return (
        <div
            className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/45 backdrop-blur-[2px] p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-dialog-title"
            onClick={() => {
                if (!loading) onCancel()
            }}
        >
            <div
                className="bg-white border border-[var(--border-subtle)] rounded-2xl shadow-[var(--shadow-modal)] w-full max-w-md overflow-hidden"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="p-6 flex items-start gap-4">
                    <div className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${iconWrapClass}`}>
                        {variant === "danger" ? (
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
                            </svg>
                        ) : variant === "warning" ? (
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                            </svg>
                        ) : (
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                            </svg>
                        )}
                    </div>
                    <div className="space-y-1.5 min-w-0">
                        <h3 id="confirm-dialog-title" className="font-display text-base font-bold text-[var(--ink-primary)]">
                            {title}
                        </h3>
                        <p className="text-sm text-[var(--ink-muted)] whitespace-pre-line leading-relaxed">
                            {message}
                        </p>
                    </div>
                </div>
                <div className="px-6 py-3.5 bg-slate-50 border-t border-[var(--border-subtle)] flex justify-end gap-2.5">
                    <button
                        type="button"
                        disabled={loading}
                        onClick={onCancel}
                        className="px-4 py-2 text-sm font-semibold text-[var(--ink-secondary)] bg-white border border-[var(--border-strong)] rounded-[10px] hover:bg-slate-100 disabled:opacity-50 transition-colors cursor-pointer"
                    >
                        {cancelLabel}
                    </button>
                    <button
                        type="button"
                        disabled={loading}
                        onClick={onConfirm}
                        className={`px-4 py-2 text-sm font-semibold rounded-[10px] transition-colors disabled:opacity-50 cursor-pointer ${confirmBtnClass}`}
                    >
                        {loading ? "Memproses..." : confirmLabel}
                    </button>
                </div>
            </div>
        </div>
    )
}
