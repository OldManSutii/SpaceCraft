import { recipeOptionsForMachine, outputPerHour, recipePower, type RecipeOption } from '../../../data/machineRecipes'
import { fmt } from '../../craftingCalculator/format'
import { useOwnedRecipes } from '../../../components/useOwnedRecipes'
import OwnershipBadge from '../../../components/OwnershipBadge'

/**
 * Shared recipe-selection popup for both Palette.tsx (pre-placement) and
 * FloatToolbar.tsx (post-placement) — replaces two separate <select>s whose
 * <option> text couldn't disambiguate same-output recipes (e.g. multiple
 * "Wire" recipes with different inputs/quantities) and inconsistently
 * showed power only when modeled. Every row here always shows the same
 * fields, with an explicit "not modeled" for power rather than omitting it
 * silently. Mirrors DialogHost.tsx/BlueprintManager.tsx's overlay/panel
 * convention rather than introducing new modal chrome.
 */
export default function RecipePickerModal({
  machineName,
  selectedKey,
  onSelect,
  onClose
}: {
  machineName: string
  selectedKey: string
  onSelect: (key: string) => void
  onClose: () => void
}): React.JSX.Element {
  const { isOwned } = useOwnedRecipes()
  const options = recipeOptionsForMachine(machineName)

  function describeInputs(o: RecipeOption): string {
    const entries = Object.entries(o.recipe.inputs)
    if (entries.length === 0) return 'No inputs'
    return entries.map(([name, qty]) => `${fmt(qty)}x ${name}`).join(' + ')
  }

  function describePower(o: RecipeOption): string {
    const power = recipePower(o.recipe)
    return power !== null ? `⚡${power}` : 'not modeled'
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
      <div className="prompt-dialog-panel recipe-picker-panel">
        <div className="prompt-dialog-title">Choose a recipe</div>
        <div className="recipe-picker-list">
          {options.length === 0 && <div className="text-muted">No recipes available for {machineName}.</div>}
          {options.map((o) => (
            <button
              type="button"
              key={o.key}
              className={`recipe-picker-row${o.key === selectedKey ? ' recipe-picker-row--selected' : ''}`}
              onClick={() => {
                onSelect(o.key)
                onClose()
              }}
            >
              <span className="recipe-picker-output">
                {fmt(o.recipe.output)}x {o.itemName}
                <OwnershipBadge owned={isOwned(o.key)} />
              </span>
              <span className="recipe-picker-detail">{describeInputs(o)}</span>
              <span className="recipe-picker-detail">{fmt(outputPerHour(o.recipe))}/hr · {describePower(o)}</span>
            </button>
          ))}
        </div>
        <div className="prompt-dialog-actions">
          <button type="button" className="prompt-dialog-btn" onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  )
}
