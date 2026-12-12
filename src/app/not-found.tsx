import Link from "next/link"

export default function NotFound() {
    return (
        <div className="min-h-screen bg-[var(--surface-canvas)] flex items-center justify-center p-6">
            <div className="surface-card w-full max-w-md p-8 text-center space-y-4">
                <div className="inline-flex items-center justify-center px-3 py-1 rounded-full bg-[var(--brand-soft)] text-[var(--brand-primary)] border border-[var(--brand-border)] font-mono text-xs font-bold">
                    404
                </div>
                <div className="space-y-1.5">
                    <h1 className="font-display text-xl font-bold text-[var(--ink-primary)]">
                        Halaman Tidak Ditemukan
                    </h1>
                    <p className="text-sm text-[var(--ink-muted)] leading-relaxed">
                        Tautan yang Anda buka tidak tersedia atau sudah dipindahkan.
                    </p>
                </div>
                <div className="pt-2 flex items-center justify-center gap-2.5">
                    <Link
                        href="/dashboard"
                        className="inline-flex items-center justify-center px-4 py-2.5 rounded-[10px] text-sm font-semibold text-white bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] transition-colors"
                    >
                        Buka Dashboard
                    </Link>
                    <Link
                        href="/login"
                        className="inline-flex items-center justify-center px-4 py-2.5 rounded-[10px] text-sm font-semibold text-[var(--ink-secondary)] bg-white border border-[var(--border-strong)] hover:bg-slate-50 transition-colors"
                    >
                        Halaman Masuk
                    </Link>
                </div>
            </div>
        </div>
    )
}
