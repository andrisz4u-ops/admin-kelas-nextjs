import React from "react"

export interface SectionCardProps extends Omit<React.HTMLAttributes<HTMLElement>, "title"> {
    title?: React.ReactNode
    description?: React.ReactNode
    icon?: React.ReactNode
    actions?: React.ReactNode
    footer?: React.ReactNode
    noPadding?: boolean
}

export function SectionCard({
    title,
    description,
    icon,
    actions,
    footer,
    noPadding = false,
    children,
    className = "",
    ...props
}: SectionCardProps) {
    const hasHeader = Boolean(title || description || actions)

    return (
        <section
            className={`bg-white rounded-[14px] border border-[var(--border-subtle)] shadow-[var(--shadow-card)] overflow-hidden ${className}`}
            {...props}
        >
            {hasHeader && (
                <div className="px-5 py-4 border-b border-[var(--border-subtle)] bg-slate-50/70 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-start gap-3 min-w-0">
                        {icon && (
                            <div className="w-9 h-9 rounded-[10px] bg-[var(--brand-soft)] border border-[#cfe0ec] text-[var(--brand-primary)] flex items-center justify-center shrink-0 mt-0.5">
                                {icon}
                            </div>
                        )}
                        <div className="min-w-0">
                            {title && (
                                <h2 className="font-display text-base font-bold text-[var(--ink-primary)] tracking-tight leading-snug">
                                    {title}
                                </h2>
                            )}
                            {description && (
                                <p className="text-xs text-[var(--ink-muted)] mt-0.5 leading-relaxed">
                                    {description}
                                </p>
                            )}
                        </div>
                    </div>
                    {actions && (
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                            {actions}
                        </div>
                    )}
                </div>
            )}
            <div className={noPadding ? "" : "p-5"}>{children}</div>
            {footer && (
                <div className="px-5 py-3.5 bg-slate-50/80 border-t border-[var(--border-subtle)]">
                    {footer}
                </div>
            )}
        </section>
    )
}
