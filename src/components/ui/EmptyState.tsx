import React from "react"

export interface EmptyStateProps {
    icon?: React.ReactNode
    title: string
    description?: string
    action?: React.ReactNode
    compact?: boolean
    className?: string
}

export function EmptyState({
    icon,
    title,
    description,
    action,
    compact = false,
    className = "",
}: EmptyStateProps) {
    return (
        <div
            className={`flex flex-col items-center justify-center text-center ${
                compact ? "py-8 px-4" : "py-14 px-6"
            } ${className}`}
        >
            <div className="w-12 h-12 rounded-2xl bg-[var(--brand-soft)] border border-[#cfe0ec] text-[var(--brand-primary)] flex items-center justify-center mb-3.5">
                {icon || (
                    <svg
                        className="w-6 h-6"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        strokeWidth={1.75}
                        aria-hidden="true"
                    >
                        <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            d="M20 13V6a2 2 0 00-2-2H6a2 2 0 00-2 2v7m16 0v5a2 2 0 01-2 2H6a2 2 0 01-2-2v-5m16 0h-2.586a1 1 0 00-.707.293l-2.414 2.414a1 1 0 01-.707.293h-3.172a1 1 0 01-.707-.293l-2.414-2.414A1 1 0 006.586 13H4"
                        />
                    </svg>
                )}
            </div>
            <h3 className="font-display text-base font-bold text-[var(--ink-primary)]">
                {title}
            </h3>
            {description && (
                <p className="text-sm text-[var(--ink-muted)] mt-1 max-w-sm leading-relaxed">
                    {description}
                </p>
            )}
            {action && <div className="mt-4">{action}</div>}
        </div>
    )
}
