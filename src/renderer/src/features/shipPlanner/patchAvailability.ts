import { PATCHES } from './data'
import { itemExists } from '../../data/itemInfo'
import { ITEMS } from '../craftingCalculator/data'
import type { PatchDef } from './types'

/**
 * How a patch is obtained, which decides what gates it.
 *
 * - `'blueprint'` — has a real, unlockable crafting recipe, so the Blueprint
 *   Manager already governs it through ordinary item ownership. 37 patches.
 * - `'drop'` — no craftable route. Two shapes, both genuinely obtainable in
 *   game and so deliberately *not* treated as unobtainable: 15 carry no
 *   `items.json` entry at all (every Weapon and Shield patch — they live in
 *   `rawInfo.json` as `Patch (Non-Craftable)` and each carries a CDB
 *   `lootLevel` of 3–8, the game's own drop signal), and 10 have recipes
 *   that are all flagged unobtainable (the tier-III patches from refinements
 *   #28, two of which are confirmed in the legendary survival-lair loot
 *   table). Nothing in the data says which of these a given player holds, so
 *   they get their own ownership set.
 *
 * Deliberately kept in its own module rather than in patchLogic.ts, which is
 * where it started: patchLogic needs the ownership store to answer "is this
 * available", and the store needs this list to seed its default. Splitting
 * the *classification* (pure, data-only) from the *ownership lookup* is what
 * breaks that cycle.
 */
export type PatchSource = 'blueprint' | 'drop'

export function patchSource(patch: PatchDef): PatchSource {
  const item = ITEMS[patch.itemName]
  if (!item) return 'drop'
  // A recipe with any `tier` set is flagged unobtainable (cannotUnlock /
  // notImplemented / noKnownSource), so a patch whose every recipe is
  // flagged has no craft route left even though it has recipe rows.
  return item.recipes.some((r) => r.tier === undefined) ? 'blueprint' : 'drop'
}

let dropOnlyCache: PatchDef[] | null = null

/**
 * Every patch with no craftable route — the set the drop-ownership UI offers.
 *
 * A lazily-computed function rather than a module-level const, because the
 * ownership store reads it to seed its own default and is itself constructed
 * at module load: as a const it evaluated to `undefined` there, since this
 * module had not finished initializing when the store's initializer ran.
 * Computing on first call defers it past every module's load.
 */
export function dropOnlyPatches(): PatchDef[] {
  dropOnlyCache ??= PATCHES.filter((p) => itemExists(p.itemName) && patchSource(p) === 'drop')
  return dropOnlyCache
}
