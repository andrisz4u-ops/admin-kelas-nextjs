import React from "react"
import Link from "next/link"

export type StatCardTone = "brand" | "success" | "warning" | "danger" | "info" | "purple" | "neutral"

export interface StatCardProps {
    label: string
    value: string | number
    hint?: string
    icon?: React.ReactNode
    tone?: StatCardTone
    badge?: React.ReactNode
    href?: string
    className?: string
}

const toneStyles: Record<
    StatCardTone,
    { iconBg: string; iconText: string; topBar: string; valueText: string }
> = {
    brand: {
        iconBg: "bg-[var(--brand-soft)] border-[#cfe0ec]",
        iconText: "text-[var(--brand-primary)]",
        topBar: "bg-[var(--brand-primary)]",
        valueText: "text-[var(--ink-primary)]",
    },
    success: {
        iconBg: "bg-teal-50 border-teal-200/80",
        iconText: "text-teal-700",
        topBar: "bg-teal-600",
        valueText: "text-[var(--ink-primary)]",
    },
    warning: {
        iconBg: "bg-amber-50 border-amber-200/80",
        iconText: "text-amber-700",
        topBar: "bg-amber-500",
        valueText: "text-[var(--ink-primary)]",
    },
    danger: {
        iconBg: "bg-rose-50 border-rose-200/80",
        iconText: "text-rose-600",
        topBar: "bg-rose-600",
        valueText: "text-[var(--ink-primary)]",
    },
    info: {
        iconBg: "bg-sky-50 border-sky-200/80",
        iconText: "text-sky-700",
        topBar: "bg-sky-600",
        valueText: "text-[var(--ink-primary)]",
    },
    purple: {
        iconBg: "bg-violet-50 border-violet-200/80",
        iconText: "text-violet-700",
        topBar: "bg-violet-600",
        valueText: "text-[var(--ink-primary)]",
    },
    neutral: {
        iconBg: "bg-slate-100 border-slate-200",
        iconText: "text-slate-700",
        topBar: "bg-slate-400",
        valueText: "text-[var(--ink-primary)]",
    },
}

export function StatCard({
    label,
    value,
    hint,
    icon,
    tone = "brand",
    badge,
    href,
    className = "",
}: StatCardProps) {
    const styles = toneStyles[tone]

    const content = (
        <div
            className={`relative overflow-hidden bg-white rounded-[14px] border border-[var(--border-subtle)] shadow-[var(--shadow-card)] p-4 sm:p-5 h-full flex flex-col justify-between ${
                href
                    ? "transition-all duration-150 hover:shadow-[var(--shadow-card-hover)] hover:border-[var(--border-strong)] hover:-translate-y-0.5 group"
                    : ""
            } ${className}`}
        >
            <div className={`absolute inset-x-0 top-0 h-[3px] ${styles.topBar} opacity-85`} aria-hidden="true" />
            <div className="flex items-start justify-between gap-3">
                <p className="text-xs font-semibold text-[var(--ink-muted)] leading-snug">
                    {label}
                </p>
                {icon && (
                    <div
                        className={`w-9 h-9 rounded-[10px] border flex items-center justify-center shrink-0 ${styles.iconBg} ${styles.iconText}`}
                    >
                        {icon}
                    </div>
                )}
            </div>
            <div className="mt-3 flex items-baseline justify-between gap-2">
                <p
                    className={`font-display text-2xl sm:text-[30px] font-bold tracking-tight tabular-nums leading-none ${styles.valueText}`}
                >
                    {value}
                </p>
                {badge}
            </div>
            {hint && (
                <p className="text-xs text-[var(--ink-subtle)] mt-2 truncate">
                    {hint}
                </p>
            )}
        </div>
    )

    if (href) {
        return (
            <Link href={href} className="block h-full focus-visible:rounded-[14px]">
                {content}
            </Link>
        )
    }

    return content
}
