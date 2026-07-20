import { create } from 'zustand'

interface PendingDialog {
  kind: 'confirm' | 'alert'
  message: string
  resolve: (value: boolean) => void
}

interface DialogState {
  pending: PendingDialog | null
  request: (kind: 'confirm' | 'alert', message: string) => Promise<boolean>
  resolveDialog: (value: boolean) => void
}

/**
 * Backs the in-page replacements for window.confirm()/window.alert() in
 * lib/nativeDialogs.ts — see that file for why native dialogs were dropped.
 * One pending request at a time, rendered by DialogHost (mounted once at the
 * app root so it overlays whichever tab is active).
 */
export const useDialogStore = create<DialogState>((set, get) => ({
  pending: null,
  request: (kind, message) =>
    new Promise<boolean>((resolve) => {
      set({ pending: { kind, message, resolve } })
    }),
  resolveDialog: (value) => {
    const current = get().pending
    if (!current) return
    current.resolve(value)
    set({ pending: null })
  }
}))
