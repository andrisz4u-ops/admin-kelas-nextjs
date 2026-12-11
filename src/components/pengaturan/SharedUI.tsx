import React from "react"

export function Chevron({ open }: { open: boolean }) {
    return (
        <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={`transition-transform duration-200 text-[var(--ink-subtle)] ${open ? "rotate-180" : ""}`}
        >
            <path d="M6 9l6 6 6-6" />
        </svg>
    )
}

export function Field({
    label,
    value,
    onChange,
    type = "text",
    placeholder,
    hint,
    disabled = false,
    mono = false,
}: {
    label: string
    value: string
    onChange: (v: string) => void
    type?: string
    placeholder?: string
    hint?: string
    disabled?: boolean
    mono?: boolean
}) {
    const inputId = React.useId()
    return (
        <div>
            <label htmlFor={inputId} className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                {label}
            </label>
            <input
                id={inputId}
                type={type}
                value={value || ""}
                disabled={disabled}
                onChange={(e) => onChange(e.target.value)}
                className={`input-field ${mono ? "font-mono tabular-nums" : ""}`}
                placeholder={placeholder ?? (type === "password" ? "••••••••" : "")}
            />
            {hint && <p className="text-[11px] text-[var(--ink-muted)] mt-1">{hint}</p>}
        </div>
    )
}
