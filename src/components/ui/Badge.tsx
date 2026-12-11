import React from "react"

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
    variant?: "default" | "success" | "warning" | "danger" | "info" | "purple" | "brand"
    size?: "sm" | "md"
    dot?: boolean
}

export function Badge({
    children,
    className = "",
    variant = "default",
    size = "sm",
    dot = false,
    ...props
}: BadgeProps) {
    const variantStyles: Record<NonNullable<BadgeProps["variant"]>, string> = {
        default: "bg-slate-100 text-slate-700 border-slate-200/90",
        brand: "bg-[var(--brand-soft)] text-[var(--brand-primary)] border-[#c9ddea]",
        success: "bg-teal-50 text-teal-800 border-teal-200/90",
        warning: "bg-amber-50 text-amber-800 border-amber-200/90",
        danger: "bg-rose-50 text-rose-700 border-rose-200/90",
        info: "bg-sky-50 text-sky-800 border-sky-200/90",
        purple: "bg-violet-50 text-violet-700 border-violet-200/90",
    }

    const dotStyles: Record<NonNullable<BadgeProps["variant"]>, string> = {
        default: "bg-slate-500",
        brand: "bg-[var(--brand-primary)]",
        success: "bg-teal-600",
        warning: "bg-amber-500",
        danger: "bg-rose-600",
        info: "bg-sky-600",
        purple: "bg-violet-600",
    }

    const sizeStyles: Record<NonNullable<BadgeProps["size"]>, string> = {
        sm: "px-2.5 py-0.5 text-xs font-semibold",
        md: "px-3 py-1 text-xs font-semibold",
    }

    return (
        <span
            className={`inline-flex items-center gap-1.5 rounded-full border leading-tight whitespace-nowrap ${variantStyles[variant]} ${sizeStyles[size]} ${className}`}
            {...props}
        >
            {dot && <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotStyles[variant]}`} aria-hidden="true" />}
            {children}
        </span>
    )
}
