import { statLabel } from './statLabels'
import type { PatchEffect } from './types'

/**
 * A patch effect as a short human-readable string, e.g. "System Requirements: -15%".
 *
 * Shared by the per-build patch panel (AddedPartsList) and the Preferred
 * Patch Loadout manager, which describe the same effects in the same words —
 * it started as a local helper in the former and moved here when the second
 * consumer appeared.
 *
 * A null statKey means FTL fuel/jump range — the only remaining mechanic
 * this planner doesn't model at all (mining loot-table odds now have real
 * tracked stats — see statLabels.ts).
 */
export function describeEffect(e: PatchEffect): string {
  if (e.statKey === null) return 'No effect on any stat this planner tracks (FTL fuel/jump range isn’t modeled here, not a bug)'
  const sign = e.value > 0 ? '+' : ''
  return `${statLabel(e.statKey)}: ${sign}${e.value}${e.unit}`
}
