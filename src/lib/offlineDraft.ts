"use client"

// Lightweight localStorage-backed offline draft persistence for rural/intermittent school networks

export interface OfflineDraftEnvelope<T> {
    savedAt: string
    payload: T
}

const PREFIX = "admkelas_draft_v1:"

export function saveOfflineDraft<T>(key: string, payload: T): boolean {
    if (typeof window === "undefined") return false
    try {
        const envelope: OfflineDraftEnvelope<T> = {
            savedAt: new Date().toISOString(),
            payload,
        }
        window.localStorage.setItem(`${PREFIX}${key}`, JSON.stringify(envelope))
        return true
    } catch {
        return false
    }
}

export function loadOfflineDraft<T>(key: string, maxAgeHours = 48): OfflineDraftEnvelope<T> | null {
    if (typeof window === "undefined") return null
    try {
        const raw = window.localStorage.getItem(`${PREFIX}${key}`)
        if (!raw) return null
        const parsed = JSON.parse(raw) as OfflineDraftEnvelope<T>
        if (!parsed?.savedAt || parsed.payload === undefined) return null
        const ageMs = Date.now() - new Date(parsed.savedAt).getTime()
        if (Number.isNaN(ageMs) || ageMs > maxAgeHours * 60 * 60 * 1000) {
            window.localStorage.removeItem(`${PREFIX}${key}`)
            return null
        }
        return parsed
    } catch {
        return null
    }
}

export function clearOfflineDraft(key: string): void {
    if (typeof window === "undefined") return
    try {
        window.localStorage.removeItem(`${PREFIX}${key}`)
    } catch {
        // Ignore storage errors
    }
}
