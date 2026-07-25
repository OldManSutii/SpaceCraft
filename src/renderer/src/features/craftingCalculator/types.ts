export interface Recipe {
  inputs: Record<string, number>
  output: number
  byproducts: Record<string, number>
  machine: string
  machineTime: string
  handTime: string | null
  power: string | null
  /** 'cannotUnlock' = the game's own data tags this recipe unlockType 3 (Cannot_Unlock) — a real recipe row that no player can obtain through any known means (verified per-case, not assumed from the tag alone: e.g. Recycling is also tagged unlockType 3 but is real, chance-based gameplay, so it's excluded entirely rather than tagged here). Gated behind the "Show unobtainable items" settings toggle (see store/settings.ts), off by default. */
  tier?: 'cannotUnlock'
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
