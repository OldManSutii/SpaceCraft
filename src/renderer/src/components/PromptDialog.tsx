import { useEffect, useRef, useState } from 'react'

/**
 * Replaces window.prompt(), which Electron doesn't implement — calling it is
 * a silent no-op (returns immediately without ever showing a dialog), which
 * is why buttons wired straight to window.prompt() looked completely dead.
 * window.alert()/window.confirm() do show a real dialog and don't need
 * replacing outright — see lib/nativeDialogs.ts for the focus-loss wrapper
 * those two still need on Windows.
 */
export default function PromptDialog({
  title,
  message,
  defaultValue = '',
  confirmLabel = 'OK',
  onSubmit,
  onCancel
}: {
  title: string
  message?: string
  defaultValue?: string
  confirmLabel?: string
  onSubmit: (value: string) => void
  onCancel: () => void
}): React.JSX.Element {
  const [value, setValue] = useState(defaultValue)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [])

  function handleSubmit(e: React.FormEvent): void {
    e.preventDefault()
    const trimmed = value.trim()
    if (trimmed) onSubmit(trimmed)
  }

  return (
    <div
      className="prompt-dialog-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onCancel()
      }}
    >
      <form className="prompt-dialog-panel" onSubmit={handleSubmit}>
        <div className="prompt-dialog-title">{title}</div>
        {message && <div className="prompt-dialog-message">{message}</div>}
        <input ref={inputRef} type="text" value={value} onChange={(e) => setValue(e.target.value)} />
        <div className="prompt-dialog-actions">
          <button type="button" className="prompt-dialog-btn" onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className="prompt-dialog-btn prompt-dialog-btn--primary" disabled={!value.trim()}>
            {confirmLabel}
          </button>
        </div>
      </form>
    </div>
  )
}
