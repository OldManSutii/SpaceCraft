import { ITEMS } from '../features/craftingCalculator/data'
import { recipeGain, recipeKey, recipeFromKey, isItemVisible, isRecipeAvailable } from '../features/craftingCalculator/dataAccess'
import { parseDuration } from '../features/craftingCalculator/format'
import type { Recipe } from '../features/craftingCalculator/types'

/**
 * Read-only cross-feature reference-data boundary. basePlanner (and later
 * shipPlanner) reads craftingCalculator's item/recipe data through here,
 * never through craftingCalculator/store.ts or craftLogic.ts directly.
 */

interface MachineRecipeEntry {
  itemName: string
  recipeIndex: number
  recipe: Recipe
}

// Excludes hidden items/Cannot_Unlock recipes (e.g. a debug-only, zero-input
// Alloy X Casing recipe on the Assembler) unless the "Show unobtainable
// items" toggle is on -- without this, "best output/hr" recommendations
// here could suggest content no player can actually produce.
function entriesForMachine(machineName: string): MachineRecipeEntry[] {
  const out: MachineRecipeEntry[] = []
  for (const itemName of Object.keys(ITEMS)) {
    if (!isItemVisible(itemName)) continue
    ITEMS[itemName].recipes.forEach((recipe, recipeIndex) => {
      if (recipe.machine === machineName && isRecipeAvailable(recipe)) out.push({ itemName, recipeIndex, recipe })
    })
  }
  return out
}

/** Every recipe (across every item) craftable on the given machine. */
export function recipesForMachine(machineName: string): Recipe[] {
  return entriesForMachine(machineName).map((e) => e.recipe)
}

export interface RecipeOption {
  /** Stable identifier (craftingCalculator's recipeKey scheme) -- what a Base Planner RecipeConfig field's value is set to. */
  key: string
  itemName: string
  recipeIndex: number
  recipe: Recipe
}

/** Every currently-visible/available recipe option craftable on the given machine, for a per-instance recipe picker (roadmap Item 2a). */
export function recipeOptionsForMachine(machineName: string): RecipeOption[] {
  return entriesForMachine(machineName).map(({ itemName, recipeIndex, recipe }) => ({
    key: recipeKey(itemName, recipeIndex),
    itemName,
    recipeIndex,
    recipe
  }))
}

/** Raw output quantity/hour for one specific recipe -- 0 if machineTime is missing/invalid (never divides by zero). */
export function outputPerHour(recipe: Recipe): number {
  const seconds = parseDuration(recipe.machineTime)
  return seconds > 0 ? recipe.output * (3600 / seconds) : 0
}

/** Every input item's consumption rate/hour for one recipe -- {} if machineTime is missing/invalid, mirroring outputPerHour's own guard. */
export function inputRatesPerHour(recipe: Recipe): Record<string, number> {
  const seconds = parseDuration(recipe.machineTime)
  if (seconds <= 0) return {}
  const rates: Record<string, number> = {}
  for (const [name, qty] of Object.entries(recipe.inputs)) rates[name] = qty * (3600 / seconds)
  return rates
}

/** Parses a recipe's power-cost field (e.g. "4 MA·s", from craftingCalculator's items.json) into a plain number -- null if unmodeled (Factory, Bottling Plant, and most Chemical Factory recipes have no autoPowerCost at all in the game's own data; Crystallizer and Smelter are fully/mostly covered) or unparseable. parseFloat stops at the first non-numeric character, so the unit suffix doesn't need stripping separately. */
export function recipePower(recipe: Recipe): number | null {
  if (!recipe.power) return null
  const n = parseFloat(recipe.power)
  return Number.isNaN(n) ? null : n
}

/**
 * Resolves a recipeKey (as stored in a RecipeConfig-driven placed building's
 * settings field, see recipeOptionsForMachine) back to its item name and
 * output/hour (roadmap Item 2b's combined-output/"feeds into" view). Null
 * for an empty/unselected or stale key, so callers can skip it silently.
 */
export function outputRateForRecipeKey(key: string | undefined): { itemName: string; perHour: number } | null {
  if (!key) return null
  const resolved = recipeFromKey(key)
  if (!resolved) return null
  return { itemName: resolved.itemName, perHour: outputPerHour(resolved.recipe) }
}

/**
 * Resolves a recipeKey back to its full {itemName, recipe} — the superset of
 * outputRateForRecipeKey's {itemName, perHour}, for callers that need the whole recipe (e.g. to
 * sum *input* consumption too, not just output). Never called directly on craftingCalculator's
 * own recipeFromKey from outside this module — see this file's own boundary doc comment.
 */
