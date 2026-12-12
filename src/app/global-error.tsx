"use client"

import React, { useEffect } from "react"

export default function GlobalError({
    error,
    reset,
}: {
    error: Error & { digest?: string }
    reset: () => void
}) {
    useEffect(() => {
        console.error("[GlobalError]", error)
    }, [error])

    return (
        <html lang="id">
            <body className="min-h-screen bg-[#f4f6f9] text-[#0f172a] flex items-center justify-center p-6 font-sans antialiased">
                <div className="w-full max-w-md bg-white border border-[#e2e8f0] rounded-2xl shadow-lg p-7 text-center space-y-4">
                    <div className="w-12 h-12 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 flex items-center justify-center mx-auto">
                        <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z" />
                        </svg>
                    </div>
                    <div className="space-y-1.5">
                        <h1 className="text-lg font-bold text-slate-900">Terjadi Kesalahan Aplikasi</h1>
                        <p className="text-sm text-slate-600 leading-relaxed">
                            Sistem mengalami gangguan tak terduga. Data Anda tetap aman; silakan muat ulang tampilan ini.
                        </p>
                        {error?.digest && (
                            <p className="text-xs font-mono text-slate-500 pt-1">Kode: {error.digest}</p>
                        )}
                    </div>
                    <div className="flex items-center justify-center gap-2.5 pt-2">
                        <button
                            type="button"
                            onClick={() => reset()}
                            className="px-4 py-2.5 rounded-[10px] text-sm font-semibold text-white bg-[#1b4965] hover:bg-[#14384e] transition-colors cursor-pointer"
                        >
                            Coba Muat Ulang
                        </button>
                        <a
                            href="/dashboard"
                            className="px-4 py-2.5 rounded-[10px] text-sm font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 transition-colors"
                        >
                            Ke Beranda
                        </a>
                    </div>
                </div>
            </body>
        </html>
    )
}
