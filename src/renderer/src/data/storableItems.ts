import { ITEMS, RAW_INFO } from '../features/craftingCalculator/data'
import { isItemVisible } from '../features/craftingCalculator/dataAccess'

/**
 * Read-only cross-feature reference-data boundary, same convention as
 * machineRecipes.ts — basePlanner reads craftingCalculator's item catalog
 * through here for the Warehouse/Cistern item pickers, never through
 * craftingCalculator/store.ts or craftLogic.ts directly.
 */

const LIQUID_CATEGORY = 'Gathering · Liquid'

/** Whether an item/material is one of the game's liquids (Water, Ethanol, Sulphuric Acid, ...) -- the one category the Cistern stores and every other storage building (Warehouse) can't. */
export function isLiquidItem(name: string): boolean {
  return (ITEMS[name]?.category ?? RAW_INFO[name]?.category) === LIQUID_CATEGORY
}

/**
 * Every storable item/material name the player could plausibly label a
 * Warehouse or Cistern slot with — the union of craftingCalculator's
 * craftable items and raw materials, split by isLiquidItem. Hidden/
 * unobtainable ITEMS entries are excluded unless "Show unobtainable items"
 * is on, same visibility rule the rest of the app applies (RAW_INFO has no
 * such flag to check).
 */
export function storableItemNames(filter: 'liquidOnly' | 'excludeLiquids'): string[] {
  const names = new Set<string>([...Object.keys(ITEMS), ...Object.keys(RAW_INFO)])
  return Array.from(names)
    .filter((n) => !ITEMS[n] || isItemVisible(n))
    .filter((n) => (filter === 'liquidOnly' ? isLiquidItem(n) : !isLiquidItem(n)))
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
}
