"use client"

import React, { useState, useRef } from "react"
import toast from "react-hot-toast"
import { MyAccount } from "./types"
import { Field } from "./SharedUI"
import { useUnsavedChanges } from "@/lib/useUnsavedChanges"
import { SectionCard, Button, StatusBadge, ConfirmDialog } from "@/components/ui"

interface MyAccountSectionProps {
    myAccount: MyAccount
    setMyAccount: React.Dispatch<React.SetStateAction<MyAccount>>
    isAdmin: boolean
    updateSession: (data?: Record<string, unknown>) => Promise<unknown>
}

function compressImage(file: File, maxWidth = 400, maxHeight = 400, quality = 0.8): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = (e) => {
            const img = new Image()
            img.onload = () => {
                let width = img.width
                let height = img.height

                if (width > height) {
                    if (width > maxWidth) {
                        height = Math.round((height * maxWidth) / width)
                        width = maxWidth
                    }
                } else {
                    if (height > maxHeight) {
                        width = Math.round((width * maxHeight) / height)
                        height = maxHeight
                    }
                }

                const canvas = document.createElement("canvas")
                canvas.width = width
                canvas.height = height
                const ctx = canvas.getContext("2d")
                if (!ctx) {
                    resolve(e.target?.result as string)
                    return
                }

                ctx.drawImage(img, 0, 0, width, height)
                const dataUrl = canvas.toDataURL("image/jpeg", quality)
                resolve(dataUrl)
            }
            img.onerror = () => reject(new Error("Gagal membaca berkas gambar"))
            img.src = e.target?.result as string
        }
        reader.onerror = () => reject(new Error("Gagal memproses berkas"))
        reader.readAsDataURL(file)
    })
}

function EyeIcon({ visible }: { visible: boolean }) {
    return visible ? (
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M3.98 8.223A10.477 10.477 0 001.934 12C3.226 16.338 7.244 19.5 12 19.5c.993 0 1.953-.138 2.863-.395M6.228 6.228A10.45 10.45 0 0112 4.5c4.756 0 8.773 3.162 10.065 7.498a10.523 10.523 0 01-4.293 5.774M6.228 6.228L3 3m3.228 3.228l3.65 3.65m7.894 7.894L21 21m-3.228-3.228l-3.65-3.65m0 0a3 3 0 10-4.243-4.243m4.242 4.242L9.88 9.88" />
        </svg>
    ) : (
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M2.036 12.322a1.012 1.012 0 010-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178z" />
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
        </svg>
    )
}

