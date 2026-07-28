import { ITEMS, RAW_INFO } from './data'
import { byCategoryThenName, hasUsableRecipe, materialInfo } from './dataAccess'
import { bestOwnedRecipeIndex } from './blueprintStore'
import { buildCraftsRequired, getMachineCount, getStock, resolveCraftTree, type CraftContext } from './craftLogic'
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
    machineCounts: planState.machineCounts,
    flagged: planState.flagged,
    breakdownEnabled: planState.breakdownEnabled
  }

  const itemRows: PlanItemRow[] = []
  let totalCraftedValue = 0
  let totalCraftedWeight = 0
  let totalGainLoss = 0
  let totalToCraftValue = 0

  // shared stock pool for the illustrative tree only — the authoritative totals (materials,
  // machine/hand time, byproducts) all come from buildCraftsRequired below, which treats every
  // flagged item's own target quantity as part of the same demand graph as everything that needs
  // it as an ingredient, so "have" is only ever subtracted once against the combined total.
  const stockRemaining: Record<string, number> = {}
  function takeFromStock(name: string, qtyNeeded: number): number {
    if (stockRemaining[name] === undefined) stockRemaining[name] = getStock(ctx, name)
    const used = Math.min(stockRemaining[name], qtyNeeded)
    stockRemaining[name] -= used
    return used
  }

  const combinedDemand: Record<string, number> = {} // illustrative tree only, see resolveCraftTree
  const craftsRequiredSeed: Record<string, number> = {} // authoritative — every flagged item's own qty
  const breakdownItemNames: string[] = []

  Object.keys(ITEMS)
    .filter((n) => planState.flagged.includes(n))
    .forEach((name) => {
      const item = ITEMS[name]
      // An item the data gives no way to *produce* (every recipe self-
      // referential — see dataAccess.hasUsableRecipe) is acquired, not
      // crafted, even when deliberately flagged as a plan target. Without
      // this the row still rendered "via <recipe>" off bestOwnedRecipeIndex's
      // fallback, contradicting the breakdown below it: buildCraftsRequired
      // already routes the same item to plain materials, so the panel showed
      // "Brine Water via Brine Water Bottle" above "acquire 10x Brine Water".
      const gathered = !hasUsableRecipe(name)
      const idx = planState.selectedRecipe[name] ?? bestOwnedRecipeIndex(name)
      const recipe = item.recipes[idx]
      // Default target deliberately keeps reading bestOwnedRecipeIndex rather
      // than the selected recipe, unchanged from before — only the gathered
      // case, which has no meaningful batch size, differs.
      const qty = planState.qty[name] ?? (gathered ? 1 : item.recipes[bestOwnedRecipeIndex(name)].output)
      const have = getStock(ctx, name)
      const toCraft = Math.max(0, qty - have)
      // Zero multipliers make the recipe-derived cost/byproduct sums below
      // fall out to 0 without needing a second code path for them.
      const multTarget = gathered || !recipe.output ? 0 : qty / recipe.output
      const multCraft = gathered || !recipe.output ? 0 : Math.ceil(toCraft / recipe.output)
      const excessQty = gathered || !recipe.output ? 0 : multCraft * recipe.output - toCraft
      const via = gathered ? '—' : Object.keys(recipe.inputs).join(' + ') || '—'
      const allowRecursion = !gathered && planState.breakdownEnabled.includes(name)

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

      // qty/have/toCraft/excessQty here are this item's own target in isolation ("Target minus
      // have") — deliberately independent of whatever buildCraftsRequired computes for the same
      // name below, which is the combined total across every use of it in the plan.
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

      craftsRequiredSeed[name] = (craftsRequiredSeed[name] || 0) + qty

      if (allowRecursion) {
        breakdownItemNames.push(name)
        Object.entries(recipe.inputs).forEach(([mat, amt]) => {
          combinedDemand[mat] = (combinedDemand[mat] || 0) + amt * multCraft
        })
      }
    })

  const combinedTrees = Object.keys(combinedDemand)
    .sort()
    .map((mat) => resolveCraftTree(ctx, mat, combinedDemand[mat], new Set(), true, takeFromStock))

  const craftsResult = buildCraftsRequired(ctx, craftsRequiredSeed)
  const materials = { ...craftsResult.materials }
  const byproducts = { ...craftsResult.byproducts }
  const machineSeconds = { ...craftsResult.machineSeconds }
  const totalHandSeconds = craftsResult.totalHandSeconds
  const totalHybridSeconds = craftsResult.totalHybridSeconds

  const planRelevantNames = new Set<string>([...planState.flagged, ...craftsResult.allNames])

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
