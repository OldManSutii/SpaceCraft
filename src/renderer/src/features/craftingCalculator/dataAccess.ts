import { ITEMS, RAW_INFO } from './data'
import type { ItemDef, Recipe } from './types'

export const TIER_COLORS: Record<number, string> = {
  0: 'var(--text-muted)',
  1: 'var(--teal)',
  2: 'var(--steel)',
  3: 'var(--violet)',
  4: 'var(--amber)',
  5: 'var(--green)'
}

export function isCraftable(name: string): boolean {
  return !!ITEMS[name]
}

export function materialInfo(name: string): { value: number; weight: number } {
  if (ITEMS[name]) return { value: ITEMS[name].value, weight: ITEMS[name].weight }
  if (RAW_INFO[name]) return { value: RAW_INFO[name].value, weight: RAW_INFO[name].weight }
  return { value: 0, weight: 0 }
}

export function categoryOf(name: string): string {
  if (ITEMS[name]) return ITEMS[name].category || ''
  if (RAW_INFO[name]) return RAW_INFO[name].category || ''
  return ''
}

export function byCategoryThenName(a: string, b: string): number {
  const catCompare = categoryOf(a).localeCompare(categoryOf(b))
  return catCompare !== 0 ? catCompare : a.localeCompare(b)
}

// Crafting-depth tier (distinct from the game's own gameTier): minimum steps
// to raw across all recipes. Memoized since it's recursive and referenced a
// lot (tier grouping, dot colors throughout the plan panel).
const depthCache: Record<string, number> = {}
export function depthOf(name: string): number {
  if (ITEMS[name]) {
    if (depthCache[name] !== undefined) return depthCache[name]
    depthCache[name] = 1
    let minT = Infinity
    ITEMS[name].recipes.forEach((r) => {
      const t = 1 + Math.max(0, ...Object.keys(r.inputs).map((m) => depthOf(m)))
      if (t < minT) minT = t
    })
    depthCache[name] = minT
    return minT
  }
  if (RAW_INFO[name]?.pending) return 1
  return 0
}

export function recipeGain(item: ItemDef, recipe: Recipe): number {
  let cost = 0
  Object.entries(recipe.inputs).forEach(([m, q]) => {
    cost += q * materialInfo(m).value
  })
  let bypValue = 0
  Object.entries(recipe.byproducts).forEach(([m, q]) => {
    bypValue += q * materialInfo(m).value
  })
  const outValue = recipe.output * item.value
  return outValue + bypValue - cost
}

export function bestRecipeIndex(name: string): number {
  const item = ITEMS[name]
  let bestIdx = 0
  let bestGain = -Infinity
  item.recipes.forEach((r, i) => {
    const g = recipeGain(item, r)
    if (g > bestGain) {
      bestGain = g
      bestIdx = i
    }
  })
  return bestIdx
}

/**
 * Stable identifier for a specific recipe of an item, e.g. "Steel Ingot#0".
 * This is the addressing scheme blueprint-ownership state (and any UI that
 * flags "is this recipe owned") is keyed on. Recipe order within an item's
 * `recipes` array in items.json must stay stable for existing keys to keep
 * pointing at the same recipe — reordering recipes for an item would
 * silently reassign ownership to a different recipe.
 */
export function recipeKey(itemName: string, recipeIndex: number): string {
  return `${itemName}#${recipeIndex}`
}

/**
 * Resolves a recipeKey back into its {itemName, recipe}, or null if the key
 * is malformed or no longer matches current data (e.g. a stale persisted
 * key after the item/recipe was removed).
 */
export function recipeFromKey(key: string): { itemName: string; recipe: Recipe } | null {
  const sep = key.lastIndexOf('#')
  if (sep === -1) return null
  const itemName = key.slice(0, sep)
  const recipeIndex = Number(key.slice(sep + 1))
  const item = ITEMS[itemName]
  if (!item || !Number.isInteger(recipeIndex) || !item.recipes[recipeIndex]) return null
  return { itemName, recipe: item.recipes[recipeIndex] }
}
