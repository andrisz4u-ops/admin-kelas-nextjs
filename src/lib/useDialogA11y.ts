"use client"

import { useEffect, useRef, RefObject } from "react"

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
const dialogStack: symbol[] = []

/**
 * Provides WCAG 2.1 AA dialog accessibility:
 * - Reference-counted body scroll lock (safe for nested modals/dialogs)
 * - Stacked dialog management so only the topmost dialog handles Escape & Tab
 * - Stable refs for onClose/disabled to avoid focus stealing on re-renders
 * - Initial focus into dialog & focus restoration to trigger element on close
 */
export function useDialogA11y(
    isOpen: boolean,
    containerRef: RefObject<HTMLElement | null>,
    onClose: () => void,
    disabled = false
) {
    const onCloseRef = useRef(onClose)
    const disabledRef = useRef(disabled)
    onCloseRef.current = onClose
    disabledRef.current = disabled

    useEffect(() => {
        if (!isOpen) return

        const dialogId = Symbol("dialog")
        dialogStack.push(dialogId)

        const previouslyFocused = document.activeElement as HTMLElement | null

        // Reference-counted body scroll lock
        if (activeScrollLocks === 0) {
            previousBodyOverflow = document.body.style.overflow
            document.body.style.overflow = "hidden"
        }
        activeScrollLocks += 1

        // Move focus into dialog on next animation frame
        const rafId = window.requestAnimationFrame(() => {
            if (dialogStack[dialogStack.length - 1] !== dialogId) return
            const container = containerRef.current
            if (!container) return
            if (container.contains(document.activeElement)) return
            const focusables = Array.from(
                container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
            ).filter((el) => el.offsetParent !== null)
            if (focusables.length > 0) {
                const preferred =
                    focusables.find((el) => el.hasAttribute("autofocus")) ||
                    focusables.find((el) => el.matches("input, select, textarea")) ||
                    focusables[0]
                preferred.focus()
            } else {
                container.focus()
            }
        })

        const handleKeyDown = (e: KeyboardEvent) => {
            if (dialogStack[dialogStack.length - 1] !== dialogId) return

            if (e.key === "Escape") {
                if (!disabledRef.current) {
                    e.stopPropagation()
                    onCloseRef.current()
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

            const stackIdx = dialogStack.lastIndexOf(dialogId)
            if (stackIdx !== -1) {
                dialogStack.splice(stackIdx, 1)
            }

            activeScrollLocks = Math.max(0, activeScrollLocks - 1)
            if (activeScrollLocks === 0) {
                document.body.style.overflow = previousBodyOverflow
            }

            if (previouslyFocused && typeof previouslyFocused.focus === "function" && document.contains(previouslyFocused)) {
                previouslyFocused.focus()
            }
        }
    }, [isOpen, containerRef])
}
