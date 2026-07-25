import { recipeGain } from '../dataAccess'
import { fmtSigned } from '../format'
import { ITEMS } from '../data'
import type { Recipe } from '../types'
import MatChip from './MatChip'
import OwnershipBadge from '../../../components/OwnershipBadge'

export default function RecipeBlock({
  itemName,
  recipe,
  active,
  owned,
  qty,
  onSelect,
  onJump
}: {
  itemName: string
  recipe: Recipe
  active: boolean
  /** Blueprint ownership state for this specific recipe (roadmap Item 4) — see useOwnedRecipes.ts. */
  owned: boolean
  /** current target output, used to scale the displayed input/output chip quantities */
  qty: number
  onSelect: () => void
  onJump: (name: string) => void
}): React.JSX.Element {
  const gain = recipeGain(ITEMS[itemName], recipe)
  const mult = recipe.output ? qty / recipe.output : 0

  return (
    <div
      className={`recipe${active ? ' active' : ''}`}
      role="button"
      tabIndex={0}
      aria-label="Use this recipe"
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') onSelect()
      }}
    >
      {active && <span className="in-use-badge">IN USE</span>}
      <div className="flow">
        {Object.entries(recipe.inputs).map(([mat, amt]) => (
          <MatChip key={mat} name={mat} qty={amt * mult} onJump={onJump} />
        ))}
        <span className="flow-arrow">→</span>
        <MatChip name={itemName} qty={qty} disableLink onJump={onJump} />
        {Object.entries(recipe.byproducts).map(([mat, amt]) => (
          <span key={mat} className="byp-wrap">
            <span className="byproduct-tag">byproduct</span>
            <MatChip name={mat} qty={amt * mult} disableLink onJump={onJump} />
          </span>
        ))}
      </div>
      <div className="machine-row">
        <OwnershipBadge owned={owned} />
        <span className="machine-badge">@ {recipe.machine}</span>
        <span className="stat-badge">
          <span className="ic">⚙</span>
          {recipe.machineTime}
        </span>
        {recipe.handTime && (
          <span className="stat-badge">
            <span className="ic">✋</span>
            {recipe.handTime}
          </span>
        )}
        {recipe.power && (
          <span className="stat-badge">
            <span className="ic">⚡</span>
            {recipe.power}
          </span>
        )}
        <span className={`stat-badge gain-badge ${gain >= 0 ? 'pos' : 'neg'}`}>{fmtSigned(gain)} per batch</span>
      </div>
    </div>
  )
}
