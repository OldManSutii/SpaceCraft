import { ITEMS, RAW_INFO } from './data'
import { hasUsableRecipe, materialInfo } from './dataAccess'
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
  /**
   * True when this item's own target is fully covered by stock (toCraft === 0
   * here) but the combined demand across the whole plan — this item also
   * being an ingredient of something else — still needs more crafted. Turning
   * breakdown off in that state would report the shortfall as "acquire N more
   * of this already-crafted item" instead of resolving it through the item's
   * own recipe, which is never what's wanted for something the player flagged
   * specifically to be crafted — so the toggle is forced on and disabled
   * rather than silently ignored (see computePlanSummary's two-pass forcing).
   */
  breakdownForced: boolean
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
  /** Flagged item names currently forced to keep breaking down — see PlanItemRow.breakdownForced. */
  forcedBreakdownNames: Set<string>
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
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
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
        breakdownEnabled: allowRecursion,
        breakdownForced: false // patched below, once the combined ("Crafts Required") totals are known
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

  // A flagged item's own recursion (breakdownEnabled) only affects what happens to ITS ingredients —
  // it never affects how much of the item itself is needed (that comes from whoever consumes it,
  // resolved via the topological order inside buildCraftsRequired). So a first pass with the plan's
  // actual settings already yields the correct "needed" total for every name, letting us detect —
  // without any circularity — every flagged item whose own target is covered by stock (this item's
  // own itemRow.toCraft === 0) but whose combined demand across the whole plan still needs more
  // crafted (this pass's toCraft > 0 for the same name): exactly the "have covers what I personally
  // wanted, not what the plan as a whole needs from me" scenario that makes "just acquire more of
  // this already-crafted item" the wrong answer. Those names are forced to keep recursing regardless
  // of their stored breakdownEnabled setting; a second pass with that forced union folded in (only
  // run when it actually changes anything) produces the final, authoritative result.
  const preliminary = buildCraftsRequired(ctx, craftsRequiredSeed)
  const preliminaryByName = new Map(preliminary.craftsRequired.map((r) => [r.name, r]))
  const forcedBreakdownNames = new Set<string>()
  itemRows.forEach((row) => {
    const combined = preliminaryByName.get(row.name)
    if (row.toCraft === 0 && combined && combined.toCraft > 0) forcedBreakdownNames.add(row.name)
  })

  const craftsResult =
    forcedBreakdownNames.size === 0
      ? preliminary
      : buildCraftsRequired(
          { ...ctx, breakdownEnabled: Array.from(new Set([...planState.breakdownEnabled, ...forcedBreakdownNames])) },
          craftsRequiredSeed
        )

  itemRows.forEach((row) => {
    if (forcedBreakdownNames.has(row.name)) {
      row.breakdownForced = true
      row.breakdownEnabled = true
    }
  })
  const finalBreakdownItemNames = Array.from(new Set([...breakdownItemNames, ...forcedBreakdownNames]))

  // The illustrative tree (resolveCraftTree) has no notion of "flagged"/breakdownEnabled at all — it
  // decides recursion purely from craftOverride, uniformly for every node regardless of depth. A
  // flagged name's real recursion setting lives in breakdownEnabled instead (see buildCraftsRequired),
  // so this synthesizes a craftOverride view that agrees with it — folding in the same forced names —
  // for exactly the flagged names, leaving every non-flagged (plain-ingredient) node's real
  // craftOverride untouched, so those keep behaving exactly as before.
  const craftOverrideForTree: Record<string, boolean> = { ...planState.craftOverride }
  planState.flagged.forEach((name) => {
    craftOverrideForTree[name] = planState.breakdownEnabled.includes(name) || forcedBreakdownNames.has(name)
  })
  const ctxForTree: CraftContext = { ...ctx, craftOverride: craftOverrideForTree }
  const combinedTrees = Object.keys(combinedDemand)
    // localeCompare rather than the default sort (plain UTF-16 code-unit order, which puts every
    // uppercase letter before every lowercase one -- e.g. "c-Crystal Matrix"/"h-Crystal Matrix"
    // sorted after "Z..." names instead of near the top where they alphabetically belong).
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
    .map((mat) => resolveCraftTree(ctxForTree, mat, combinedDemand[mat], new Set(), true, takeFromStock))

  const materials = { ...craftsResult.materials }
  const byproducts = { ...craftsResult.byproducts }
  const machineSeconds = { ...craftsResult.machineSeconds }
  const totalHandSeconds = craftsResult.totalHandSeconds
  const totalHybridSeconds = craftsResult.totalHybridSeconds

  const planRelevantNames = new Set<string>([...planState.flagged, ...craftsResult.allNames])
  const craftsRequiredByName = new Map(craftsResult.craftsRequired.map((r) => [r.name, r]))

  // "Items & Materials Needed" is meant to be everything the plan expects on hand, not just the flat
  // acquire-list — a flagged item whose own target is fully covered by stock (like Watertight Pipe
  // above) never appears in `materials` at all (it's crafted, not acquired), so without this the
  // "have" the player typed in would be invisible here even though the plan is quietly relying on it.
  // Only touches names actually relevant to this plan, so stock left behind by a since-removed item
  // doesn't resurface, and never overrides an existing acquire-need entry. `haveOnlyNames` tracks
  // which rows these are so their value/weight can be shown per-row without inflating the acquisition
  // totals below — you're not spending anything new to "acquire" stock you've already got.
  const haveOnlyNames = new Set<string>()
  Object.keys(planState.stock).forEach((name) => {
    if (name in materials || !planRelevantNames.has(name)) return
    const have = getStock(ctx, name)
    if (have > 0) {
      // A crafted node's own craftsRequired row already knows exactly how much of "have" the plan
      // actually relies on (`needed`, always <= `have` once toCraft has hit 0) — capping at that
      // instead of the raw stock figure keeps entered-but-unused excess stock (e.g. 500 on hand for a
      // target of 230) from being reported as if the whole 500 were spoken for.
      const row = craftsRequiredByName.get(name)
      materials[name] = row ? Math.min(row.needed, have) : have
      haveOnlyNames.add(name)
    }
  })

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

  const craftsRequiredSorted = craftsResult.craftsRequired
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))

  let totalMatValue = 0
  let totalMatWeight = 0
  const materialRows: MaterialRow[] = Object.entries(materials)
    .map(([n, q]) => {
      const info = materialInfo(n)
      const value = q * info.value
      const weight = q * info.weight
      // A have-only row's value/weight is shown for reference but excluded from the running
      // totals: it's stock you're recorded as already owning, not a new acquisition cost.
      if (!haveOnlyNames.has(n)) {
        totalMatValue += value
        totalMatWeight += weight
      }
      return { name: n, qty: q, value, weight }
    })
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))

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
    breakdownItemNames: finalBreakdownItemNames,
    forcedBreakdownNames,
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
