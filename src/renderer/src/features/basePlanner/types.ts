export interface VariantOption {
  power: number
  mats: Record<string, number>
  icon: string
  materials?: Record<string, string>
}

export interface VariantConfig {
  type: 'variant'
  field: string
  label?: string
  default: string
  options: Record<string, VariantOption>
}

export interface CustomPowerConfig {
  type: 'customPower'
  default?: number
}

export interface OptionsField {
  key: string
  label: string
  default: string
  options: Record<string, number>
}

export interface OptionsConfig {
  type: 'options'
  fields: OptionsField[]
}

/**
 * A per-instance recipe designation (roadmap Item 2a) — resolved dynamically
 * against craftingCalculator's items.json via data/machineRecipes.ts's
 * recipeOptionsForMachine(), unlike VariantConfig's static `options` map.
 * `default` is '' (no recipe chosen yet) rather than auto-picking one, since
 * this is meant to record what the player has explicitly set their building
 * to produce, not a guess.
 */
export interface RecipeConfig {
  type: 'recipe'
  field: string
  default: string
}

/**
 * A per-instance item/material designation for a building whose "recipe" is
 * just "whatever the player put in it" — Warehouse (any storable item) and
 * Cistern (any liquid) — rather than something craftingCalculator's recipe
 * data can resolve the way RecipeConfig does. `liquidOnly` picks which half
 * of storableItems.ts's catalog the picker offers: Cistern only stores
 * liquids, Warehouse stores everything else (the game keeps liquids out of
 * ordinary storage). Purely a label/icon choice — unlike VariantConfig it
 * carries no power/mats of its own, so layoutLogic.ts's resolvePower/
 * instanceMats intentionally have no branch for it and fall through to the
 * building's own static def.power/def.mats.
 */
export interface ItemPickerConfig {
  type: 'itemPicker'
  field: string
  label?: string
  liquidOnly: boolean
}

export type BuildingConfig = VariantConfig | CustomPowerConfig | OptionsConfig | RecipeConfig | ItemPickerConfig

export interface BuildingDef {
  key: string
  name: string
  category: string
  w: number
  h: number
  overlay: boolean
  power: number
  footprint: number
  icon: string
  mats: Record<string, number>
  config?: BuildingConfig
  /** Placeable only on a base marked as a corporation base (see Layout.corp) — the game restricts these to corp-owned sites. */
  corpOnly?: boolean
}

/** One building instance's per-placement, config-driven settings. */
export interface PlacedSettings {
  /** variant config: the chosen option key (e.g. Smelter's "type" field). */
  [field: string]: string | undefined
  /** variant config only: a specific material chosen within the option (e.g. "Iron Ore" within "Ore"). */
  material?: string
}

export interface PlacedBuilding {
  id: number
  key: string
  col: number
  row: number
  w: number
  h: number
  rot: boolean
  settings?: PlacedSettings
  /** customPower config only. */
  customPower?: number
  /** Whether this building contributes its power/production rates to totals. Undefined means on (default), so existing persisted layouts need no migration. */
  poweredOn?: boolean
}

export interface LayoutData {
  cols: number
  rows: number
  cell: number
  placed: PlacedBuilding[]
  overlayCounts: Record<string, number>
  nextId: number
}

export interface Layout {
  id: string
  name: string
  data: LayoutData
  /** Marks this layout as an actually-built base (roadmap Item 3), distinct from activeLayoutId ("open in editor") -- feeds the Crafting Calculator machine-count sync. Undefined/false = not active. */
  active?: boolean
  /**
   * Marks this base as belonging to a corporation. Gates the buildings the
   * game itself restricts to corp bases (see BuildingDef.corpOnly) and the
   * footprint bonus corp licenses grant (see corpLicenses.ts). Off by
   * default — most bases are personal.
   */
  corp?: boolean
}

/**
 * A user-declared "feeds into" relationship between two layouts (roadmap
 * Item 2b) — e.g. a mining base's output feeding a factory base's crafting.
 * Purely explicit/documentation: no automatic inference exists, and the
 * v2.0 scope is visualization only (compare the `from` layout's output/hr
 * against the `to` layout's material needs side by side), not a true
 * supply/demand balance calculator.
 */
export interface LayoutLink {
  id: string
  fromLayoutId: string
  toLayoutId: string
  note?: string
}

export interface LayoutsState {
  layouts: Layout[]
  activeLayoutId: string
  layoutLinks: LayoutLink[]
}
