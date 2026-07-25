import { HULL_FRAMES_BY_KEY } from './data'
import { itemValue, itemCraftWeight, bestRecipeInputs } from '../../data/itemInfo'

// Totals always have a real accumulated number per stat (defaulting to 0),
// unlike a single piece's HullStats where `steering: null` means "no data
// for this piece" — so this is its own shape, not `HullStats` reused as-is.
export interface HullTotals {
  sp: number
  frame: number
  weight: number
  hull: number
  steering: number
  heatCap: number
  heatCond: number
  deco: number
  totalPieceCount: number
  /** Sum of quantities for pieces whose stats are null — totals above don't include their contribution. */
  statsPendingPieceCount: number
  totalCraftValue: number
  /** items.json's crafting-logistics weight (SU), distinct from the `weight` ship-design stat above. */
  totalCraftWeight: number
  /** Direct recipe inputs (one level), aggregated across every placed piece's best recipe, scaled by quantity. */
  materialsNeeded: Record<string, number>
}

/**
 * Sums every numeric stat across a build's placed hull pieces.
 *
 * DOCUMENTED ASSUMPTION: the source data doesn't state whether these stats
 * sum, average, or combine some other way in-game — summing is the
 * simplest, most transparent default (same spirit as Base Planner's
 * power/material totals), flagged here for correction if it turns out
 * in-game combination works differently.
 */
export function computeHullTotals(pieces: Record<string, number>): HullTotals {
  const totals: HullTotals = {
    sp: 0,
    frame: 0,
    weight: 0,
    hull: 0,
    steering: 0,
    heatCap: 0,
    heatCond: 0,
    deco: 0,
    totalPieceCount: 0,
    statsPendingPieceCount: 0,
    totalCraftValue: 0,
    totalCraftWeight: 0,
    materialsNeeded: {}
  }

  for (const [key, qty] of Object.entries(pieces)) {
    if (qty <= 0) continue
    const frame = HULL_FRAMES_BY_KEY[key]
    if (!frame) continue // stale key (catalog changed since this build was saved) -- skip rather than throw

    totals.totalPieceCount += qty
    totals.totalCraftValue += itemValue(frame.itemName) * qty
    totals.totalCraftWeight += itemCraftWeight(frame.itemName) * qty

    if (frame.stats) {
      totals.sp += frame.stats.sp * qty
      totals.frame += frame.stats.frame * qty
      totals.weight += frame.stats.weight * qty
      totals.hull += frame.stats.hull * qty
      totals.steering += (frame.stats.steering ?? 0) * qty
      totals.heatCap += frame.stats.heatCap * qty
      totals.heatCond += frame.stats.heatCond * qty
      totals.deco += frame.stats.deco * qty
    } else {
      totals.statsPendingPieceCount += qty
    }

    const inputs = bestRecipeInputs(frame.itemName)
    for (const [material, inputQty] of Object.entries(inputs)) {
      totals.materialsNeeded[material] = (totals.materialsNeeded[material] ?? 0) + inputQty * qty
    }
  }

  return totals
}
