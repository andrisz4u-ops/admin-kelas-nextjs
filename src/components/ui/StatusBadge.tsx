import React from "react"

export type StatusTone = "neutral" | "brand" | "success" | "warning" | "danger" | "info" | "purple"

export interface StatusBadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
    tone?: StatusTone
    dot?: boolean
    size?: "xs" | "sm" | "md"
}

const toneClasses: Record<StatusTone, string> = {
    neutral: "bg-slate-100 text-slate-700 border-slate-200/90",
    brand: "bg-[var(--brand-soft)] text-[var(--brand-primary)] border-[#c9ddea]",
    success: "bg-teal-50 text-teal-800 border-teal-200/90",
    warning: "bg-amber-50 text-amber-800 border-amber-200/90",
    danger: "bg-rose-50 text-rose-700 border-rose-200/90",
    info: "bg-sky-50 text-sky-800 border-sky-200/90",
    purple: "bg-violet-50 text-violet-700 border-violet-200/90",
}

const dotClasses: Record<StatusTone, string> = {
    neutral: "bg-slate-400",
    brand: "bg-[var(--brand-primary)]",
    success: "bg-teal-600",
    warning: "bg-amber-500",
    danger: "bg-rose-600",
    info: "bg-sky-600",
    purple: "bg-violet-600",
}

const sizeClasses: Record<NonNullable<StatusBadgeProps["size"]>, string> = {
    xs: "px-2 py-0.5 text-[11px] font-semibold",
    sm: "px-2.5 py-0.5 text-xs font-semibold",
    md: "px-3 py-1 text-xs font-semibold",
}

export function StatusBadge({
    children,
    tone = "neutral",
    dot = false,
    size = "sm",
    className = "",
    ...props
}: StatusBadgeProps) {
    return (
        <span
            className={`inline-flex items-center gap-1.5 rounded-full border leading-tight whitespace-nowrap tabular-nums ${toneClasses[tone]} ${sizeClasses[size]} ${className}`}
            {...props}
        >
            {dot && (
                <span
                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotClasses[tone]}`}
                    aria-hidden="true"
                />
            )}
            {children}
        </span>
    )
}
