import { ITEMS, RAW_INFO } from './data'
import { useSettingsStore } from '../../store/settings'
import type { ItemDef, Recipe } from './types'

export const TIER_COLORS: Record<number, string> = {
  0: 'var(--text-muted)',
  1: 'var(--teal)',
  2: 'var(--steel)',
  3: 'var(--violet)',
  4: 'var(--amber)',
  5: 'var(--green)'
}

/**
 * Whether a plan should break this item down into a recipe, rather than
 * treating it as something you go and acquire.
 *
 * Having an ITEMS entry isn't sufficient: an item can carry recipe rows that
 * are all self-referential (see selfReferentialRecipe), which means the data
 * describes no way to actually *produce* it. Brine Water is the real case —
 * its one and only recipe is unbottling a Brine Water Bottle, which itself
 * takes 10x Brine Water. Left "craftable", a plan for it recursed into the
 * bottle, hit craftLogic's cycle guard, and emerged demanding the very Brine
 * Water it was supposed to be making.
 *
 * It is of course obtainable — from Brine Water Geysers and Brine Pools,
 * which the data already records in `minedFrom`. Reporting it as
 * not-craftable is what makes the plan say "go gather this", which is the
 * true answer. Exactly one item in the current catalog is affected.
 */
export function isCraftable(name: string): boolean {
  return !!ITEMS[name] && hasUsableRecipe(name)
}

/** True when at least one of an item's recipes can actually produce it (see selfReferentialRecipe). */
export function hasUsableRecipe(name: string): boolean {
  const item = ITEMS[name]
  if (!item) return false
  return item.recipes.some((r, i) => isRecipeAvailable(r) && !isRecipeSelfReferential(name, i))
}

/** Whether an item should currently be browsable/searchable — see ItemDef.hidden and store/settings.ts. */
export function isItemVisible(name: string): boolean {
  return !ITEMS[name]?.hidden || useSettingsStore.getState().showUnobtainable
}

/** Whether a recipe should currently be considered for cost calculation/selection — see Recipe.tier and store/settings.ts. */
export function isRecipeAvailable(recipe: Recipe): boolean {
  // Both tier values mean "real row in the data, not actually obtainable" and
  // share the one toggle; they differ only in which signal proved it (see
  // Recipe.tier).
  if (recipe.tier !== undefined) return useSettingsStore.getState().showUnobtainable
  return true
}

/**
 * Can `name` be obtained without already having `target`?
 *
 * "Obtained", not "crafted": an item with `minedFrom` entries can simply be
 * gathered, so it bottoms out as available regardless of what its recipes
 * happen to need. That distinction is what makes this check usable at all —
 * see selfReferentialRecipe() for why a purely recipe-based reading
 * over-fires.
 *
 * `stack` carries the chain currently being explored so a recipe can't
 * justify itself through a loop. Hitting something already on the stack
 * doesn't prove the item unobtainable, only that *this* path can't bottom
 * out, so it fails that branch and lets sibling recipes still succeed.
 */
function obtainableWithout(target: string, name: string, stack: Set<string>): boolean {
  if (name === target) return false
  const item = ITEMS[name]
  if (!item) return true // raw material or unknown: nothing to recurse into
  if (item.minedFrom && item.minedFrom.length > 0) return true // gatherable, recipes irrelevant
  if (stack.has(name)) return false
  const next = new Set(stack).add(name)
  return item.recipes.some((r) => isRecipeAvailable(r) && Object.keys(r.inputs).every((m) => obtainableWithout(target, m, next)))
}

