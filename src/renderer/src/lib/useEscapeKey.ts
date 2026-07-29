import { useEffect, useRef } from 'react'

/**
 * Escape-to-close for modals.
 *
 * Every modal in the app used to do this with `onKeyDown` on its overlay
 * `<div>`. That only fires when focus is already inside the overlay — and a
 * plain div isn't focusable, so unless the modal autofocused something
 * (PromptDialog's text input was the only one), focus stayed on the button
 * that opened it, outside the overlay, and the handler never ran. Escape
 * therefore did nothing in almost every dialog in the app.
 *
 * A `document`-level listener doesn't depend on where focus sits. The stack is
 * what makes nesting behave: modals do stack here (Manage Requests opens Edit
 * Request; anything can raise a DialogHost confirm), and Escape should peel one
 * layer, not collapse them all. Plain listeners can't express that — they fire
 * in registration order, which is outermost-first, exactly backwards. So
 * handlers register onto a stack and only the last one — the most recently
 * mounted, i.e. the topmost modal — acts.
 *
 * `pushEscapeHandler` is separated from the hook so the stack can be tested
 * directly: this repo has no component-test harness, by design.
 */
const escapeStack: (() => void)[] = []

/** Runs the topmost handler, if there is one. Returns whether it handled the event. */
export function fireTopEscapeHandler(): boolean {
  const top = escapeStack[escapeStack.length - 1]
  if (!top) return false
  top()
  return true
}

/** Registers a handler as the new topmost one. Returns its unregister function. */
export function pushEscapeHandler(handler: () => void): () => void {
  escapeStack.push(handler)
  return () => {
    const idx = escapeStack.lastIndexOf(handler)
    if (idx >= 0) escapeStack.splice(idx, 1)
  }
}

/** Test-only: the current stack depth. */
export function escapeStackDepth(): number {
  return escapeStack.length
}

function onDocumentKeyDown(e: KeyboardEvent): void {
  if (e.key !== 'Escape') return
  if (fireTopEscapeHandler()) e.stopPropagation()
}

export function useEscapeKey(onEscape: () => void, enabled = true): void {
  // Callers pass an inline arrow, so `onEscape` is a new function every render.
  // Depending on it directly would pop and re-push on each one, and a parent
  // re-rendering while its child modal is open would land the parent back on
  // top of the stack — the exact ordering this is here to get right. The ref
  // keeps the entry stable for the modal's whole lifetime while still calling
  // the current callback.
  const latest = useRef(onEscape)
  latest.current = onEscape

  useEffect(() => {
    if (!enabled) return
    if (escapeStack.length === 0) document.addEventListener('keydown', onDocumentKeyDown, true)
    const unregister = pushEscapeHandler(() => latest.current())
    return () => {
      unregister()
      if (escapeStack.length === 0) document.removeEventListener('keydown', onDocumentKeyDown, true)
    }
  }, [enabled])
}
