import { ITEMS } from './data'
import { isCraftable, materialInfo } from './dataAccess'
import { bestOwnedRecipeIndex } from './blueprintStore'
import { parseDuration } from './format'
import type { BreakdownNode, CraftRequiredRow, CraftsRequiredResult, PlanState } from './types'

/**
 * The subset of a plan's state this module actually needs, kept explicit
 * (rather than reading a global mutable planState like the legacy tool did)
 * so resolveCraftTree/buildCraftsRequired stay pure and unit-testable.
 * `flagged`/`breakdownEnabled` are optional and default to "nothing flagged"
 * — every existing caller that only ever dealt with prerequisite items (not
 * flagged/target items) keeps working unchanged.
 */
export type CraftContext = Pick<PlanState, 'selectedRecipe' | 'craftOverride' | 'stock' | 'machineCounts'> & {
  flagged?: string[]
  breakdownEnabled?: string[]
}

export function getStock(ctx: Pick<CraftContext, 'stock'>, name: string): number {
  const v = ctx.stock[name]
  return v === undefined || v === null || Number.isNaN(v) || v < 0 ? 0 : v
}

/** Whether a craftable item encountered in a breakdown tree should keep recursing (default: yes). */
export function shouldCraftNode(ctx: Pick<CraftContext, 'craftOverride'>, name: string): boolean {
  const v = ctx.craftOverride[name]
  return v === undefined ? true : v
}

/** How many of a given machine the player owns — defaults to 1 until set. */
export function getMachineCount(ctx: Pick<CraftContext, 'machineCounts'>, machine: string): number {
  const v = ctx.machineCounts[machine]
  return v === undefined || v === null || Number.isNaN(v) || v < 1 ? 1 : v
}

/**
 * The fastest one stage (one recipe's batches) can finish when both a hand-craft option and machine
 * time are available: splits the batches between hand-crafting (done one at a time, serially) and the
 * owned machines of that recipe's type (running in parallel, `machineCount` at once) so the two
 * finish at the same moment, rather than doing every batch by hand and leaving the machine idle for
 * the whole stage. `batches * machineTimeSeconds / (handTimeSeconds * machineCount + machineTimeSeconds)`
 * is the number of batches sent to hand-crafting at that balance point; multiplying back by
 * handTimeSeconds gives the (equal) time each side takes. This value always lands strictly between
 * "every batch by hand" and "every batch by machine" — the two extremes this same formula reduces to
 * when handTimeSeconds is 0 or machineTimeSeconds is 0.
 */
export function optimalStageSeconds(
  batches: number,
  machineTimeSeconds: number,
  handTimeSeconds: number | null,
  machineCount: number
): number {
  if (batches <= 0) return 0
  if (handTimeSeconds === null) return (batches * machineTimeSeconds) / machineCount
  const handBatches = (batches * machineTimeSeconds) / (handTimeSeconds * machineCount + machineTimeSeconds)
  return handBatches * handTimeSeconds
}

/**
 * Recursively builds the illustrative "full breakdown" tree structure — this
 * is purely structural/visual (what depends on what, and roughly how much,
 * per branch) and is NOT the source of truth for any totals, because the
 * same craftable item can appear more than once nested at different depths
 * under different branches. Resolving/rounding each occurrence independently
 * both overstates materials (each occurrence rounds up separately instead of
 * once, after summing) and can't share a single "have" input per item. The
 * authoritative, consolidated numbers live in buildCraftsRequired() instead.
 */
