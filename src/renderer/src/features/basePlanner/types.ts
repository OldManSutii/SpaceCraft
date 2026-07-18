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

export type BuildingConfig = VariantConfig | CustomPowerConfig | OptionsConfig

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
}

export interface LayoutsState {
  layouts: Layout[]
  activeLayoutId: string
}
