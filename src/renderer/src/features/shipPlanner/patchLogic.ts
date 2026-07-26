import { SHIP_PARTS_BY_KEY, patchesForFamily } from './data'
import { itemExists } from '../../data/itemInfo'
import type { PatchDef } from './types'

/** Hull frames never carry PatchSlots in the source data — only SHIP_PARTS_BY_KEY entries can. */
export function patchSlotsForKey(key: string): number {
  return SHIP_PARTS_BY_KEY[key]?.stats.patchSlots?.value ?? 0
}

/**
 * Every patch this part key can accept, deduped across its patchFamilies and
 * sorted by tier — excluding any patch with no crafting-cost data yet, the
 * same "hide, don't flag" policy PartCatalog.tsx already applies to parts
 * (see docs/V2-ROADMAP.md — the 9 Weapon patches currently have no recipe
 * in items.json).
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
