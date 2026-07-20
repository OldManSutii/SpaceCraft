import { useDialogStore } from '../store/dialogStore'

/**
 * On Windows, Electron can fail to return keyboard focus to the app window after a native
 * window.confirm()/window.alert() dialog closes — the window still looks focused and mouse
 * clicks keep working, but typed input silently goes nowhere (text fields, selects) until
 * something unrelated forces a refocus, e.g. switching tabs. Calling window.focus() from the
 * renderer right after the dialog closes does NOT reliably fix this — that's a DOM API, not the
 * same as the native BrowserWindow regaining OS-level keyboard focus, and this bug survived that
 * attempt. Rather than patch around a native dialog's focus handling further, these route through
 * an in-page React modal (DialogHost, mounted once at the app root) instead of a real native
 * dialog — the same approach PromptDialog already uses successfully for text input, with no
 * focus-loss reports.
 */
export function confirmDialog(message: string): Promise<boolean> {
  return useDialogStore.getState().request('confirm', message)
}

export async function alertDialog(message: string): Promise<void> {
  await useDialogStore.getState().request('alert', message)
}
