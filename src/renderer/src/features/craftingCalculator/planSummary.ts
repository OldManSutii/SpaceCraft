import { ITEMS, RAW_INFO } from './data'
import { bestRecipeIndex, byCategoryThenName, materialInfo } from './dataAccess'
import { parseDuration } from './format'
import { buildCraftsRequired, getMachineCount, getStock, optimalStageSeconds, resolveCraftTree, type CraftContext } from './craftLogic'
import type { BreakdownNode, CraftRequiredRow, CraftsRequiredResult, PlanState } from './types'

export interface PlanItemRow {
  name: string
  qty: number
  have: number
  toCraft: number
  excessQty: number
  via: string
  value: number
  weight: number
  gainLoss: number
  byproductValue: number
  breakdownEnabled: boolean
}

export interface MachineRow {
  machine: string
  count: number
  raw: number
  adjusted: number
  /** Whether this machine is currently the one gating "Total crafting time — via machine". */
  isBottleneck: boolean
}

export interface MaterialRow {
  name: string
  qty: number
  value: number
  weight: number
}

export interface PlanSummary {
  itemRows: PlanItemRow[]
  totalCraftedValue: number
  totalCraftedWeight: number
  totalGainLoss: number
  breakdownItemNames: string[]
  combinedTrees: BreakdownNode[]
  craftsResult: CraftsRequiredResult
  craftsRequiredSorted: CraftRequiredRow[]
  materialRows: MaterialRow[]
  totalMatValue: number
  totalMatWeight: number
  overallGainLoss: number
  byproductRows: MaterialRow[]
  totalBypValue: number
  totalBypWeight: number
  machineRows: MachineRow[]
  bottleneckSeconds: number
  totalHandSeconds: number
  totalHybridSeconds: number
  planRelevantNames: Set<string>
}

/**
 * The authoritative "what does this plan actually need" computation — the
 * pure-logic core of the legacy tool's renderPlanSummary(). Given the active
 * plan's state and a `qtyOf`/`stockOf` accessor for the flagged items'
 * target/have (kept as an argument rather than baked into PlanState so a
 * caller mid-edit can pass live, not-yet-committed values), returns
 * everything the Crafting Plan panel needs to render.
 */
