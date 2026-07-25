import { useMemo, useState } from 'react'
import { ITEMS } from '../features/craftingCalculator/data'
import { isItemVisible, isRecipeAvailable, recipeKey } from '../features/craftingCalculator/dataAccess'
import { useBlueprintOwnershipStore } from '../features/craftingCalculator/blueprintStore'
import { useSettingsStore } from '../store/settings'
import OwnershipBadge from './OwnershipBadge'

/**
 * Blueprint ownership management panel (roadmap Item 4) — lets the player
 * mark which recipes they actually own in-game, individually or in bulk.
 * Mirrors DialogHost/SettingsDialog's overlay/panel structure and CSS
 * classes rather than introducing new modal chrome.
 */
export default function BlueprintManager({ onClose }: { onClose: () => void }): React.JSX.Element {
  const [query, setQuery] = useState('')
  const ownedRecipeKeys = useBlueprintOwnershipStore((s) => s.ownedRecipeKeys)
  const setOwned = useBlueprintOwnershipStore((s) => s.setOwned)
  const markAllOwned = useBlueprintOwnershipStore((s) => s.markAllOwned)
  const markAllUnowned = useBlueprintOwnershipStore((s) => s.markAllUnowned)
  const showUnobtainable = useSettingsStore((s) => s.showUnobtainable)

  const itemNames = useMemo(() => {
    const q = query.trim().toLowerCase()
    return Object.keys(ITEMS)
      .filter(isItemVisible)
      .filter((name) => name.toLowerCase().includes(q))
      .sort()
  }, [query, showUnobtainable])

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
      <div className="prompt-dialog-panel blueprint-manager-panel">
        <div className="prompt-dialog-title">Blueprint Manager</div>
        <div className="prompt-dialog-message">
          Mark which recipes you actually own in-game — unowned recipes stay visible (flagged, not hidden) but
          auto-selection/auto-plans prefer an owned recipe when one exists.
        </div>

        <div className="blueprint-manager-bulk-row">
          <button type="button" className="btn" onClick={markAllOwned}>
            Mark all owned
          </button>
          <button type="button" className="btn" onClick={markAllUnowned}>
            Mark all unowned
          </button>
        </div>

        <input
          type="text"
          className="search-input"
          placeholder="Filter items…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />

        <div className="blueprint-manager-list">
          {itemNames.length === 0 && <div className="no-results">No items match your filter.</div>}
          {itemNames.map((name) => {
            const item = ITEMS[name]
            const recipes = item.recipes.map((r, i) => ({ recipe: r, index: i })).filter(({ recipe }) => isRecipeAvailable(recipe))
            if (recipes.length === 0) return null
            return (
              <div className="blueprint-manager-item" key={name}>
                <div className="blueprint-manager-item-name">{name}</div>
                {recipes.map(({ recipe, index }) => {
                  const key = recipeKey(name, index)
                  const owned = ownedRecipeKeys.has(key)
                  const via = Object.keys(recipe.inputs).join(' + ') || '(no inputs)'
                  return (
                    <label className="blueprint-manager-recipe-row" key={key}>
                      <input type="checkbox" checked={owned} onChange={(e) => setOwned(key, e.target.checked)} />
                      <span className="blueprint-manager-recipe-via">
                        {via} <span className="sub">@ {recipe.machine}</span>
                      </span>
                      <OwnershipBadge owned={owned} />
                    </label>
                  )
                })}
              </div>
            )
          })}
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