/**
 * True when a recipe can't actually produce `itemName` from scratch, because
 * one of its inputs can only be obtained by having `itemName` already.
 *
 * The motivating case is the game's unbottling rows: `Sulphuric Acid <- 1x
 * Sulphuric Acid Bottle => 10` looks like a spectacular deal to recipeGain
 * (ten units out for one in) and beat the real `Chemical Factory <- Water +
 * Sulfur` route, but the bottle is itself made from 10x Sulphuric Acid.
 * craftLogic's cycle detection stopped it from hanging, so the symptom was a
 * quietly wrong materials list rather than a crash.
 *
 * Deliberately *not* implemented as "does any input transitively mention
 * this item", which over-fires badly: Water has a recipe from Sulphuric
 * Acid, so that reading would condemn `Sulphuric Acid <- Water + Sulfur`
 * too and leave the item with no usable recipe at all. The question is
 * whether an input can be obtained *by some route that doesn't need the
 * output* — and gathering counts as such a route, which is what rescues
 * Water here.
 *
 * Unbottling is still a legitimate action in game — if you already have full
 * bottles, emptying one is a real way to get the fluid. It just isn't a
 * production route from raw materials, so this only removes it from
 * automatic selection; it stays manually selectable.
 */
function selfReferentialRecipe(itemName: string, recipe: Recipe): boolean {
  return !Object.keys(recipe.inputs).every((m) => obtainableWithout(itemName, m, new Set([itemName])))
}

let selfRefCache: Record<string, boolean> = {}

/**
 * Memoized selfReferentialRecipe() by recipeKey — exported for the one
 * recipe-selection path that doesn't go through availableRecipeEntries
 * (bestOwnedRecipeIndex, which filters by ownership over the raw list).
 */
export function isRecipeSelfReferential(itemName: string, index: number): boolean {
  const item = ITEMS[itemName]
  const recipe = item?.recipes[index]
  if (!recipe) return false
  const key = recipeKey(itemName, index)
  if (selfRefCache[key] === undefined) selfRefCache[key] = selfReferentialRecipe(itemName, recipe)
  return selfRefCache[key]
}

/**
 * A recipe's [originalIndex, recipe] pairs, currently-usable ones only —
 * indices are preserved (not renumbered) since they're a stable addressing
 * scheme (see recipeKey).
 *
 * Two independent filters, each falling back to the wider set if it would
 * otherwise leave nothing, so callers never end up with no candidate:
 * availability (see isRecipeAvailable) and self-reference (see
 * selfReferentialRecipe). The self-reference fallback is load-bearing for
 * gathered-only fluids like Brine Water, whose *only* recipe is unbottling —
 * there's no alternative to promote, and craftLogic's own cycle detection
 * already terminates that branch.
 */
function availableRecipeEntries(item: ItemDef, itemName?: string): [number, Recipe][] {
  const all = item.recipes.map((r, i): [number, Recipe] => [i, r])
  const entries = all.filter(([, r]) => isRecipeAvailable(r))
  const available = entries.length > 0 ? entries : all
  if (itemName === undefined) return available
  const usable = available.filter(([i]) => !isRecipeSelfReferential(itemName, i))
  return usable.length > 0 ? usable : available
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
// lot (tier grouping, dot colors throughout the plan panel). Depends on
// which recipes are currently available (see isRecipeAvailable), so the
// cache must be dropped whenever that changes.
let depthCache: Record<string, number> = {}
useSettingsStore.subscribe((state, prevState) => {
  if (state.showUnobtainable !== prevState.showUnobtainable) {
    depthCache = {}
    // Self-reference is decided over the *available* recipe graph, so the
    // toggle can change a verdict too (a route may only exist via a recipe
    // that is currently gated).
    selfRefCache = {}
  }
})

export function depthOf(name: string): number {
  // No usable recipe means it's gathered, not the end of a crafting chain —
  // depth 1 alongside other acquired materials, rather than a depth measured
  // through a route the plan will never take (see isCraftable).
  if (ITEMS[name] && !hasUsableRecipe(name)) return 1
  if (ITEMS[name]) {
    if (depthCache[name] !== undefined) return depthCache[name]
    depthCache[name] = 1
    let minT = Infinity
    availableRecipeEntries(ITEMS[name], name).forEach(([, r]) => {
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
  availableRecipeEntries(item, name).forEach(([i, r]) => {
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
