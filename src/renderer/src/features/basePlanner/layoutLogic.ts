import { BMAP } from './data'
import { outputPerHour, inputRatesPerHour, recipeForKey, recipePowerForKey, smelterRecipeForMaterial } from '../../data/machineRecipes'
import type { BuildingDef, Layout, LayoutData, PlacedBuilding, PlacedSettings } from './types'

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

/**
 * Some buildings (Xenic Farm, Power Transmitter) have no fixed power draw — it depends on
 * per-instance settings. Takes a plain settings bag rather than a full PlacedBuilding so the
 * same resolution logic can preview power for an *armed* (not-yet-placed) selection in the
 * building palette, not just an already-placed instance — see instancePower below for the
 * placed-instance wrapper every other consumer (tooltip, summary totals) uses.
 */
export function resolvePower(def: BuildingDef, settings: PlacedSettings | undefined, customPower?: number): number {
  const config = def.config
  if (!config) return def.power
  if (config.type === 'options') {
    // Each field's option value is an additive delta on top of the
    // building's own base power draw (e.g. Xenic Farm: 10 base + Lighting +
    // Temperature) — not a replacement for it.
    let total = def.power
    for (const f of config.fields) {
      const val = settings?.[f.key] || f.default
      total += f.options[val] !== undefined ? f.options[val] : 0
    }
    return total
  }
  if (config.type === 'customPower') {
    return customPower !== undefined && customPower !== null ? customPower : config.default || 0
  }
  if (config.type === 'variant') {
    const val = settings?.[config.field] || config.default
    const opt = config.options[val]
    return opt ? opt.power : def.power
  }
  if (config.type === 'recipe') {
    // Real per-recipe power isn't modeled for every machine in the source data (Factory,
    // Bottling Plant, and most Chemical Factory recipes have none at all — Crystallizer is
    // fully covered) — fall back to the building's own static default rather than showing
    // 0/nothing when a selected recipe just doesn't have this figure yet.
    const power = recipePowerForKey(settings?.[config.field])
    return power !== null ? power : def.power
  }
  return def.power
}

export function instancePower(p: PlacedBuilding, def: BuildingDef): number {
  return resolvePower(def, p.settings, p.customPower)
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
  } else if (def.config?.type === 'itemPicker') {
    const itemName = p.settings?.[def.config.field]
    if (itemName) variantSuffix = ' – ' + itemName
  }
  let t = `${def.name}${variantSuffix} (${p.w}x${p.h})`
  if (p.poweredOn === false) t += '  [OFF]'
  else if (pw) t += pw < 0 ? `  +${-pw} power` : `  -${pw} power`
  if (def.footprint) t += def.footprint < 0 ? `  +${-def.footprint} footprint` : `  -${def.footprint} footprint`
  return t
}

/**
 * Aggregates every material a layout needs across placed buildings + support-item counters.
 * `onlyIds` behaves as in computeSummary — restricts this to just those placed instances (the
 * Base Planner's multi-selection) and excludes bulk `overlayCounts` entirely, since they carry
 * no instance id to select.
 */
