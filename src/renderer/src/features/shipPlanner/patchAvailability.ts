import { PATCHES } from './data'
import { ITEMS } from '../craftingCalculator/data'
import type { PatchDef } from './types'

/**
 * How a patch is obtained, which decides what gates it.
 *
 * - `'blueprint'` — has a real, unlockable crafting recipe, so the Blueprint
 *   Manager already governs it through ordinary item ownership. 37 patches.
 * - `'drop'` — has recipe rows, but every one is flagged unobtainable (the
 *   tier-III patches from refinements #28, two of them confirmed in the
 *   legendary survival-lair loot table). Genuinely obtainable, just not
 *   craftable, and nothing in the data says which a given player holds — so
 *   these get their own ownership set. 10 patches.
 * - `'unimplemented'` — no `items.json` entry at all. Exactly the 15 Weapon
 *   and Shield patches (Precision, Wild Shot, Sure Shot, Fast, Heavy — all
 *   three tiers each), which exist only in `rawInfo.json` as
 *   `Patch (Non-Craftable)`. They are for **combat, which the game has not
 *   shipped**, and the player has never seen one drop. Treated as
 *   unavailable rather than offered: not listed for ownership, and not
 *   offered when fitting a module.
 *
 * The three-way split needs no name matching — "has no crafting entry at
 * all" isolates exactly the 15, while Shield Patch: Tough I–III stay
 * `'blueprint'` because they do have recipes. **When combat ships, the one
 * change needed is to stop excluding `'unimplemented'`** in
 * `isPatchAvailable` and `dropOnlyPatches`; the classification itself
 * already describes them correctly.
 *
 * Deliberately kept in its own module rather than in patchLogic.ts, which is
 * where it started: patchLogic needs the ownership store to answer "is this
 * available", and the store needs this list to seed its default. Splitting
 * the *classification* (pure, data-only) from the *ownership lookup* is what
 * breaks that cycle.
 */
export type PatchSource = 'blueprint' | 'drop' | 'unimplemented'

export function patchSource(patch: PatchDef): PatchSource {
  const item = ITEMS[patch.itemName]
  if (!item) return 'unimplemented'
  // A recipe with any `tier` set is flagged unobtainable (cannotUnlock /
  // notImplemented / noKnownSource), so a patch whose every recipe is
  // flagged has no craft route left even though it has recipe rows.
  return item.recipes.some((r) => r.tier === undefined) ? 'blueprint' : 'drop'
}

/**
 * Every patch obtainable only as a drop — the set the drop-ownership UI
 * offers. Excludes `'unimplemented'`, so the combat patches don't appear.
 *
 * A function rather than a module-level const, and deliberately *without* a
 * memo: the ownership store reads this to seed its default and is itself
 * constructed at module load, before this module has finished initializing.
 * A `const` evaluated to `undefined` there; a `let` cache then failed
 * differently, throwing on its own temporal dead zone. Any module-level
 * mutable state is the wrong tool across an import cycle, and filtering 62
 * items on each call is not worth protecting against.
 *
 * The body must also stay free of anything imported from `itemInfo`, which
 * imports the ownership store — closing the cycle back on itself. Guarding
 * with `itemExists()` used to do exactly that, and it was redundant besides:
 * `patchSource(p) === 'drop'` is only reachable when `ITEMS[p.itemName]`
 * exists, which is the case `itemExists` was there to exclude. Only the entry
 * order made it visible — importing this module first evaluates the store
 * before `itemInfo`, so the binding was still in its temporal dead zone, and
 * `patchAvailability.test.ts` was the one entry point that did that.
 */
export function dropOnlyPatches(): PatchDef[] {
  return PATCHES.filter((p) => patchSource(p) === 'drop')
}
