import React from "react"

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
    variant?: "primary" | "secondary" | "danger" | "outline" | "ghost" | "success"
    size?: "sm" | "md" | "lg"
    loading?: boolean
    icon?: React.ReactNode
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
    (
        {
            children,
            className = "",
            variant = "primary",
            size = "md",
            loading = false,
            disabled,
            icon,
            type = "button",
            ...props
        },
        ref
    ) => {
        const baseStyles =
            "inline-flex items-center justify-center font-semibold rounded-[10px] transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 disabled:opacity-50 disabled:cursor-not-allowed select-none active:scale-[0.985] cursor-pointer"

        const variantStyles: Record<NonNullable<ButtonProps["variant"]>, string> = {
            primary:
                "bg-[var(--brand-primary)] text-white hover:bg-[var(--brand-primary-hover)] focus-visible:ring-[var(--brand-primary)] shadow-xs",
            secondary:
                "bg-[var(--brand-soft)] text-[var(--brand-primary)] hover:bg-[#dceaf3] focus-visible:ring-[var(--brand-primary)] border border-[#cfe0ec]",
            danger:
                "bg-rose-600 text-white hover:bg-rose-700 focus-visible:ring-rose-500 shadow-xs",
            success:
                "bg-teal-700 text-white hover:bg-teal-800 focus-visible:ring-teal-600 shadow-xs",
            outline:
                "border border-[var(--border-strong)] bg-white text-[var(--ink-secondary)] hover:bg-slate-50 hover:text-[var(--ink-primary)] hover:border-slate-400 focus-visible:ring-[var(--brand-primary)] shadow-2xs",
            ghost:
                "text-[var(--ink-muted)] hover:bg-slate-100 hover:text-[var(--ink-primary)] focus-visible:ring-slate-400",
        }

        const sizeStyles: Record<NonNullable<ButtonProps["size"]>, string> = {
            sm: "text-xs px-3 py-1.5 gap-1.5 min-h-[32px]",
            md: "text-sm px-4 py-2 gap-2 min-h-[38px]",
            lg: "text-sm px-5 py-2.5 gap-2.5 min-h-[44px]",
        }

        return (
            <button
                ref={ref}
                type={type}
                disabled={disabled || loading}
                className={`${baseStyles} ${variantStyles[variant]} ${sizeStyles[size]} ${className}`}
                {...props}
            >
                {loading ? (
                    <svg
                        className="animate-spin -ml-0.5 h-4 w-4 text-current shrink-0"
                        fill="none"
                        viewBox="0 0 24 24"
                        aria-hidden="true"
                    >
                        <circle
                            className="opacity-25"
                            cx="12"
                            cy="12"
                            r="10"
                            stroke="currentColor"
                            strokeWidth="4"
                        />
                        <path
                            className="opacity-75"
                            fill="currentColor"
                            d="M4 12a8 8 0 018-8v8H4z"
                        />
                    </svg>
                ) : icon ? (
                    <span className="shrink-0 inline-flex items-center">{icon}</span>
                ) : null}
                {children}
            </button>
        )
    }
)

Button.displayName = "Button"
