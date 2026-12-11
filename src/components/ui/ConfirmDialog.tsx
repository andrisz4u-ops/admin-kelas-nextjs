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
            ? "bg-red-600 hover:bg-red-700 text-white"
            : variant === "warning"
                ? "bg-amber-600 hover:bg-amber-700 text-white"
                : "bg-black hover:bg-gray-800 text-white"

    return (
        <div
            className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-dialog-title"
            onClick={() => {
                if (!loading) onCancel()
            }}
        >
            <div
                className="bg-white border border-[var(--border)] rounded-xl shadow-2xl w-full max-w-md overflow-hidden"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="p-5 space-y-2">
                    <h3 id="confirm-dialog-title" className="text-base font-bold text-gray-900">
                        {title}
                    </h3>
                    <p className="text-sm text-gray-600 whitespace-pre-line leading-relaxed">{message}</p>
                </div>
                <div className="px-5 py-3.5 bg-gray-50 border-t border-[var(--border)] flex justify-end gap-2.5">
                    <button
                        type="button"
                        disabled={loading}
                        onClick={onCancel}
                        className="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-100 disabled:opacity-50"
                    >
                        {cancelLabel}
                    </button>
                    <button
                        type="button"
                        disabled={loading}
                        onClick={onConfirm}
                        className={`px-4 py-2 text-sm font-semibold rounded-lg transition-colors disabled:opacity-50 ${confirmBtnClass}`}
                    >
                        {loading ? "Memproses..." : confirmLabel}
                    </button>
                </div>
            </div>
        </div>
    )
}
