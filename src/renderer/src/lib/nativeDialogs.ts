/**
 * On Windows, Electron can fail to return keyboard focus to the app window after a native
 * window.confirm()/window.alert() dialog closes — the window still looks focused and mouse
 * clicks keep working, but typed input silently goes nowhere (text fields, selects) until
 * something unrelated forces a refocus, e.g. switching tabs. Explicitly refocusing the window
 * right after the dialog closes works around it.
 */
export function confirmDialog(message: string): boolean {
  const result = window.confirm(message)
  window.focus()
  return result
}

export function alertDialog(message: string): void {
  window.alert(message)
  window.focus()
}
