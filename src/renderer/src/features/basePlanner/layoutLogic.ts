import { BMAP } from './data'
import type { BuildingDef, Layout, LayoutData, PlacedBuilding } from './types'

export function blankLayoutData(): LayoutData {
  // Odd so the auto-placed Base HUB lands on an actual center cell (12 on each side) instead of
  // straddling the boundary between two cells, which is what an even grid size gives you.
  const cols = 25
  const rows = 25
  const hubCol = Math.floor(cols / 2)
  const hubRow = Math.floor(rows / 2)
  return {
    cols,
    rows,
    cell: 54,
    placed: [{ id: 1, key: 'base_hub', col: hubCol, row: hubRow, w: 1, h: 1, rot: false }],
    overlayCounts: {},
    nextId: 2
  }
}

export function makeLayoutId(): string {
  return 'L' + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36)
}

export function occupancyMap(placed: PlacedBuilding[]): Record<string, number> {
  const map: Record<string, number> = {}
  for (const p of placed) {
    for (let dx = 0; dx < p.w; dx++) {
      for (let dy = 0; dy < p.h; dy++) {
        map[`${p.col + dx},${p.row + dy}`] = p.id
      }
    }
  }
  return map
}

export function fitsInBounds(layout: LayoutData, col: number, row: number, w: number, h: number): boolean {
  return col >= 0 && row >= 0 && col + w <= layout.cols && row + h <= layout.rows
}

export function collides(layout: LayoutData, col: number, row: number, w: number, h: number, ignoreId?: number): boolean {
  const map = occupancyMap(layout.placed)
  for (let dx = 0; dx < w; dx++) {
    for (let dy = 0; dy < h; dy++) {
      const id = map[`${col + dx},${row + dy}`]
      if (id !== undefined && id !== ignoreId) return true
    }
  }
  return false
}

/** Some buildings (Xenic Farm, Power Transmitter) have no fixed power draw — it depends on per-instance settings. */
export function instancePower(p: PlacedBuilding, def: BuildingDef): number {
  const config = def.config
  if (!config) return def.power
  if (config.type === 'options') {
    // Each field's option value is an additive delta on top of the
    // building's own base power draw (e.g. Xenic Farm: 10 base + Lighting +
    // Temperature) — not a replacement for it.
    let total = def.power
    for (const f of config.fields) {
      const val = p.settings?.[f.key] || f.default
      total += f.options[val] !== undefined ? f.options[val] : 0
    }
    return total
  }
  if (config.type === 'customPower') {
    return p.customPower !== undefined && p.customPower !== null ? p.customPower : config.default || 0
  }
  if (config.type === 'variant') {
    const val = p.settings?.[config.field] || config.default
    const opt = config.options[val]
    return opt ? opt.power : def.power
  }
  return def.power
}

/** For variant-type buildings (e.g. Smelter), materials depend on which variant is currently selected. */
export function instanceMats(p: PlacedBuilding, def: BuildingDef): Record<string, number> {
  if (def.config?.type === 'variant') {
    const val = p.settings?.[def.config.field] || def.config.default
    const opt = def.config.options[val]
    return opt?.mats ?? {}
  }
  return def.mats
}

export function buildingTooltip(p: PlacedBuilding, def: BuildingDef): string {
  const pw = instancePower(p, def)
  let variantSuffix = ''
  if (def.config?.type === 'variant') {
    const val = p.settings?.[def.config.field] || def.config.default
    const mat = p.settings?.material
    variantSuffix = ' – ' + val + (mat ? ' (' + mat + ')' : '')
  }
  let t = `${def.name}${variantSuffix} (${p.w}x${p.h})`
  if (pw) t += pw < 0 ? `  +${-pw} power` : `  -${pw} power`
  if (def.footprint) t += def.footprint < 0 ? `  +${-def.footprint} footprint` : `  -${def.footprint} footprint`
  return t
}

/** Aggregates every material a layout needs across placed buildings + support-item counters. */
export function computeMaterialsTotals(layout: LayoutData): Record<string, number> {
  const mats: Record<string, number> = {}
  for (const p of layout.placed) {
    const def = BMAP[p.key]
    if (!def) continue
    for (const [m, v] of Object.entries(instanceMats(p, def))) mats[m] = (mats[m] || 0) + v
  }
  for (const [key, qty] of Object.entries(layout.overlayCounts || {})) {
    if (!qty) continue
    const def = BMAP[key]
    if (!def) continue
    for (const [m, v] of Object.entries(def.mats)) mats[m] = (mats[m] || 0) + v * qty
  }
  return mats
}

export interface SummaryTotals {
  netPower: number
  powerUsed: number
  powerAvail: number
  netFootprint: number
  fpUsed: number
  fpAvail: number
  materials: Record<string, number>
  counts: Record<string, number>
  powerByType: Record<string, number>
}

export function computeSummary(layout: LayoutData): SummaryTotals {
  let totalPower = 0
  let totalFootprint = 0
  let powerUsed = 0
  let powerAvail = 0
  let fpUsed = 0
  let fpAvail = 0
  const materials: Record<string, number> = {}
  const counts: Record<string, number> = {}
  const powerByType: Record<string, number> = {}

  function tally(def: BuildingDef, qty: number, powerOverride?: number): void {
    const pw = powerOverride !== undefined ? powerOverride : def.power
    totalPower += pw * qty
    totalFootprint += def.footprint * qty
    if (pw > 0) powerUsed += pw * qty
    else if (pw < 0) powerAvail += -pw * qty
    if (def.footprint > 0) fpUsed += def.footprint * qty
    else if (def.footprint < 0) fpAvail += -def.footprint * qty
    powerByType[def.key] = (powerByType[def.key] || 0) + pw * qty
  }

  for (const p of layout.placed) {
    const def = BMAP[p.key]
    if (!def) continue
    tally(def, 1, instancePower(p, def))
    for (const [m, v] of Object.entries(instanceMats(p, def))) materials[m] = (materials[m] || 0) + v
    counts[p.key] = (counts[p.key] || 0) + 1
  }
  for (const [key, qty] of Object.entries(layout.overlayCounts || {})) {
    if (!qty) continue
    const def = BMAP[key]
    if (!def) continue
    tally(def, qty)
    for (const [m, v] of Object.entries(def.mats)) materials[m] = (materials[m] || 0) + v * qty
    counts[key] = (counts[key] || 0) + qty
  }

  return { netPower: -totalPower, powerUsed, powerAvail, netFootprint: -totalFootprint, fpUsed, fpAvail, materials, counts, powerByType }
}

/**
 * Building-key -> placed count, summed across every layout marked `active`
 * (roadmap Item 3 — "an actually-built base", distinct from which layout is
 * open in the editor). Reuses computeSummary's own counts rather than
 * re-walking `placed`/`overlayCounts`, so the two never disagree. Feeds
 * store/machineSync.ts's building-name -> machine-name mapping.
 */
export function summedBuildingCountsAcrossActiveLayouts(layouts: Layout[]): Record<string, number> {
  const totals: Record<string, number> = {}
  for (const layout of layouts) {
    if (!layout.active) continue
    const { counts } = computeSummary(layout.data)
    for (const [key, qty] of Object.entries(counts)) totals[key] = (totals[key] || 0) + qty
  }
  return totals
}