export function resolveCraftTree(
  ctx: CraftContext,
  name: string,
  qtyNeeded: number,
  path: Set<string>,
  allowRecursion: boolean,
  takeStock: (name: string, qtyNeeded: number) => number
): BreakdownNode {
  const craftable = isCraftable(name)
  const node: BreakdownNode = { name, qtyNeeded, craftable, children: [] }
  if (qtyNeeded <= 0) return node

  const wantsRecurse = craftable && allowRecursion && !path.has(name) && shouldCraftNode(ctx, name)
  if (!wantsRecurse) {
    if (craftable && allowRecursion) {
      // player deselected "break down" — plain acquisition, full stop. No stock lookup: acquire-only
      // items always count their full demand toward "Materials needed" regardless of stock.
      node.qtyToCraft = qtyNeeded
      node.acquireOnly = true
      return node
    }
    // genuinely non-craftable (a raw material) — keeps its own stock lookup/status.
    let qtyFromStock = 0
    let qtyToCraft = qtyNeeded
    if (allowRecursion) {
      qtyFromStock = takeStock(name, qtyNeeded)
      qtyToCraft = Math.max(0, qtyNeeded - qtyFromStock)
    }
    node.qtyFromStock = qtyFromStock
    node.qtyToCraft = qtyToCraft
    return node
  }

  const idx = ctx.selectedRecipe[name] ?? bestOwnedRecipeIndex(name)
  const recipe = ITEMS[name].recipes[idx]
  node.recipe = recipe
  // purely local/illustrative sizing for this one branch — not batch-rounded, not stock-adjusted
  // (both happen once, consolidated across every branch, in buildCraftsRequired()).
  const localMult = recipe.output ? qtyNeeded / recipe.output : 0
  const nextPath = new Set(path)
  nextPath.add(name)
  node.children = Object.entries(recipe.inputs).map(([mat, amt]) =>
    resolveCraftTree(ctx, mat, amt * localMult, nextPath, allowRecursion, takeStock)
  )
  return node
}

/**
 * The authoritative materials/time/byproduct calculation for everything
 * demanded in the plan. Unlike the visual tree above, this treats the whole
 * plan as one dependency graph: every occurrence of a given craftable item,
 * anywhere in the graph — including a flagged/target item that is *also*
 * needed as an ingredient elsewhere — is summed into one total BEFORE stock
 * is subtracted or the batch count is rounded up, exactly once per distinct
 * item, and that item's own recipe inputs are then pushed down using its
 * (now whole-batch) craft count. Requires processing items in dependency
 * order (every consumer of an item processed before the item itself), found
 * via a reverse-postorder DFS — equivalent to a topological sort, and robust
 * to the same item being needed by several branches.
 *
 * `initialDemand` is seeded with BOTH every flagged item's own target
 * quantity AND the direct ingredient demand of anything else — a flagged
 * item that also happens to be a prerequisite of another flagged item is
 * therefore a single node here, with its stock ("have") counted against the
 * combined total exactly once. Previously the flagged item's own demand was
 * resolved separately (in planSummary's item-row loop) from its demand as a
 * prerequisite (here), each subtracting the same "have" independently —
 * silently pretending twice as much stock existed as actually did.
 */
