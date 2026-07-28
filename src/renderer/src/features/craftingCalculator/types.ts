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
   * - `'noKnownSource'` — the craft's unlockType is 1: no permit grants it
   *   and it isn't a blueprint drop either, so nothing in the data says how
   *   a player would ever obtain it. All 16 are tier-III Patches, Barrier/
   *   Heavy Shields or Thermite; three carry a `PH` (placeholder) craft id,
   *   one already reads `[NOT IMPL]`, and Thermite's only input (Aluminum
   *   Powder) is itself unimplemented with no recipe at all. Player-confirmed
   *   as unobtainable — the same player holds four *other* tier-III patches,
   *   all of which are ordinary unlockType-2 blueprints.
   *
   * Measured overlap, which is why one flag can't stand in for the other:
   * of the 51 items carrying NOT IMPL, only **12** have unlockType 3
   * recipes. **26 have perfectly unlockable ones** (unlockType 0 or 1) and
   * 13 have no craft row at all. Power Shuttle is the reported example —
   * unlockType 0, so by recipe data it looks entirely obtainable, yet the
   * item does not exist in game. The description text is the only signal
   * that catches these.
   */
  tier?: 'cannotUnlock' | 'notImplemented' | 'noKnownSource'
  /**
   * How a player obtains this recipe, from the game's own `unlockType` enum
   * (see permits.ts and docs/V2-ROADMAP.md):
   *  - `'permit'` — granted by one or more character Permits, managed in the
   *    Permit Manager. 260 recipes.
   *  - `'blueprint'` — an individual Blueprint item drop, managed in the
   *    Blueprint Manager. 68 recipes.
   *  - `'default'` — craftable from the start. Currently unused: the 15
   *    recipes once tagged this way were the ones the game marks
   *    permit-unlocked while no obtainable permit grants them, and treating
   *    that as "free" was backwards. A recipe nothing unlocks has no route
   *    to it, which is what a player confirmed for "Long Haul Booster", LR
   *    "Speedster" and "Silent Thruster" — none exist in game. Kept in the
   *    union because a genuinely start-available recipe is a coherent thing
   *    for a future data pull to contain.
   *  - `'cannotUnlock'` / `'noKnownSource'` — not obtainable; see `tier`.
   */
  unlockSource?: 'permit' | 'blueprint' | 'default' | 'cannotUnlock' | 'noKnownSource'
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
  /** Display order for the plan picker — `plans` is keyed by id, whose order can't be
   *  rearranged. Optional so a registry persisted before this field reconciles cleanly;
   *  see reconcileOrder in lib/registryOrder.ts. */
  planOrder?: string[]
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
