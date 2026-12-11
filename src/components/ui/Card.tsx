import React from "react"

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
    hover?: boolean
}

export function Card({ children, className = "", hover = false, ...props }: CardProps) {
    return (
        <div
            className={`bg-white rounded-[14px] border border-[var(--border-subtle)] shadow-[var(--shadow-card)] ${
                hover
                    ? "transition-all duration-150 hover:shadow-[var(--shadow-card-hover)] hover:border-[var(--border-strong)] hover:-translate-y-0.5"
                    : ""
            } ${className}`}
            {...props}
        >
            {children}
        </div>
    )
}

export function CardHeader({ children, className = "", ...props }: React.HTMLAttributes<HTMLDivElement>) {
    return (
        <div
            className={`px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3 ${className}`}
            {...props}
        >
            {children}
        </div>
    )
}

export function CardContent({ children, className = "", ...props }: React.HTMLAttributes<HTMLDivElement>) {
    return (
        <div className={`p-5 ${className}`} {...props}>
            {children}
        </div>
    )
}

export function CardFooter({ children, className = "", ...props }: React.HTMLAttributes<HTMLDivElement>) {
    return (
        <div
            className={`px-5 py-3.5 bg-slate-50/80 border-t border-[var(--border-subtle)] rounded-b-[14px] ${className}`}
            {...props}
        >
            {children}
        </div>
    )
}
