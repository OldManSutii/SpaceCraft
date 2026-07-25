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
  /** Only set for the (currently two) items with distinct mining/attack fire modes carrying different stats — see docs/V2-ROADMAP.md. */
  modes?: Record<string, Record<string, StatValue>>
}

/** hullFrame key or ShipPartDef key -> quantity placed. One flat namespace across every category. */
export type ShipParts = Record<string, number>

export interface ShipBuild {
  id: string
  name: string
  parts: ShipParts
}

export interface ShipPlannerState {
  activeBuildId: string
  builds: Record<string, ShipBuild>
}
