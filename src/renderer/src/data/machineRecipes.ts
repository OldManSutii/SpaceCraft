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