export function buildCraftsRequired(ctx: CraftContext, initialDemand: Record<string, number>): CraftsRequiredResult {
  const flagged = ctx.flagged ?? []
  const breakdownEnabled = ctx.breakdownEnabled ?? []

  const visited = new Set<string>()
  const visiting = new Set<string>()
  const postorder: string[] = []
  // `isCrafted`: does this node get a craftsRequired row (batches/toCraft/machine time) at all, vs
  // showing up as a flat `materials` entry? `recurse`: do we cascade its own recipe inputs further
  // down (into rawDemand) or stop here? For a prerequisite item these are the same question — turning
  // off its breakdown means "just acquire it, I don't need its inputs at all". For a flagged/target
  // item they're different — it's always being crafted (that's the point of flagging it and setting a
  // target quantity) regardless of whether its OWN ingredients get recursed into further.
  const nodeMeta: Record<string, { isCrafted: boolean; recurse: boolean; recipe?: (typeof ITEMS)[string]['recipes'][number] }> = {}

  function discover(name: string): void {
    if (visited.has(name) || visiting.has(name)) return // already scheduled, or a cycle — stop here
    visiting.add(name)
    const craftable = isCraftable(name)
    const isFlagged = flagged.includes(name)
    // A flagged name should always be a real craftable item, but fall back to treating it as a flat
    // material rather than crashing on ITEMS[name] below if stale/corrupted persisted state ever
    // names something that no longer exists.
    const isCrafted = isFlagged ? craftable : craftable && shouldCraftNode(ctx, name)
    const recurse = isFlagged ? craftable && breakdownEnabled.includes(name) : isCrafted
    const meta: { isCrafted: boolean; recurse: boolean; recipe?: (typeof ITEMS)[string]['recipes'][number] } = { isCrafted, recurse }
    if (isCrafted) {
      meta.recipe = ITEMS[name].recipes[ctx.selectedRecipe[name] ?? bestOwnedRecipeIndex(name)]
      if (recurse) Object.keys(meta.recipe.inputs).forEach(discover)
    }
    nodeMeta[name] = meta
    visiting.delete(name)
    visited.add(name)
    postorder.push(name)
  }
  Object.keys(initialDemand)
    .sort()
    .forEach(discover)
  const processingOrder = postorder.slice().reverse() // every consumer before every one of its ingredients

  const rawDemand: Record<string, number> = {}
  Object.entries(initialDemand).forEach(([mat, q]) => {
    rawDemand[mat] = (rawDemand[mat] || 0) + q
  })

  const craftsRequired: CraftRequiredRow[] = []
  const materials: Record<string, number> = {}
  const byproducts: Record<string, number> = {}
  let totalByproductValue = 0
  const machineSeconds: Record<string, number> = {}
  let totalHandSeconds = 0
  let totalHybridSeconds = 0

  processingOrder.forEach((name) => {
    const needed = rawDemand[name] || 0
    if (needed <= 0) return
    const meta = nodeMeta[name]
    if (!meta.isCrafted) {
      // raw material, or a craftable item the player chose to acquire rather than craft — full
      // demand counts toward "Materials needed" regardless of stock.
      materials[name] = (materials[name] || 0) + needed
      return
    }
    const have = getStock(ctx, name)
    const toCraft = Math.max(0, needed - have)
    const recipe = meta.recipe!
    const batches = recipe.output ? Math.ceil(toCraft / recipe.output) : 0
    const excess = recipe.output ? batches * recipe.output - toCraft : 0

    craftsRequired.push({ name, needed, have, toCraft, batches, excess, recipe })

    // Stock already covers this node's demand in full (toCraft/batches both 0) — nothing is actually
    // produced, so skip every batch-scaled side effect below. Left unguarded, `amt * 0` still ran
    // through the `(x[key] || 0) + …` accumulators and planted spurious zero-value entries in
    // materials/byproducts/machineSeconds for ingredients that were never actually needed.
    if (batches > 0) {
      const machineTimeSeconds = parseDuration(recipe.machineTime)
      const handTimeSeconds = recipe.handTime ? parseDuration(recipe.handTime) : null
      machineSeconds[recipe.machine] = (machineSeconds[recipe.machine] || 0) + batches * machineTimeSeconds
      if (handTimeSeconds) totalHandSeconds += batches * handTimeSeconds
      totalHybridSeconds += optimalStageSeconds(batches, machineTimeSeconds, handTimeSeconds, getMachineCount(ctx, recipe.machine))
      Object.entries(recipe.byproducts).forEach(([b, amt]) => {
        const producedQty = amt * batches
        byproducts[b] = (byproducts[b] || 0) + producedQty
        totalByproductValue += producedQty * materialInfo(b).value
      })
      // If this node isn't recursing further (breakdown off), its inputs are being acquired directly
      // rather than crafted — they go straight to flat `materials`, not cascaded into rawDemand.
      Object.entries(recipe.inputs).forEach(([mat, amt]) => {
        if (meta.recurse) {
          rawDemand[mat] = (rawDemand[mat] || 0) + amt * batches // consolidated, batch-adjusted demand for the next level down
        } else {
          materials[mat] = (materials[mat] || 0) + amt * batches
        }
      })
    }
  })

  return {
    craftsRequired,
    materials,
    byproducts,
    totalByproductValue,
    machineSeconds,
    totalHandSeconds,
    totalHybridSeconds,
    allNames: visited
  }
}
