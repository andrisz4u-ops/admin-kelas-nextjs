"use client"

import { useState, useEffect } from "react"
import { signIn } from "next-auth/react"
import toast from "react-hot-toast"

export const dynamic = 'force-dynamic'

export default function LoginPage() {
    const [loading, setLoading] = useState(false)
    const [username, setUsername] = useState("")
    const [password, setPassword] = useState("")
    const [namaSekolah, setNamaSekolah] = useState("SDN 2 Nangerang")
    const [logoSekolahUrl, setLogoSekolahUrl] = useState("/logo-sekolah.png")
    const [tahunAjaran, setTahunAjaran] = useState("")

    useEffect(() => {
        fetch("/api/settings/school")
            .then(res => res.json())
            .then(data => {
                if (data?.tahunAjaran) setTahunAjaran(data.tahunAjaran)
                if (data?.namaSekolah) setNamaSekolah(data.namaSekolah)
                if (data?.logoSekolahUrl) setLogoSekolahUrl(data.logoSekolahUrl)
            })
            .catch(() => {})
    }, [])

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault()
        setLoading(true)

        try {
            const res = await signIn("credentials", {
                username,
                password,
                redirect: false,
            })

            if (res?.error) {
                const msg =
                    res.error === "CredentialsSignin"
                        ? "Username atau password salah"
                        : res.error
                toast.error(msg)
            } else {
                toast.success("Berhasil masuk!")
                let targetUrl = "/dashboard"
                if (typeof window !== "undefined") {
                    const params = new URLSearchParams(window.location.search)
                    const cb = params.get("callbackUrl")
                    // Only allow strict relative single-slash paths (blocks //evil.com and /\evil.com)
                    if (cb && /^\/[^/\\]/.test(cb)) {
                        targetUrl = cb
                    }
                }
                window.location.href = targetUrl
            }
        } catch {
            toast.error("Terjadi kesalahan, coba lagi")
        } finally {
            setLoading(false)
        }
    }

    return (
        <div className="min-h-screen bg-gray-50 flex flex-col justify-center items-center p-4">
            <div className="w-full max-w-md">
                {/* Logo & Header */}
                <div className="text-center mb-8">
                    <div className="inline-flex items-center justify-center w-20 h-20 rounded-2xl bg-white p-2.5 mb-4 shadow-md border border-gray-100">
                        <img
                            src={logoSekolahUrl}
                            alt={`Logo ${namaSekolah}`}
                            className="w-full h-full object-contain"
                        />
                    </div>
                    <h1 className="text-2xl font-bold text-gray-900 tracking-tight">Sistem Informasi Kelas</h1>
                    <p className="text-sm text-gray-500 mt-1">{namaSekolah} &bull; Masuk untuk mengelola data</p>
                </div>

                {/* Form Card */}
                <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-8">
                    <form onSubmit={handleSubmit} className="space-y-5">
                        <div>
                            <label className="block text-sm font-semibold text-gray-700 mb-2">
                                Username
                            </label>
                            <input
                                type="text"
                                value={username}
                                onChange={(e) => setUsername(e.target.value)}
                                placeholder="Masukkan username"
                                required
                                className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-black focus:border-transparent transition-all text-sm"
                            />
                        </div>

                        <div>
                            <label className="block text-sm font-semibold text-gray-700 mb-2">
                                Password
                            </label>
                            <input
                                type="password"
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                placeholder="••••••••"
                                required
                                className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-black focus:border-transparent transition-all text-sm"
                            />
                        </div>

                        <button
                            type="submit"
                            disabled={loading}
                            className="w-full py-3.5 px-4 bg-black text-white font-semibold rounded-xl hover:bg-gray-800 focus:outline-none focus:ring-2 focus:ring-black focus:ring-offset-2 transition-all disabled:opacity-50 text-sm shadow-md"
                        >
                            {loading ? (
                                <span className="inline-flex items-center gap-2">
                                    <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                                    Memproses...
                                </span>
                            ) : (
                                "Masuk"
                            )}
                        </button>
                    </form>
                </div>

                {/* Footer */}
                {tahunAjaran && (
                    <p className="text-center text-gray-400 text-sm mt-6">
                        Tahun Ajaran {tahunAjaran}
                    </p>
                )}
            </div>
        </div>
    )
}
