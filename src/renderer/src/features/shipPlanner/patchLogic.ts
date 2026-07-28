import { PATCHES_BY_KEY, SHIP_PARTS_BY_KEY, patchesForFamily } from './data'
import { itemExists } from '../../data/itemInfo'
import { isItemOwned, useBlueprintOwnershipStore } from '../craftingCalculator/blueprintStore'
import { patchSource } from './patchAvailability'
import type { PatchAllocation, PatchDef } from './types'

/** Hull frames never carry PatchSlots in the source data — only SHIP_PARTS_BY_KEY entries can. */
export function patchSlotsForKey(key: string): number {
  return SHIP_PARTS_BY_KEY[key]?.stats.patchSlots?.value ?? 0
}

/**
 * Every patch this part key can accept, deduped across its patchFamilies and
 * sorted by name then tier (see patchesForFamily) — excluding any patch with
 * no cost data at all (craftable via ITEMS or a known non-craftable item via
 * RAW_INFO), the same "hide, don't flag" policy PartCatalog.tsx already
 * applies to parts. Every current patch has real (if non-craftable) cost
 * data, so this doesn't currently exclude anything — it's a guard against a
 * future catalog gap, not evidence one exists today.
 */
export function compatiblePatchesForKey(key: string): PatchDef[] {
  const part = SHIP_PARTS_BY_KEY[key]
  if (!part?.patchFamilies) return []
  const seen = new Set<string>()
  const out: PatchDef[] = []
  for (const family of part.patchFamilies) {
    for (const patch of patchesForFamily(family)) {
      // `'unimplemented'` patches are dropped here rather than shown greyed
      // out: they are for combat, which the game has not shipped, so there is
      // nothing for the player to decide about them yet. See patchSource().
      if (seen.has(patch.key) || !itemExists(patch.itemName) || patchSource(patch) === 'unimplemented') continue
      seen.add(patch.key)
      out.push(patch)
    }
  }
  return out
}

/**
 * Assign `patchKey` to a slot loadout, honouring the game's two stacking
 * rules at once.
 *
 * **One per group.** A module can hold only one *tier* of a given named
 * patch however many slots it has — equipping System III means no other
 * System patch, not "System III *and* System II". Player-confirmed. The
 * panel has always grouped patches visually, which reads as if it enforced
 * this, but it did not: three tiers could be ticked on a 3-slot module for
 * triple the effect, which is not a build the game can produce.
 *
 * Exclusivity keys on `PatchDef.group`, not `family`. Family is a
 * *compatibility* group — which parts accept the patch — and using it here
 * was a reported bug: it made every FTL patch conflict with every other, so
 * selecting Edge Explorer wiped Charted Skies. A Hi-Pi Mining Laser really
 * can carry Increased Output III and Mining Tier II at once.
 *
 * Selecting a patch therefore *replaces* its family-mate rather than being
 * rejected — picking System III when System I is on is a tier change, and
 * making the user untick the old one first would be busywork.
 *
 * **Slot cap.** After that replacement, the result must still fit `slots`.
 * Because a same-family swap is size-neutral, this only ever rejects
 * genuinely new families.
 */
export function withPatchAssigned(patchKeys: string[], patchKey: string, slots: number): string[] {
  const group = PATCHES_BY_KEY[patchKey]?.group
  if (!group) return patchKeys
  const kept = patchKeys.filter((k) => PATCHES_BY_KEY[k]?.group !== group)
  if (kept.length >= slots) return patchKeys // no room for a new group
  return [...kept, patchKey]
}

/** The patch a selection would displace — a *different tier of the same named patch* already fitted. For rendering, since assignment itself swaps rather than refuses. */
export function conflictingPatchFor(patchKeys: string[], patchKey: string): string | undefined {
  const group = PATCHES_BY_KEY[patchKey]?.group
  if (!group) return undefined
  return patchKeys.find((k) => k !== patchKey && PATCHES_BY_KEY[k]?.group === group)
}

/**
 * Drop any patch that shares a *group* (see PatchDef.group) with an earlier
 * one in the same loadout, keeping the first occurrence.
 *
 * Needed because the one-per-family rule was only enforced from the round
 * that added `withPatchAssigned` — builds saved before it can hold e.g.
 * System I + II + III on one module, a state the game cannot produce and
 * whose stats this planner would happily (and wrongly) sum. Applied on load
 * in the store's migrateBuild, so an old build is corrected once rather
 * than silently reporting inflated totals forever.
 *
 * Keeps the *first* rather than the highest tier deliberately: a tier
 * ordering would be a guess about which the player meant, and every affected
 * loadout is being corrected from an impossible state anyway. The panel
 * shows the result, so a different choice is one click away.
 *
 * A key the catalog doesn't know is **kept**, not dropped. It belongs to no
 * family so it can't collide, it contributes no stats (applyPatches skips
 * it), and dropping it would quietly destroy data when importing a build
 * saved against a newer catalog than this one.
 */
export function dedupePatchGroups(patchKeys: string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const key of patchKeys) {
    const group = PATCHES_BY_KEY[key]?.group
    if (group === undefined) {
      out.push(key)
      continue
    }
    if (seen.has(group)) continue
    seen.add(group)
    out.push(key)
  }
  return out
}

/**
 * Whether the player can actually fit this patch: crafted ones resolve
 * through normal item ownership (Permit/Blueprint Manager), dropped ones
 * through the explicit set they tick themselves.
 */
export function isPatchAvailable(patch: PatchDef): boolean {
  switch (patchSource(patch)) {
    case 'unimplemented':
      return false
    case 'drop':
      return useBlueprintOwnershipStore.getState().ownedDropPatches.has(patch.key)
    default:
      return isItemOwned(patch.itemName)
  }
}

/**
 * The patch allocations a part key should carry after its quantity changes
 * from `previousQty` to `qty`, given the player's preferred loadout.
 *
 * Two cases, and the boundary between them is the whole design:
 *
 * - **First placement** (`previousQty === 0`) — the part arrives carrying the
 *   default loadout across its full quantity. This is the case the feature
 *   exists for: equipping a Large Solar Panel should bring the Generator
 *   Patch: Power III you always put on one.
 * - **Growing an untouched default** — bumping 2 to 5 extends the existing
 *   allocation, but *only* when the build's current allocations are still
 *   exactly the default: one allocation, covering every unit, with the same
 *   patches. Anything else means the player has edited this part by hand, and
 *   an edit is never overwritten — a part they deliberately left unpatched
 *   stays unpatched, and a custom split stays split.
 *
 * Returns `null` when nothing should change, so the caller keeps its existing
 * allocations untouched rather than being handed a rebuilt copy.
 *
 * Unavailable patches are filtered out at apply time, not just at pick time:
 * a loadout is a standing preference, and the player may have un-ticked a
 * drop patch since setting it.
 */
export function defaultAllocationsFor(
  qty: number,
  previousQty: number,
  defaults: string[],
  existing: PatchAllocation[] | undefined
): PatchAllocation[] | null {
  const usable = defaults.filter((k) => {
    const patch = PATCHES_BY_KEY[k]
    return patch !== undefined && isPatchAvailable(patch)
  })
  if (usable.length === 0 || qty <= 0) return null

  const current = existing ?? []
  if (previousQty === 0 && current.length === 0) return [{ qty, patchKeys: usable }]

  const isUntouchedDefault =
    current.length === 1 &&
    current[0].qty === previousQty &&
    current[0].patchKeys.length === usable.length &&
    current[0].patchKeys.every((k) => usable.includes(k))
  if (isUntouchedDefault && qty > previousQty) return [{ qty, patchKeys: usable }]

  return null
}
