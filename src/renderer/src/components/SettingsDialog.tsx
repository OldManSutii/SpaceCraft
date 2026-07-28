import { useRef, useState } from 'react'
import { useSettingsStore } from '../store/settings'
import { alertDialog, confirmDialog } from '../lib/nativeDialogs'
import { backupFileName, buildBackup, describeBackup, parseBackup, readAllStores, writeAllStores, BackupFormatError } from '../store/backup'

/**
 * App-wide preferences popup, not tied to any one tool tab — mirrors
 * DialogHost's overlay/panel structure and CSS classes (see theme.css)
 * rather than introducing new modal chrome.
 */
export default function SettingsDialog({ onClose }: { onClose: () => void }): React.JSX.Element {
  const showUnobtainable = useSettingsStore((s) => s.showUnobtainable)
  const setShowUnobtainable = useSettingsStore((s) => s.setShowUnobtainable)
  const hideUnownedRecipes = useSettingsStore((s) => s.hideUnownedRecipes)
  const setHideUnownedRecipes = useSettingsStore((s) => s.setHideUnownedRecipes)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)

  async function handleExport(): Promise<void> {
    setBusy(true)
    try {
      const backup = buildBackup(await readAllStores())
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' })
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = backupFileName()
      a.click()
      URL.revokeObjectURL(a.href)
    } catch (err) {
      await alertDialog(`Could not export your data: ${(err as Error).message}`)
    } finally {
      setBusy(false)
    }
  }

  async function handleImportFile(e: React.ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = e.target.files?.[0]
    e.target.value = '' // let the same file be picked again after a cancel
    if (!file) return
    setBusy(true)
    try {
      const parsed = parseBackup(JSON.parse(await file.text()))
      if (!(await confirmDialog(describeBackup(parsed)))) return
      await writeAllStores(parsed.backup.stores)
      // Zustand's persist middleware hydrates once at startup, so the live
      // stores still hold the pre-restore state and would write it straight
      // back over the files on the next change. Reloading re-hydrates every
      // store from what was just written, and also clears derived caches
      // (dataAccess's depth cache, machine sync) that a piecemeal rehydrate
      // would leave stale.
      window.location.reload()
    } catch (err) {
      const message = err instanceof BackupFormatError ? err.message : `Could not read that backup: ${(err as Error).message}`
      await alertDialog(message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className="prompt-dialog-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose()
      }}
    >
      <div className="prompt-dialog-panel settings-dialog-panel">
        <div className="prompt-dialog-title">Settings</div>

        <label className="settings-toggle-row">
          <input type="checkbox" checked={showUnobtainable} onChange={(e) => setShowUnobtainable(e.target.checked)} />
          <div className="settings-toggle-label">Show unobtainable items</div>
        </label>

        <label className="settings-toggle-row">
          <input type="checkbox" checked={hideUnownedRecipes} onChange={(e) => setHideUnownedRecipes(e.target.checked)} />
          <div>
            <div className="settings-toggle-label">Hide unowned recipes</div>
            <div className="settings-toggle-desc">
              Hide recipes/parts you haven&apos;t marked owned in the Blueprint Manager instead of just flagging them —
              applies everywhere: Crafting Calculator, Base Planner, and the Ship Planner part catalog.
            </div>
          </div>
        </label>

        <div className="settings-section">
          <div className="settings-toggle-label">Back up everything</div>
          <div className="settings-toggle-desc">
            Export every base layout, crafting plan, ship build, blueprint ownership record and setting to a single file
            — or restore them all from one. Window size and position aren&apos;t included. Restoring replaces all current
            data and reloads the app.
          </div>
          <div className="settings-section-actions">
            <button type="button" className="btn" onClick={handleExport} disabled={busy}>
              Export all data
            </button>
            <button type="button" className="btn" onClick={() => fileInputRef.current?.click()} disabled={busy}>
              Import all data
            </button>
            <input ref={fileInputRef} type="file" accept="application/json" hidden onChange={handleImportFile} />
          </div>
        </div>

        <div className="prompt-dialog-actions">
          <button type="button" className="prompt-dialog-btn prompt-dialog-btn--primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  )
}
