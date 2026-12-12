"use client"

import { useEffect, RefObject } from "react"

const FOCUSABLE_SELECTOR = [
    'a[href]',
    'button:not([disabled])',
    'input:not([disabled]):not([type="hidden"])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])',
].join(", ")

let activeScrollLocks = 0
let previousBodyOverflow = ""

/**
 * Provides WCAG 2.1 AA dialog accessibility:
 * - Reference-counted body scroll lock (safe for nested modals/dialogs)
 * - Escape key dismissal
 * - Focus trap (Tab / Shift+Tab stays inside dialog)
 * - Initial focus into dialog & focus restoration to trigger element on close
 */
export function useDialogA11y(
    isOpen: boolean,
    containerRef: RefObject<HTMLElement | null>,
    onClose: () => void,
    disabled = false
) {
    useEffect(() => {
        if (!isOpen) return

        const previouslyFocused = document.activeElement as HTMLElement | null

        // Reference-counted body scroll lock
        if (activeScrollLocks === 0) {
            previousBodyOverflow = document.body.style.overflow
            document.body.style.overflow = "hidden"
        }
        activeScrollLocks += 1

        // Move focus into dialog on next animation frame
        const rafId = window.requestAnimationFrame(() => {
            const container = containerRef.current
            if (!container) return
            if (container.contains(document.activeElement)) return
            const focusables = container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
            if (focusables.length > 0) {
                focusables[0].focus()
            } else {
                container.focus()
            }
        })

        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape") {
                if (!disabled) {
                    e.stopPropagation()
                    onClose()
                }
                return
            }

            if (e.key !== "Tab") return
            const container = containerRef.current
            if (!container) return

            const focusables = Array.from(
                container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
            ).filter((el) => el.offsetParent !== null)

            if (focusables.length === 0) {
                e.preventDefault()
                return
            }

            const first = focusables[0]
            const last = focusables[focusables.length - 1]

            if (e.shiftKey) {
                if (document.activeElement === first || !container.contains(document.activeElement)) {
                    e.preventDefault()
                    last.focus()
                }
            } else if (document.activeElement === last || !container.contains(document.activeElement)) {
                e.preventDefault()
                first.focus()
            }
        }

        window.addEventListener("keydown", handleKeyDown)

        return () => {
            window.cancelAnimationFrame(rafId)
            window.removeEventListener("keydown", handleKeyDown)

            activeScrollLocks = Math.max(0, activeScrollLocks - 1)
            if (activeScrollLocks === 0) {
                document.body.style.overflow = previousBodyOverflow
            }

            if (previouslyFocused && typeof previouslyFocused.focus === "function" && document.contains(previouslyFocused)) {
                previouslyFocused.focus()
            }
        }
    }, [isOpen, containerRef, onClose, disabled])
}
