import { useSettingsStore } from '../store/settings'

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

        <div className="prompt-dialog-actions">
          <button type="button" className="prompt-dialog-btn prompt-dialog-btn--primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  )
}
