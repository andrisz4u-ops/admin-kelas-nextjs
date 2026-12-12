"use client"

import React, { useId, useRef } from "react"
import { useDialogA11y } from "@/lib/useDialogA11y"

export interface ModalProps {
    isOpen: boolean
    onClose: () => void
    title?: React.ReactNode
    description?: React.ReactNode
    children: React.ReactNode
    maxWidth?: "sm" | "md" | "lg" | "xl" | "2xl" | "4xl"
    showCloseButton?: boolean
}

export function Modal({
    isOpen,
    onClose,
    title,
    description,
    children,
    maxWidth = "lg",
    showCloseButton = true,
}: ModalProps) {
    const dialogRef = useRef<HTMLDivElement>(null)
    const titleId = useId()
    const descId = useId()

    useDialogA11y(isOpen, dialogRef, onClose)

    if (!isOpen) return null

    const maxWidthStyles = {
        sm: "max-w-sm",
        md: "max-w-md",
        lg: "max-w-lg",
        xl: "max-w-xl",
        "2xl": "max-w-2xl",
        "4xl": "max-w-4xl",
    }

    return (
        <div
            className="fixed inset-0 z-[70] flex items-center justify-center p-4 sm:p-6 overflow-y-auto"
            role="dialog"
            aria-modal="true"
            aria-labelledby={title ? titleId : undefined}
            aria-describedby={description ? descId : undefined}
        >
            {/* Backdrop */}
            <div
                className="fixed inset-0 bg-slate-900/45 backdrop-blur-[2px] transition-opacity"
                onClick={onClose}
                aria-hidden="true"
            />

            {/* Modal Dialog Content */}
            <div
                ref={dialogRef}
                tabIndex={-1}
                className={`relative w-full ${maxWidthStyles[maxWidth]} bg-white rounded-2xl border border-[var(--border-subtle)] shadow-[var(--shadow-modal)] z-10 overflow-hidden my-auto focus:outline-none`}
            >
                {(title || showCloseButton) && (
                    <div className="flex items-start justify-between gap-4 px-5 sm:px-6 py-4 border-b border-[var(--border-subtle)] bg-slate-50/60">
                        <div className="min-w-0">
                            {title && (
                                <h3 id={titleId} className="font-display text-lg font-bold text-[var(--ink-primary)] tracking-tight">
                                    {title}
                                </h3>
                            )}
                            {description && (
                                <p id={descId} className="text-xs text-[var(--ink-muted)] mt-0.5 leading-relaxed">
                                    {description}
                                </p>
                            )}
                        </div>
                        {showCloseButton && (
                            <button
                                type="button"
                                onClick={onClose}
                                aria-label="Tutup dialog"
                                className="min-w-[40px] min-h-[40px] sm:min-w-[34px] sm:min-h-[34px] inline-flex items-center justify-center -mr-1.5 -mt-1 text-slate-500 hover:text-[var(--ink-primary)] hover:bg-slate-200/70 rounded-lg transition-colors cursor-pointer shrink-0"
                            >
                                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                                </svg>
                            </button>
                        )}
                    </div>
                )}
                <div className="p-5 sm:p-6 max-h-[82vh] overflow-y-auto">{children}</div>
            </div>
        </div>
    )
}
