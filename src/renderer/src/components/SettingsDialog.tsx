import { useSettingsStore } from '../store/settings'

/**
 * App-wide preferences popup, not tied to any one tool tab — mirrors
 * DialogHost's overlay/panel structure and CSS classes (see theme.css)
 * rather than introducing new modal chrome.
 */
export default function SettingsDialog({ onClose }: { onClose: () => void }): React.JSX.Element {
  const showUnobtainable = useSettingsStore((s) => s.showUnobtainable)
  const setShowUnobtainable = useSettingsStore((s) => s.setShowUnobtainable)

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
          <div>
            <div className="settings-toggle-label">Show unobtainable items</div>
            <div className="settings-toggle-desc">
              Include items/recipes the game&apos;s own data marks as unobtainable by any known means — debug-only content
              (e.g. the &quot;Alloy X&quot; hull material) and unimplemented placeholder ship modules — in search, browsing,
              and the Ship Planner part catalog. Off by default, since none of it is actually craftable in the current game
              version.
            </div>
          </div>
        </label>

        <div className="prompt-dialog-actions">
          <button type="button" className="prompt-dialog-btn prompt-dialog-btn--primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  )
}
