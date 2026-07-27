export interface HullStats {
  sp: number
  frame: number
  weight: number
  hull: number
  /** Confirmed absent from every Hull frame item in the game's own data — not a gap. Steering only exists on Engine/Wing parts (see ShipPartDef). */
  steering: null
  heatCap: number
  /** Hand-authored per item in the game's own data, not derivable from other stats — see docs/V2-ROADMAP.md. */
  partsHeatInterface: number
  heatCond: number
  deco: number
}

export interface HullFrameDef {
  key: string
  /** Matches a craftingCalculator ITEMS key exactly — cost/value/weight are looked up live, not duplicated here. May not exist in ITEMS (see itemInfo.ts's graceful fallback) for a couple of items with no recipe sourced yet. */
  itemName: string
  material: string
  variant: string
  /** null = no stat coverage — none currently, kept nullable for forward-compat if a new material appears before its stats are sourced. */
  stats: HullStats | null
  /** True for content the game's own data tags unlockType 3 (Cannot_Unlock) -- no player can obtain it through any known means (the entire "Alloy X" material). Set here rather than looked up from craftingCalculator's ITEMS[itemName].hidden because a couple of these items have no ITEMS entry at all (no recipe data exists for them whatsoever). Hidden from the part catalog unless the "Show unobtainable items" settings toggle is on. */
  hidden?: boolean
}

export interface StatValue {
  value: number
  unit: string
}

/** A non-Hull ship part's raw stat bag: whatever fields the source data exposes for it, normalized to camelCase keys but otherwise unmodified. An empty `stats` object is a confirmed fact for a handful of items (Ammunition, Module, a few others) — the game's own data carries no function/combat stats for them, not a data-collection gap. */
export interface ShipPartDef {
  key: string
  itemName: string
  category: string
  stats: Record<string, StatValue>
  /** Only set for items with distinct mining/attack fire modes carrying different stats — the 2 dual-purpose Missile Launchers, plus Crude/Simple Mining Laser (which also carry a Mine skill's stats alongside a MinerAttack combat skill). See docs/V2-ROADMAP.md. */
  modes?: Record<string, Record<string, StatValue>>
  /** True for content the game's own data tags unlockType 3 (Cannot_Unlock) -- currently a handful of ship modules whose only recipe is an unimplemented placeholder (one routed through a machine literally called "Uncraftable" in the source data). Hidden from the part catalog unless the "Show unobtainable items" settings toggle is on. */
  hidden?: boolean
  /**
   * Set only for items whose CDB `itemTag` carries the `InstallOnce` flag
   * (bit 0 of the tag's `flags` field — confirmed via the tag sheet's own
   * column schema, `"10:InstallOnce"`), the game's own "a ship can't have
   * more than one of these" rule. Confirmed set on exactly two tags: "FTL
   * Engine" (the 6 real engine items, not the Mag-Plasma Tanks/Cosmic
   * Navigator that share the "FTL Module" category but not the tag) and
   * "Shield" (all 8 real shield items, not the unimplemented Magnetokinetic
   * Shield Generator, which carries no tag in the source data at all). See
   * docs/V2-ROADMAP.md for full provenance.
   */
  installOnceTag?: string
  /**
   * Which Patch families (see patches.ts) this part accepts, computed once
   * from confirmed stat-key presence (e.g. "Battery" iff the part has a
   * `powerStorage` stat) or, for FTL Engine patches whose effects have no
   * corresponding tracked stat at all, by reusing `installOnceTag`. Only
   * set on parts with a positive `patchSlots` stat. See docs/V2-ROADMAP.md.
   */
  patchFamilies?: string[]
}

/**
 * One effect of a PatchDef (see patches.ts). `statKey` is a normalized stat
 * key (matching ShipPartDef.stats' keys) the effect modifies — `percent`
 * true means multiply the target part's existing value by `(1 + value/100)`,
 * false means add `value` directly. `statKey` is null for effects with no
 * corresponding tracked stat in this planner (e.g. FTL fuel/jump mechanics,
 * which this planner doesn't model at all) — informational only, never
 * applied to any total.
 */
export interface PatchEffect {
  statKey: string | null
  value: number
  percent: boolean
}

export interface PatchDef {
  key: string
  /** Matches a craftingCalculator ITEMS key exactly, same convention as ShipPartDef.itemName. */
  itemName: string
  /** Groups the I/II/III tiers of the same patch family — see ShipPartDef.patchFamilies. */
  family: string
  tier: number
  effects: PatchEffect[]
}

/** hullFrame key or ShipPartDef key -> quantity placed. One flat namespace across every category. */
export type ShipParts = Record<string, number>

export interface ShipBuild {
  id: string
  name: string
  parts: ShipParts
  /** Part key -> assigned Patch keys, applied identically to every unit of that part key (this planner has no per-instance identity — see docs/V2-ROADMAP.md). Capped client-side at that part's own patchSlots value. Optional for builds persisted before this field existed. */
  patches?: Record<string, string[]>
}

export interface ShipPlannerState {
  activeBuildId: string
  builds: Record<string, ShipBuild>
}