export function MyAccountSection({
    myAccount,
    setMyAccount,
    isAdmin,
    updateSession,
}: MyAccountSectionProps) {
    const [saving, setSaving] = useState(false)
    const [uploadingFoto, setUploadingFoto] = useState(false)
    const [showCurrentPw, setShowCurrentPw] = useState(false)
    const [showNewPw, setShowNewPw] = useState(false)
    const [showConfirmPw, setShowConfirmPw] = useState(false)
    const [confirmDeletePhoto, setConfirmDeletePhoto] = useState(false)
    const fileInputRef = useRef<HTMLInputElement>(null)
    const savedProfileRef = useRef<{ name: string; username: string }>({
        name: myAccount.name,
        username: myAccount.username,
    })

    const isDirty =
        myAccount.name !== savedProfileRef.current.name ||
        (isAdmin && myAccount.username !== savedProfileRef.current.username) ||
        Boolean(myAccount.currentPassword || myAccount.newPassword || myAccount.confirmPassword)

    useUnsavedChanges(isDirty)

    const handleFotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0]
        if (!file) return

        if (file.size > 2 * 1024 * 1024) {
            toast.error("Ukuran foto maksimal 2MB")
            e.target.value = ""
            return
        }

        if (!file.type.startsWith("image/")) {
            toast.error("Format berkas harus berupa gambar (JPG, PNG, atau WEBP)")
            e.target.value = ""
            return
        }

        try {
            setUploadingFoto(true)
            const compressedDataUrl = await compressImage(file, 400, 400, 0.8)

            const saveRes = await fetch("/api/settings/my-account", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ fotoProfilUrl: compressedDataUrl }),
            })

            const saveData = await saveRes.json().catch(() => ({}))
            if (!saveRes.ok) {
                throw new Error(saveData.error || "Gagal menyimpan foto profil")
            }

            setMyAccount((prev) => ({ ...prev, fotoProfilUrl: compressedDataUrl }))
            await updateSession({ fotoProfilUrl: compressedDataUrl })
            toast.success("Foto profil berhasil diperbarui!")
        } catch (error: unknown) {
            console.error("Upload error:", error)
            toast.error(error instanceof Error ? error.message : "Gagal mengunggah foto profil")
        } finally {
            setUploadingFoto(false)
            if (fileInputRef.current) fileInputRef.current.value = ""
        }
    }

    const executeHapusFoto = async () => {
        setConfirmDeletePhoto(false)
        try {
            setUploadingFoto(true)
            const res = await fetch("/api/settings/my-account", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ fotoProfilUrl: null }),
            })

            if (!res.ok) throw new Error("Gagal menghapus foto profil")

            setMyAccount((prev) => ({ ...prev, fotoProfilUrl: "" }))
            await updateSession({ fotoProfilUrl: null })
            toast.success("Foto profil berhasil dihapus")
        } catch (error: unknown) {
            toast.error(error instanceof Error ? error.message : "Gagal menghapus foto")
        } finally {
            setUploadingFoto(false)
        }
    }

    const handleSaveMyAccount = async (e: React.FormEvent) => {
        e.preventDefault()
        if (saving) return

        if (myAccount.newPassword) {
            if (myAccount.newPassword.length < 6) {
                toast.error("Password baru minimal 6 karakter")
                return
            }
            if (myAccount.newPassword !== myAccount.confirmPassword) {
                toast.error("Konfirmasi password tidak cocok")
                return
            }
            if (!myAccount.currentPassword) {
                toast.error("Masukkan password lama untuk mengubah password")
                return
            }
        }

        setSaving(true)
        try {
            const bodyPayload: Record<string, string> = {
                name: myAccount.name,
            }
            if (isAdmin) {
                bodyPayload.username = myAccount.username
            }
            if (myAccount.newPassword) {
                bodyPayload.currentPassword = myAccount.currentPassword
                bodyPayload.newPassword = myAccount.newPassword
            }

            const res = await fetch("/api/settings/my-account", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(bodyPayload),
            })
            const result = await res.json().catch(() => ({}))
            if (res.ok) {
                savedProfileRef.current = {
                    name: myAccount.name,
                    username: myAccount.username,
                }
                toast.success("Akun berhasil diperbarui!")
                setMyAccount((prev) => ({
                    ...prev,
                    currentPassword: "",
                    newPassword: "",
                    confirmPassword: "",
                }))
                const nextTokenVersion =
                    typeof result.tokenVersion === "number"
                        ? result.tokenVersion
                        : result.user?.tokenVersion
                await updateSession({
                    name: myAccount.name,
                    ...(typeof nextTokenVersion === "number" && typeof result.versionProof === "string"
                        ? { tokenVersion: nextTokenVersion, versionProof: result.versionProof }
                        : {}),
                })
            } else {
                toast.error(result.error || "Gagal memperbarui akun")
            }
        } catch {
            toast.error("Terjadi kesalahan saat menyimpan akun")
        } finally {
            setSaving(false)
        }
    }

    const roleDisplay =
        myAccount.role === "admin"
            ? "Administrator"
            : myAccount.role === "guru_mapel"
                ? `Guru Mapel (${myAccount.mapelDiampu || "Semua"})`
                : myAccount.kelas
                    ? `Wali Kelas ${myAccount.kelas}`
                    : myAccount.role
                        ? myAccount.role.replace("_", " ")
                        : "Guru"

    return (
        <>
            <SectionCard
                title="Profil & Akun Saya"
                description="Kelola foto profil, nama lengkap, username, dan keamanan kata sandi akun Anda."
                icon={
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" />
                    </svg>
                }
            >
                <form onSubmit={handleSaveMyAccount} className="space-y-6">
                    {/* Avatar & Foto Profil Uploader */}
                    <div className="flex flex-col sm:flex-row items-center sm:items-start gap-5 p-5 bg-slate-50/80 rounded-xl border border-[var(--border-subtle)]">
                        <div className="relative shrink-0">
                            {myAccount.fotoProfilUrl ? (
                                /* eslint-disable-next-line @next/next/no-img-element */
                                <img
                                    src={myAccount.fotoProfilUrl}
                                    alt={myAccount.name || "Foto Profil"}
                                    className="w-24 h-24 rounded-full object-cover border-2 border-[var(--brand-primary)] shadow-xs"
                                />
                            ) : (
                                <div className="w-24 h-24 rounded-full bg-[var(--brand-primary)] text-white font-display font-bold text-3xl flex items-center justify-center shadow-xs border-2 border-white">
                                    {myAccount.name ? myAccount.name.charAt(0).toUpperCase() : "U"}
                                </div>
                            )}
                            {uploadingFoto && (
                                <div className="absolute inset-0 bg-slate-900/55 rounded-full flex items-center justify-center">
                                    <div className="w-6 h-6 border-2 border-white border-t-transparent rounded-full animate-spin" />
                                </div>
                            )}
                        </div>

                        <div className="flex-1 text-center sm:text-left">
                            <h3 className="font-display text-base font-bold text-[var(--ink-primary)]">
                                {myAccount.name || "Nama Belum Diatur"}
                            </h3>
                            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 mt-1.5">
                                <StatusBadge tone="brand" dot>
                                    {roleDisplay}
                                </StatusBadge>
                                {myAccount.nip && (
                                    <StatusBadge tone="neutral">
                                        <span className="font-mono">NIP: {myAccount.nip}</span>
                                    </StatusBadge>
                                )}
                            </div>

                            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 mt-4">
                                <input
                                    type="file"
                                    ref={fileInputRef}
                                    onChange={handleFotoSelect}
                                    accept="image/jpeg,image/png,image/webp"
                                    className="hidden"
                                />
                                <Button
                                    variant="primary"
                                    size="sm"
                                    loading={uploadingFoto}
                                    onClick={() => fileInputRef.current?.click()}
                                    icon={
                                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M6.827 6.175A2.31 2.31 0 015.186 7.23c-.38.054-.757.112-1.134.175C2.999 7.58 2.25 8.507 2.25 9.574V18a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9.574c0-1.067-.75-1.994-1.802-2.169a47.865 47.865 0 00-1.134-.175 2.31 2.31 0 01-1.64-1.055l-.822-1.316a2.192 2.192 0 00-1.736-1.039 48.774 48.774 0 00-5.232 0 2.192 2.192 0 00-1.736 1.039l-.821 1.316z" />
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 12.75a4.5 4.5 0 11-9 0 4.5 4.5 0 019 0zM18.75 10.5h.008v.008h-.008V10.5z" />
                                        </svg>
                                    }
                                >
                                    Unggah Foto Profil
                                </Button>
                                {myAccount.fotoProfilUrl && (
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        disabled={uploadingFoto}
                                        onClick={() => setConfirmDeletePhoto(true)}
                                        className="text-rose-700 border-rose-200 hover:bg-rose-50 hover:border-rose-300"
                                    >
                                        Hapus Foto
                                    </Button>
                                )}
                            </div>
                            <p className="text-[11px] text-[var(--ink-muted)] mt-2">
                                Format berkas: JPG, PNG, atau WEBP. Maksimal ukuran 2 MB.
                            </p>
                        </div>
                    </div>

                    {/* Identitas Akun */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <Field
                            label="Nama Lengkap"
                            value={myAccount.name}
                            onChange={(v) => setMyAccount((prev) => ({ ...prev, name: v }))}
                        />
                        <Field
                            label="Username"
                            value={myAccount.username}
                            disabled={!isAdmin}
                            mono
                            onChange={(v) => setMyAccount((prev) => ({ ...prev, username: v }))}
                            hint={!isAdmin ? "Username ditetapkan oleh Administrator" : undefined}
                        />
                    </div>

                    {/* Keamanan & Ganti Password */}
                    <div className="p-5 bg-slate-50/80 rounded-xl border border-[var(--border-subtle)] space-y-4">
                        <div>
                            <h3 className="text-sm font-bold text-[var(--ink-primary)] flex items-center gap-2">
                                <svg className="w-4 h-4 text-[var(--brand-primary)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" />
                                </svg>
                                Keamanan Akun &amp; Ganti Password
                            </h3>
                            <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                                Kosongkan bagian password jika Anda hanya ingin memperbarui nama atau foto profil.
                            </p>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                            <div>
                                <label htmlFor="account-current-password" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                    Password Lama
                                </label>
                                <div className="relative">
                                    <input
                                        id="account-current-password"
                                        type={showCurrentPw ? "text" : "password"}
                                        value={myAccount.currentPassword}
                                        onChange={(e) => setMyAccount((prev) => ({ ...prev, currentPassword: e.target.value }))}
                                        className="input-field pr-10"
                                        placeholder="••••••••"
                                    />
                                    <button
                                        type="button"
                                        aria-label={showCurrentPw ? "Sembunyikan password lama" : "Lihat password lama"}
                                        onClick={() => setShowCurrentPw((v) => !v)}
                                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--ink-subtle)] hover:text-[var(--ink-primary)] cursor-pointer"
                                    >
                                        <EyeIcon visible={showCurrentPw} />
                                    </button>
                                </div>
                            </div>

                            <div>
                                <label htmlFor="account-new-password" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                    Password Baru (min. 6 karakter)
                                </label>
                                <div className="relative">
                                    <input
                                        id="account-new-password"
                                        type={showNewPw ? "text" : "password"}
                                        value={myAccount.newPassword}
                                        onChange={(e) => setMyAccount((prev) => ({ ...prev, newPassword: e.target.value }))}
                                        className="input-field pr-10"
                                        placeholder="••••••••"
                                    />
                                    <button
                                        type="button"
                                        aria-label={showNewPw ? "Sembunyikan password baru" : "Lihat password baru"}
                                        onClick={() => setShowNewPw((v) => !v)}
                                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--ink-subtle)] hover:text-[var(--ink-primary)] cursor-pointer"
                                    >
                                        <EyeIcon visible={showNewPw} />
                                    </button>
                                </div>
                            </div>

                            <div>
                                <label htmlFor="account-confirm-password" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1.5">
                                    Konfirmasi Password
                                </label>
                                <div className="relative">
                                    <input
                                        id="account-confirm-password"
                                        type={showConfirmPw ? "text" : "password"}
                                        value={myAccount.confirmPassword}
                                        onChange={(e) => setMyAccount((prev) => ({ ...prev, confirmPassword: e.target.value }))}
                                        className={`input-field pr-10 ${
                                            myAccount.confirmPassword && myAccount.newPassword !== myAccount.confirmPassword
                                                ? "border-rose-400 focus:border-rose-500"
                                                : myAccount.confirmPassword && myAccount.newPassword === myAccount.confirmPassword
                                                    ? "border-teal-400 focus:border-teal-600"
                                                    : ""
                                        }`}
                                        placeholder="••••••••"
                                    />
                                    <button
                                        type="button"
                                        aria-label={showConfirmPw ? "Sembunyikan konfirmasi password" : "Lihat konfirmasi password"}
                                        onClick={() => setShowConfirmPw((v) => !v)}
                                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--ink-subtle)] hover:text-[var(--ink-primary)] cursor-pointer"
                                    >
                                        <EyeIcon visible={showConfirmPw} />
                                    </button>
                                </div>
                                {myAccount.confirmPassword && myAccount.newPassword !== myAccount.confirmPassword && (
                                    <p className="text-xs text-rose-600 mt-1">Password baru tidak cocok</p>
                                )}
                                {myAccount.confirmPassword && myAccount.newPassword && myAccount.newPassword === myAccount.confirmPassword && (
                                    <p className="text-xs text-teal-700 mt-1">Konfirmasi password cocok</p>
                                )}
                            </div>
                        </div>
                    </div>

                    <div className="flex justify-end pt-2 border-t border-[var(--border-subtle)]">
                        <Button type="submit" variant="primary" loading={saving}>
                            Simpan Perubahan Akun
                        </Button>
                    </div>
                </form>
            </SectionCard>

            <ConfirmDialog
                open={confirmDeletePhoto}
                title="Hapus Foto Profil"
                message="Hapus foto profil Anda saat ini?"
                confirmLabel="Hapus Foto"
                variant="danger"
                loading={uploadingFoto}
                onConfirm={executeHapusFoto}
                onCancel={() => setConfirmDeletePhoto(false)}
            />
        </>
    )
}
