import { SHIP_PARTS_BY_KEY, patchesForFamily } from './data'
import { itemExists } from '../../data/itemInfo'
import type { PatchDef } from './types'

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
      if (seen.has(patch.key) || !itemExists(patch.itemName)) continue
      seen.add(patch.key)
      out.push(patch)
    }
  }
  return out
}
