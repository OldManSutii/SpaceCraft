import { ITEMS } from '../data'
import { TIER_COLORS, depthOf, recipeKey, isRecipeAvailable } from '../dataAccess'
import { bestOwnedRecipeIndex } from '../blueprintStore'
import { useCraftingPlansStore } from '../store'
import { useSettingsStore } from '../../../store/settings'
import { useOwnedRecipes } from '../../../components/useOwnedRecipes'
import RecipeBlock from './RecipeBlock'

export default function ItemCard({
  name,
  revealed,
  onCollapse,
  onJump
}: {
  name: string
  revealed: boolean
  onCollapse: () => void
  onJump: (name: string) => void
}): React.JSX.Element {
  const item = ITEMS[name]
  // Subscribed only to force a re-render when the toggle flips -- the actual
  // filtering below reads isRecipeAvailable() fresh, not this value.
  useSettingsStore((s) => s.showUnobtainable)
  const depth = depthOf(name)
  const color = TIER_COLORS[depth]

  const flagged = useCraftingPlansStore((s) => s.activeState().flagged.includes(name))
  const toggleFlag = useCraftingPlansStore((s) => s.toggleFlag)
  const qty = useCraftingPlansStore((s) => s.qtyFor(name))
  const setQty = useCraftingPlansStore((s) => s.setQty)
  const selectedRecipeIdx = useCraftingPlansStore((s) => s.selectedRecipeFor(name))
  const setSelectedRecipe = useCraftingPlansStore((s) => s.setSelectedRecipe)
  const { isOwned, isVisible } = useOwnedRecipes()

  const defaultQty = item.recipes[bestOwnedRecipeIndex(name)].output

  return (
    <div className={`card${revealed ? '' : ' collapsed'}${flagged ? ' flagged' : ''}`} id={`card-${name}`}>
      <div className="card-accent" style={{ background: color }} />
      {revealed && (
        <>
          <div className="card-top">
            <div className="card-title">{name}</div>
            <div className="card-cat">
              {item.category}
              {item.gameTier ? ` · Tier ${item.gameTier}` : ''}
            </div>
            <div className="card-stats">
              <span className="card-stat">
                ₵<b>{item.value}</b>
              </span>
              <span className="card-stat">
                <b>{item.weight}</b> SU
              </span>
            </div>
            <button type="button" className={`flag-toggle${flagged ? ' active' : ''}`} onClick={() => toggleFlag(name)}>
              {flagged ? '✓ Added to crafting plan' : 'Add to crafting plan'}
            </button>
            <div className="qty-row">
              <label>Target output</label>
              <input
                type="number"
                min={0}
                step="any"
                value={qty ?? defaultQty}
                onChange={(e) => {
                  const v = parseFloat(e.target.value)
                  setQty(name, Number.isNaN(v) || v < 0 ? 0 : v)
                }}
              />
            </div>
            <button type="button" className="collapse-card" onClick={onCollapse}>
              ✕ Hide this card
            </button>
          </div>
          {item.minedFrom && (
            <div className="mined-note">
              ⛏ Also found: {item.minedFrom.map((m) => `${m.node} (${m.rarity}, ${m.qty})`).join(', ')}
            </div>
          )}
          <div className="recipe-list">
            {item.recipes.map((r, i) => {
              if (!isRecipeAvailable(r)) return null
              const key = recipeKey(name, i)
              if (!isVisible(key)) return null
              return (
                <RecipeBlock
                  key={i}
                  itemName={name}
                  recipe={r}
                  active={i === selectedRecipeIdx}
                  owned={isOwned(key)}
                  qty={qty ?? defaultQty}
                  onSelect={() => setSelectedRecipe(name, i)}
                  onJump={onJump}
                />
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}
