export interface Recipe {
  inputs: Record<string, number>
  output: number
  byproducts: Record<string, number>
  machine: string
  machineTime: string
  handTime: string | null
  power: string | null
  /**
   * Why this recipe exists in the data but can't actually be used. Both
   * values behave identically — gated behind the "Show unobtainable items"
   * settings toggle (see store/settings.ts), off by default — but they come
   * from two genuinely independent signals in the game data, so the reason
   * is recorded rather than collapsed:
   *
   * - `'cannotUnlock'` — the game tags this recipe unlockType 3
   *   (Cannot_Unlock): a real recipe row no player can obtain through any
   *   known means. Verified per-case, not assumed from the tag alone (e.g.
   *   Recycling is also unlockType 3 but is real, chance-based gameplay, so
   *   it's excluded entirely rather than tagged here).
   * - `'notImplemented'` — the item's own CDB description is prefixed
   *   `[NOT IMPL]`, marking a feature that was designed but never shipped.
   *
   * Measured overlap, which is why one flag can't stand in for the other:
   * of the 51 items carrying NOT IMPL, only **12** have unlockType 3
   * recipes. **26 have perfectly unlockable ones** (unlockType 0 or 1) and
   * 13 have no craft row at all. Power Shuttle is the reported example —
   * unlockType 0, so by recipe data it looks entirely obtainable, yet the
   * item does not exist in game. The description text is the only signal
   * that catches these.
   */
  tier?: 'cannotUnlock' | 'notImplemented'
}

export interface MinedFrom {
  node: string
  rarity: string
  qty: string
}

export interface ItemDef {
  category: string
  gameTier: number | null
  value: number
  weight: number
  minedFrom?: MinedFrom[]
  recipes: Recipe[]
  /** True for items with no real recipe/blueprint a player can ever obtain (every recipe is unlockType 3 Cannot_Unlock in the game's own data, e.g. debug-only Alloy X, or placeholder/unimplemented ship modules). Hidden from browsing/search entirely unless the "Show unobtainable items" settings toggle is on. */
  hidden?: boolean
}

export interface RawInfoDef {
  category: string
  value: number
  weight: number
  pending: boolean
}

export type ItemsMap = Record<string, ItemDef>
export type RawInfoMap = Record<string, RawInfoDef>

/** One flagged item's plan row inputs, keyed by item name. */
export interface PlanState {
  flagged: string[]
  selectedRecipe: Record<string, number>
  machineCounts: Record<string, number>
  breakdownEnabled: string[]
  craftOverride: Record<string, boolean>
  stock: Record<string, number>
  qty: Record<string, number>
}

export interface CraftingPlan {
  name: string
  state: PlanState
}

export interface PlansRegistry {
  activePlanId: string
  plans: Record<string, CraftingPlan>
}

/** One node of the illustrative "full breakdown" tree (see craftLogic.ts). */
export interface BreakdownNode {
  name: string
  qtyNeeded: number
  craftable: boolean
  children: BreakdownNode[]
  recipe?: Recipe
  acquireOnly?: boolean
  qtyFromStock?: number
  qtyToCraft?: number
}

/** One row of the authoritative "Prerequisite Crafts Required" table. */
export interface CraftRequiredRow {
  name: string
  needed: number
  have: number
  toCraft: number
  batches: number
  excess: number
  recipe: Recipe
}

export interface CraftsRequiredResult {
  craftsRequired: CraftRequiredRow[]
  materials: Record<string, number>
  byproducts: Record<string, number>
  totalByproductValue: number
  machineSeconds: Record<string, number>
  totalHandSeconds: number
  totalHybridSeconds: number
  allNames: Set<string>
}