export function recipeForKey(key: string | undefined): { itemName: string; recipe: Recipe } | null {
  if (!key) return null
  return recipeFromKey(key)
}

/**
 * Resolves a Smelter's per-instance `settings.material` label (e.g. "Iron Ore", "B-Titanium
 * Ingot") to its actual recipe. Smelter uses a `variant`-type building config for its own build
 * cost by material tier (Ore/Nuggets/Alloys), not the `recipe`-type RecipeConfig every other
 * crafting building uses — its per-instance material choice never picks a recipeKey the way
 * Assembler's field does, so a plain recipeForKey lookup can't resolve it.
 *
 * The label is either the recipe's single input name (Ore/Nuggets tiers, e.g. "Iron Ore" ->
 * Iron Ingot) or its output item name (Alloys tier, whose recipes take several inputs and are
 * named after their result, e.g. "B-Titanium Ingot" <- Titanium Ingot + Vanadium Ingot) — both
 * forms are exactly what buildings.json's own `config.options[tier].materials` keys already show
 * the player, so this re-derives the same label from each Smelter recipe rather than needing a
 * separate lookup table that could drift from it.
 */
export function smelterRecipeForMaterial(material: string | undefined): RecipeOption | null {
  if (!material) return null
  for (const o of recipeOptionsForMachine('Smelter')) {
    const inputs = Object.keys(o.recipe.inputs)
    const label = inputs.length === 1 ? inputs[0] : o.itemName
    if (label === material) return o
  }
  return null
}

/** Resolves a recipeKey back to its recipe's power-cost value (see recipePower) — null for an empty/unselected/stale key, or a recipe whose power just isn't modeled in the source data. */
export function recipePowerForKey(key: string | undefined): number | null {
  if (!key) return null
  const resolved = recipeFromKey(key)
  if (!resolved) return null
  return recipePower(resolved.recipe)
}

/**
 * "Best" = highest profit/hour (recipeGain, the same metric
 * craftingCalculator's own bestRecipeIndex() uses), not raw output
 * qty/hour — comparable across different items on the same machine.
 * perHour in the return value is the raw output quantity/hour, for
 * display (e.g. "12 Steel Ingot/hr"); gain/hour is internal-only, used
 * just to rank candidates.
 */
export function bestOutputPerHour(
  machineName: string
): { itemName: string; recipe: Recipe; perHour: number } | null {
  let best: { itemName: string; recipe: Recipe; perHour: number; gainPerHour: number } | null = null

  for (const { itemName, recipe } of entriesForMachine(machineName)) {
    const seconds = parseDuration(recipe.machineTime)
    if (seconds <= 0) continue // bad/missing machineTime — skip, don't divide by zero
    const perHour = outputPerHour(recipe)
    const gainPerHour = recipeGain(ITEMS[itemName], recipe) * (3600 / seconds)
    if (!best || gainPerHour > best.gainPerHour) {
      best = { itemName, recipe, perHour, gainPerHour }
    }
  }

  return best ? { itemName: best.itemName, recipe: best.recipe, perHour: best.perHour } : null
}

/**
 * Explicit alias table, not a fuzzy/string-equality matcher, so a future
 * rename on either side fails loudly (missing key) instead of silently
 * breaking the join. Full 1:1 coverage of every crafting machine —
 * "Xenic Farm" maps to "Seed Extractor" since that's the building that
 * houses it (see MANUAL_OPERATION_MACHINES below).
 */
export const BUILDING_TO_MACHINE: Record<string, string> = {
  Smelter: 'Smelter',
  Assembler: 'Assembler',
  Factory: 'Factory',
  'Chemical Factory': 'Chemical Factory',
  Crystallizer: 'Crystallizer',
  'Bottling Plant': 'Bottling Plant',
  'Xenic Farm': 'Seed Extractor'
}

/**
 * Machines that must be manually operated by the player (equivalent to
 * hand-crafting) rather than running passively/automatically once placed
 * — each Xenic Farm houses a Seed Extractor that requires manual
 * operation, despite its recipes carrying a `machineTime` in the data
 * (that field describes craft speed, not automation). Consumers must NOT
 * treat these as automated production lines: the active-base ->
 * Crafting Calculator machine-count sync must exclude them (machineCounts
 * represents parallel automated throughput, which doesn't apply here),
 * and any output/hr UI must label these as requiring manual operation,
 * not a guaranteed passive rate.
 */
export const MANUAL_OPERATION_MACHINES: ReadonlySet<string> = new Set(['Seed Extractor'])
