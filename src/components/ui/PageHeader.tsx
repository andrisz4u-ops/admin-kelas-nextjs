import React from "react"

export interface PageHeaderProps {
    title: React.ReactNode
    description?: React.ReactNode
    eyebrow?: string
    badge?: React.ReactNode
    actions?: React.ReactNode
    className?: string
}

export function PageHeader({
    title,
    description,
    eyebrow,
    badge,
    actions,
    className = "",
}: PageHeaderProps) {
    return (
        <header
            className={`flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between pb-1 ${className}`}
        >
            <div className="min-w-0 pl-3.5 ledger-rail">
                {(eyebrow || badge) && (
                    <div className="flex flex-wrap items-center gap-2 mb-1">
                        {eyebrow && (
                            <span className="text-[11px] font-bold uppercase tracking-[0.08em] text-[var(--brand-primary)]">
                                {eyebrow}
                            </span>
                        )}
                        {badge}
                    </div>
                )}
                <h1 className="font-display text-2xl sm:text-[28px] font-bold tracking-tight text-[var(--ink-primary)] leading-tight">
                    {title}
                </h1>
                {description && (
                    <p className="text-sm text-[var(--ink-muted)] mt-1 leading-relaxed">
                        {description}
                    </p>
                )}
            </div>
            {actions && (
                <div className="flex flex-wrap items-center gap-2 sm:justify-end shrink-0">
                    {actions}
                </div>
            )}
        </header>
    )
}
