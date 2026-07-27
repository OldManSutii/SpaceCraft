import { ITEMS, RAW_INFO } from '../features/craftingCalculator/data'
import { bestOwnedRecipeIndex } from '../features/craftingCalculator/blueprintStore'

/**
 * Read-only cross-feature reference-data boundary (sibling to
 * machineRecipes.ts). Generic per-item lookups over craftingCalculator's
 * ITEMS, for features that need "what does this item cost/weigh" without
 * caring about machines/recipes specifically.
 */

export function itemValue(itemName: string): number {
  return ITEMS[itemName]?.value ?? RAW_INFO[itemName]?.value ?? 0
}

/** items.json's own weight (crafting/logistics SU) — distinct from any in-game "ship weight" stat a feature might track separately. */
export function itemCraftWeight(itemName: string): number {
  return ITEMS[itemName]?.weight ?? RAW_INFO[itemName]?.weight ?? 0
}

/**
 * Whether this item has real cost/weight data behind it — craftable (ITEMS)
 * or a known non-craftable item with confirmed data (RAW_INFO, not a
 * `pending` stub). A pending stub means the name is recognized but its
 * value/weight aren't actually known yet, so it doesn't count as "exists"
 * for callers gating on cost data (e.g. PartCatalog hiding parts with none).
 */
export function itemExists(itemName: string): boolean {
  return !!ITEMS[itemName] || (!!RAW_INFO[itemName] && !RAW_INFO[itemName].pending)
}

/** Every craftable item name plus every raw-material name — the full universe of things Crafting Calculator knows about, for features (e.g. overlay inventory OCR) that need to recognize item names in arbitrary text. */
export function allKnownItemNames(): string[] {
  return [...Object.keys(ITEMS), ...Object.keys(RAW_INFO)]
}

/** Direct recipe inputs (one level, not a recursive breakdown) for an item's best owned recipe. */
export function bestRecipeInputs(itemName: string): Record<string, number> {
  const item = ITEMS[itemName]
  if (!item) return {}
  return item.recipes[bestOwnedRecipeIndex(itemName)]?.inputs ?? {}
}
