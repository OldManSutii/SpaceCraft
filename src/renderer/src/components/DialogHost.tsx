import { useEffect, useRef } from 'react'
import { useDialogStore } from '../store/dialogStore'
import { useEscapeKey } from '../lib/useEscapeKey'

/**
 * Renders the pending confirmDialog()/alertDialog() request from dialogStore, if any — mounted
 * once at the app root (see App.tsx) so it overlays whichever tab is active. See
 * lib/nativeDialogs.ts for why these are in-page modals instead of window.confirm()/alert().
 */
export default function DialogHost(): React.JSX.Element | null {
  const pending = useDialogStore((s) => s.pending)
  const resolveDialog = useDialogStore((s) => s.resolveDialog)
  const confirmBtnRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (pending) confirmBtnRef.current?.focus()
  }, [pending])

  useEscapeKey(() => resolveDialog(false), !!pending)
  if (!pending) return null

  return (
    <div
      // Stacks above every other modal: this host is mounted once at the app
      // root, so it renders *before* dialogs like SettingsDialog in the DOM
      // and, at equal z-index, would be painted under whichever modal asked
      // for the confirmation -- leaving its buttons visible but unclickable.
      className="prompt-dialog-overlay dialog-host-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) resolveDialog(false)
      }}
    >
      <div className="prompt-dialog-panel">
        <div className="dialog-confirm-message">{pending.message}</div>
        <div className="prompt-dialog-actions">
          {pending.kind === 'confirm' && (
            <button type="button" className="prompt-dialog-btn" onClick={() => resolveDialog(false)}>
              Cancel
            </button>
          )}
          <button
            ref={confirmBtnRef}
            type="button"
            className="prompt-dialog-btn prompt-dialog-btn--primary"
            onClick={() => resolveDialog(true)}
          >
            {pending.kind === 'confirm' ? 'Confirm' : 'OK'}
          </button>
        </div>
      </div>
    </div>
  )
}
