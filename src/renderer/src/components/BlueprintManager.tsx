import { useMemo, useState } from 'react'
import { ITEMS } from '../features/craftingCalculator/data'
import { isItemVisible, isRecipeAvailable, recipeKey } from '../features/craftingCalculator/dataAccess'
import { useBlueprintOwnershipStore } from '../features/craftingCalculator/blueprintStore'
import { useSettingsStore } from '../store/settings'
import OwnershipBadge from './OwnershipBadge'

/**
 * Blueprint ownership panel — the recipes granted by an individual Blueprint
 * item drop, which the player owns one at a time.
 *
 * Scoped to `unlockSource: 'blueprint'` only (68 of 376 recipes). Everything
 * granted by a character Permit lives in the Permit Manager instead, because
 * a permit grants its whole group at once: listing those here let a player
 * mark one Levinium hull piece unowned while its siblings stayed owned, which
 * the game makes impossible. See permits.ts.
 *
 * Mirrors DialogHost/SettingsDialog's overlay/panel structure and CSS classes
 * rather than introducing new modal chrome.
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
      .filter((name) => ITEMS[name].recipes.some((r) => r.unlockSource === 'blueprint'))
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
          Recipes from Blueprint item drops — mark which you actually own in-game. Unowned recipes stay visible
          (flagged, not hidden) but auto-selection/auto-plans prefer an owned one when it exists. Recipes granted by a
          character Permit are managed in the Permit Manager.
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
            const recipes = item.recipes
              .map((r, i) => ({ recipe: r, index: i }))
              .filter(({ recipe }) => recipe.unlockSource === 'blueprint' && isRecipeAvailable(recipe))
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