export function computePlanSummary(planState: PlanState): PlanSummary {
  const ctx: CraftContext = {
    selectedRecipe: planState.selectedRecipe,
    craftOverride: planState.craftOverride,
    stock: planState.stock,
    machineCounts: planState.machineCounts
  }

  const itemRows: PlanItemRow[] = []
  const materials: Record<string, number> = {}
  const byproducts: Record<string, number> = {}
  const machineSeconds: Record<string, number> = {}
  let totalCraftedValue = 0
  let totalCraftedWeight = 0
  let totalByproductValue = 0
  let totalGainLoss = 0
  let totalToCraftValue = 0
  let totalHandSeconds = 0
  let totalHybridSeconds = 0

  // shared stock pool for this computation pass — if the same material shows up more than once
  // across the combined breakdown, later occurrences don't get to double-spend it
  const stockRemaining: Record<string, number> = {}
  function takeFromStock(name: string, qtyNeeded: number): number {
    if (stockRemaining[name] === undefined) stockRemaining[name] = getStock(ctx, name)
    const used = Math.min(stockRemaining[name], qtyNeeded)
    stockRemaining[name] -= used
    return used
  }

  const flatMaterialDemand: Record<string, number> = {}
  const combinedDemand: Record<string, number> = {}
  const breakdownItemNames: string[] = []

  Object.keys(ITEMS)
    .filter((n) => planState.flagged.includes(n))
    .forEach((name) => {
      const item = ITEMS[name]
      const qty = planState.qty[name] ?? item.recipes[bestRecipeIndex(name)].output
      const have = getStock(ctx, name)
      const toCraft = Math.max(0, qty - have)
      const idx = planState.selectedRecipe[name] ?? bestRecipeIndex(name)
      const recipe = item.recipes[idx]
      const multTarget = recipe.output ? qty / recipe.output : 0
      const multCraft = recipe.output ? Math.ceil(toCraft / recipe.output) : 0
      const excessQty = recipe.output ? multCraft * recipe.output - toCraft : 0
      const via = Object.keys(recipe.inputs).join(' + ') || '—'
      const allowRecursion = planState.breakdownEnabled.includes(name)

      const craftedValue = qty * item.value
      const craftedWeight = qty * item.weight
      totalToCraftValue += toCraft * item.value

      let directMaterialCost = 0
      Object.entries(recipe.inputs).forEach(([mat, amt]) => {
        directMaterialCost += amt * multTarget * materialInfo(mat).value
      })
      let directByproductValue = 0
      Object.entries(recipe.byproducts).forEach(([b, amt]) => {
        directByproductValue += amt * multTarget * materialInfo(b).value
      })
      const gainLoss = craftedValue + directByproductValue - directMaterialCost

      itemRows.push({
        name,
        qty,
        have,
        toCraft,
        excessQty,
        via,
        value: craftedValue,
        weight: craftedWeight,
        gainLoss,
        byproductValue: directByproductValue,
        breakdownEnabled: allowRecursion
      })
      totalCraftedValue += craftedValue
      totalCraftedWeight += craftedWeight
      totalGainLoss += gainLoss

      const machineTimeSeconds = parseDuration(recipe.machineTime)
      const handTimeSeconds = recipe.handTime ? parseDuration(recipe.handTime) : null
      machineSeconds[recipe.machine] = (machineSeconds[recipe.machine] || 0) + multCraft * machineTimeSeconds
      if (handTimeSeconds) totalHandSeconds += multCraft * handTimeSeconds
      totalHybridSeconds += optimalStageSeconds(multCraft, machineTimeSeconds, handTimeSeconds, getMachineCount(ctx, recipe.machine))
      Object.entries(recipe.byproducts).forEach(([b, amt]) => {
        const producedQty = amt * multCraft
        byproducts[b] = (byproducts[b] || 0) + producedQty
        totalByproductValue += producedQty * materialInfo(b).value
      })

      if (allowRecursion) {
        breakdownItemNames.push(name)
        Object.entries(recipe.inputs).forEach(([mat, amt]) => {
          combinedDemand[mat] = (combinedDemand[mat] || 0) + amt * multCraft
        })
      } else {
        Object.entries(recipe.inputs).forEach(([mat, amt]) => {
          flatMaterialDemand[mat] = (flatMaterialDemand[mat] || 0) + amt * multCraft
        })
      }
    })

  Object.entries(flatMaterialDemand).forEach(([mat, q]) => {
    materials[mat] = (materials[mat] || 0) + q
  })

  const combinedTrees = Object.keys(combinedDemand)
    .sort()
    .map((mat) => resolveCraftTree(ctx, mat, combinedDemand[mat], new Set(), true, takeFromStock))

  const craftsResult = buildCraftsRequired(ctx, combinedDemand)
  Object.entries(craftsResult.machineSeconds).forEach(([m, s]) => {
    machineSeconds[m] = (machineSeconds[m] || 0) + s
  })
  Object.entries(craftsResult.materials).forEach(([m, q]) => {
    materials[m] = (materials[m] || 0) + q
  })
  Object.entries(craftsResult.byproducts).forEach(([b, q]) => {
    byproducts[b] = (byproducts[b] || 0) + q
  })
  totalHandSeconds += craftsResult.totalHandSeconds
  totalHybridSeconds += craftsResult.totalHybridSeconds
  totalByproductValue += craftsResult.totalByproductValue

  const planRelevantNames = new Set<string>([...planState.flagged, ...Object.keys(flatMaterialDemand), ...craftsResult.allNames])

  const machineRowsRaw = Object.keys(machineSeconds)
    .sort()
    .map((m) => {
      const count = getMachineCount(ctx, m)
      const raw = machineSeconds[m]
      return { machine: m, count, raw, adjusted: raw / count }
    })
  const bottleneckSeconds = machineRowsRaw.length ? Math.max(...machineRowsRaw.map((r) => r.adjusted)) : 0
  // Marks whichever machine(s) are actually gating "Total crafting time — via
  // machine" — with more than one machine type in a plan, bumping a
  // non-bottleneck machine's owned count correctly leaves the total
  // unchanged (it's still waiting on the slower one), which reads as "doesn't
  // work" unless it's clear which machine is the one that matters.
  const machineRows: MachineRow[] = machineRowsRaw.map((r) => ({
    ...r,
    isBottleneck: bottleneckSeconds > 0 && r.adjusted === bottleneckSeconds
  }))

  const craftsRequiredSorted = craftsResult.craftsRequired.slice().sort((a, b) => byCategoryThenName(a.name, b.name))

  let totalMatValue = 0
  let totalMatWeight = 0
  const materialRows: MaterialRow[] = Object.entries(materials)
    .map(([n, q]) => {
      const info = materialInfo(n)
      const value = q * info.value
      const weight = q * info.weight
      totalMatValue += value
      totalMatWeight += weight
      return { name: n, qty: q, value, weight }
    })
    .sort((a, b) => byCategoryThenName(a.name, b.name))

  const overallGainLoss = totalToCraftValue - totalMatValue

  let totalBypValue = 0
  let totalBypWeight = 0
  const byproductRows: MaterialRow[] = Object.entries(byproducts)
    .sort((a, b) => b[1] - a[1])
    .map(([n, q]) => {
      const info = materialInfo(n)
      const value = q * info.value
      const weight = q * info.weight
      totalBypValue += value
      totalBypWeight += weight
      return { name: n, qty: q, value, weight }
    })

  return {
    itemRows,
    totalCraftedValue,
    totalCraftedWeight,
    totalGainLoss,
    breakdownItemNames,
    combinedTrees,
    craftsResult,
    craftsRequiredSorted,
    materialRows,
    totalMatValue,
    totalMatWeight,
    overallGainLoss,
    byproductRows,
    totalBypValue,
    totalBypWeight,
    machineRows,
    bottleneckSeconds,
    totalHandSeconds,
    totalHybridSeconds,
    planRelevantNames
  }
}

/** Dot styling info for a material chip/row: tier color if craftable, amber "pending" if a stubbed raw entry, gray otherwise. */
export function materialDotInfo(name: string): { craftable: boolean; pending: boolean } {
  return { craftable: !!ITEMS[name], pending: !!RAW_INFO[name]?.pending }
}
