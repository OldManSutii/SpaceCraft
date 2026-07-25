export interface HullStats {
  sp: number
  frame: number
  weight: number
  hull: number
  /** Not present in the source data for any Hull frame item today — always null until sourced. */
  steering: number | null
  heatCap: number
  heatCond: number
  deco: number
}

export interface HullFrameDef {
  key: string
  /** Matches a craftingCalculator ITEMS key exactly — cost/value/weight are looked up live, not duplicated here. */
  itemName: string
  material: string
  variant: string
  /** null = no stat coverage yet (see docs/V2-ROADMAP.md Item 1) — shown in the catalog, flagged, not hidden. */
  stats: HullStats | null
}

export interface ShipBuild {
  id: string
  name: string
  /** hullFrame key -> quantity placed. */
  pieces: Record<string, number>
}

export interface ShipPlannerState {
  activeBuildId: string
  builds: Record<string, ShipBuild>
}
