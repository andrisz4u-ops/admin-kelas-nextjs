"use client"

import React, { useId, useRef } from "react"
import { useDialogA11y } from "@/lib/useDialogA11y"
import { Button } from "./Button"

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
    const dialogRef = useRef<HTMLDivElement>(null)
    const titleId = useId()
    const messageId = useId()

    useDialogA11y(open, dialogRef, onCancel, loading)

    if (!open) return null

    const iconWrapClass =
        variant === "danger"
            ? "bg-rose-50 text-rose-700 border-rose-200"
            : variant === "warning"
                ? "bg-amber-50 text-amber-800 border-amber-200"
                : "bg-[var(--brand-soft)] text-[var(--brand-primary)] border-[var(--brand-border)]"

    return (
        <div
            className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/45 backdrop-blur-[2px] p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            aria-describedby={messageId}
            onClick={() => {
                if (!loading) onCancel()
            }}
        >
            <div
                ref={dialogRef}
                tabIndex={-1}
                className="bg-white border border-[var(--border-subtle)] rounded-2xl shadow-[var(--shadow-modal)] w-full max-w-md overflow-hidden focus:outline-none"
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
                        <h3 id={titleId} className="font-display text-base font-bold text-[var(--ink-primary)]">
                            {title}
                        </h3>
                        <p id={messageId} className="text-sm text-[var(--ink-muted)] whitespace-pre-line leading-relaxed">
                            {message}
                        </p>
                    </div>
                </div>
                <div className="px-6 py-3.5 bg-slate-50 border-t border-[var(--border-subtle)] flex justify-end gap-2.5">
                    <Button
                        variant="outline"
                        disabled={loading}
                        onClick={onCancel}
                    >
                        {cancelLabel}
                    </Button>
                    <Button
                        variant={variant === "danger" ? "danger" : "primary"}
                        loading={loading}
                        onClick={onConfirm}
                        className={variant === "warning" ? "!bg-amber-700 hover:!bg-amber-800 !text-white" : undefined}
                    >
                        {confirmLabel}
                    </Button>
                </div>
            </div>
        </div>
    )
}