export function computeMaterialsTotals(layout: LayoutData, onlyIds?: Set<number> | null): Record<string, number> {
  const mats: Record<string, number> = {}
  for (const p of layout.placed) {
    if (onlyIds && !onlyIds.has(p.id)) continue
    const def = BMAP[p.key]
    if (!def) continue
    for (const [m, v] of Object.entries(instanceMats(p, def))) mats[m] = (mats[m] || 0) + v
  }
  if (!onlyIds) {
    for (const [key, qty] of Object.entries(layout.overlayCounts || {})) {
      if (!qty) continue
      const def = BMAP[key]
      if (!def) continue
      for (const [m, v] of Object.entries(def.mats)) mats[m] = (mats[m] || 0) + v * qty
    }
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

/**
 * `bonusFootprint` is extra capacity from outside the layout itself — today
 * only corporation licences on a corp base (see corpLicenses.ts). Added to
 * the available side rather than to any building, since nothing on the grid
 * provides it.
 *
 * `onlyIds`, when given, restricts every total to just those placed
 * instances (the Base Planner's multi-selection) instead of the whole
 * layout. Bulk `overlayCounts` entries have no instance id to select, so
 * they're excluded entirely in that mode rather than always included —
 * selecting buildings and still seeing untouched bulk-counter totals mixed
 * in would misrepresent what's actually selected. `bonusFootprint` is
 * likewise skipped: it's a base-wide capacity grant, not something any
 * selected building itself contributes.
 */
export function computeSummary(layout: LayoutData, bonusFootprint = 0, onlyIds?: Set<number> | null): SummaryTotals {
  let totalPower = 0
  let totalFootprint = 0
  let powerUsed = 0
  let powerAvail = 0
  let fpUsed = 0
  let fpAvail = 0
  const materials: Record<string, number> = {}
  const counts: Record<string, number> = {}
  const powerByType: Record<string, number> = {}

  function tally(def: BuildingDef, qty: number, powerOverride?: number, includePower = true): void {
    totalFootprint += def.footprint * qty
    if (def.footprint > 0) fpUsed += def.footprint * qty
    else if (def.footprint < 0) fpAvail += -def.footprint * qty
    if (!includePower) return
    const pw = powerOverride !== undefined ? powerOverride : def.power
    totalPower += pw * qty
    if (pw > 0) powerUsed += pw * qty
    else if (pw < 0) powerAvail += -pw * qty
    powerByType[def.key] = (powerByType[def.key] || 0) + pw * qty
  }

  for (const p of layout.placed) {
    if (onlyIds && !onlyIds.has(p.id)) continue
    const def = BMAP[p.key]
    if (!def) continue
    // poweredOn only gates a building's power draw/output -- it was still built (materials,
    // footprint, counts are unaffected), it's just switched off.
    tally(def, 1, instancePower(p, def), p.poweredOn !== false)
    for (const [m, v] of Object.entries(instanceMats(p, def))) materials[m] = (materials[m] || 0) + v
    counts[p.key] = (counts[p.key] || 0) + 1
  }
  if (!onlyIds) {
    for (const [key, qty] of Object.entries(layout.overlayCounts || {})) {
      if (!qty) continue
      const def = BMAP[key]
      if (!def) continue
      tally(def, qty)
      for (const [m, v] of Object.entries(def.mats)) materials[m] = (materials[m] || 0) + v * qty
      counts[key] = (counts[key] || 0) + qty
    }
    fpAvail += bonusFootprint
    totalFootprint -= bonusFootprint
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

/**
 * Building-key -> placed count, summed across every layout marked `active`, restricted to
 * instances whose currently-assigned recipe produces an item in `relevantItemNames`
 * (Crafting Calculator's "assigned machines only" sync mode — roadmap follow-up to Item 3).
 * Only `placed` instances carry a per-instance recipe assignment at all; bulk `overlayCounts`
 * entries have no settings to resolve one from, so unlike summedBuildingCountsAcrossActiveLayouts
 * they're never counted here — an unassigned/bulk machine can't be said to be "assigned" to
 * anything the plan needs.
 */
export function summedAssignedBuildingCountsAcrossActiveLayouts(
  layouts: Layout[],
  relevantItemNames: Set<string>
): Record<string, number> {
  const totals: Record<string, number> = {}
  for (const layout of layouts) {
    if (!layout.active) continue
    for (const p of layout.data.placed) {
      const resolved = resolvedRecipeFor(p, BMAP[p.key])
      if (!resolved || !relevantItemNames.has(resolved.itemName)) continue
      totals[p.key] = (totals[p.key] || 0) + 1
    }
  }
  return totals
}

/**
 * Resolves a placed building's actual chosen recipe, across both config shapes that can carry
 * one: `recipe`-type config (RecipeConfig field holds a recipeKey directly, e.g. Assembler) and
 * Smelter's `variant`-type config (see smelterRecipeForMaterial's own doc comment for why that
 * one needs separate handling — its tier field only selects build-cost/icon, and the real
 * material choice lives in the ad-hoc `settings.material` field instead of a recipeKey).
 * computeLayoutOutputRates and computeLayoutInputRates both key off this one resolution so
 * supply and demand can never disagree about which recipe a given instance is actually running.
 * A building with a recipe-capable config but nothing chosen yet (empty settings value)
 * resolves to null, silently — that's an incomplete setup, not an error.
 */
function resolvedRecipeFor(p: PlacedBuilding, def: BuildingDef | undefined) {
  if (def?.config?.type === 'recipe') return recipeForKey(p.settings?.[def.config.field])
  if (def?.key === 'smelter') {
    const resolved = smelterRecipeForMaterial(p.settings?.material)
    return resolved ? { itemName: resolved.itemName, recipe: resolved.recipe } : null
  }
  return null
}

/**
 * Item name -> combined output/hour across every recipe-designated machine
 * placed in this one layout (roadmap Item 2b, building on 2a's RecipeConfig).
 * `onlyIds`, when given, restricts this to just those placed instances (see
 * computeSummary's doc comment — same multi-selection use).
 */
export function computeLayoutOutputRates(layout: LayoutData, onlyIds?: Set<number> | null): Record<string, number> {
  const rates: Record<string, number> = {}
  for (const p of layout.placed) {
    if (onlyIds && !onlyIds.has(p.id)) continue
    if (p.poweredOn === false) continue
    const resolved = resolvedRecipeFor(p, BMAP[p.key])
    if (!resolved) continue
    rates[resolved.itemName] = (rates[resolved.itemName] || 0) + outputPerHour(resolved.recipe)
  }
  return rates
}

/**
 * Item name -> combined input-consumption rate/hour across every recipe-driven building placed
 * in this layout — the demand side, mirroring computeLayoutOutputRates' supply side. This is
 * what the "feeds into" panel shows for the *receiving* layout: what it actually consumes once
 * running, not computeMaterialsTotals' one-time cost to build it in the first place (a
 * completely different question the panel used to answer instead). `onlyIds` behaves as in
 * computeLayoutOutputRates.
 */
export function computeLayoutInputRates(layout: LayoutData, onlyIds?: Set<number> | null): Record<string, number> {
  const rates: Record<string, number> = {}
  for (const p of layout.placed) {
    if (onlyIds && !onlyIds.has(p.id)) continue
    if (p.poweredOn === false) continue
    const resolved = resolvedRecipeFor(p, BMAP[p.key])
    if (!resolved) continue
    for (const [name, perHour] of Object.entries(inputRatesPerHour(resolved.recipe))) {
      rates[name] = (rates[name] || 0) + perHour
    }
  }
  return rates
}

export interface CombinedSummaryTotals extends SummaryTotals {
  /** Item name -> combined output/hour, summed via computeLayoutOutputRates across every included layout. */
  outputRates: Record<string, number>
  /** Item name -> combined input-consumption/hour, summed via computeLayoutInputRates across every included layout. */
  inputRates: Record<string, number>
}

/**
 * Generalizes computeSummary/computeLayoutOutputRates across several
 * layouts at once (roadmap Item 2b's "combined output view") — the caller
 * decides which layouts to include (e.g. every layout marked `active`).
 * Pure display-layer aggregation: no new persisted concept, and
 * deliberately not a supply/demand balance calculation (see LayoutLink's
 * doc comment) — just combined totals for the player to read at a glance.
 */
export function computeCombinedSummary(layouts: Layout[]): CombinedSummaryTotals {
  const totals: CombinedSummaryTotals = {
    netPower: 0,
    powerUsed: 0,
    powerAvail: 0,
    netFootprint: 0,
    fpUsed: 0,
    fpAvail: 0,
    materials: {},
    counts: {},
    powerByType: {},
    outputRates: {},
    inputRates: {}
  }
  for (const layout of layouts) {
    const s = computeSummary(layout.data)
    totals.netPower += s.netPower
    totals.powerUsed += s.powerUsed
    totals.powerAvail += s.powerAvail
    totals.netFootprint += s.netFootprint
    totals.fpUsed += s.fpUsed
    totals.fpAvail += s.fpAvail
    for (const [k, v] of Object.entries(s.materials)) totals.materials[k] = (totals.materials[k] || 0) + v
    for (const [k, v] of Object.entries(s.counts)) totals.counts[k] = (totals.counts[k] || 0) + v
    for (const [k, v] of Object.entries(s.powerByType)) totals.powerByType[k] = (totals.powerByType[k] || 0) + v
    for (const [k, v] of Object.entries(computeLayoutOutputRates(layout.data))) totals.outputRates[k] = (totals.outputRates[k] || 0) + v
    for (const [k, v] of Object.entries(computeLayoutInputRates(layout.data))) totals.inputRates[k] = (totals.inputRates[k] || 0) + v
  }
  return totals
}
