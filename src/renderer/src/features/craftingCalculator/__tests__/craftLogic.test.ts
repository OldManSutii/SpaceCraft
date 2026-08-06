import { describe, expect, it, vi } from 'vitest'
import type { ItemsMap, RawInfoMap } from '../types'

// A small synthetic dataset, decoupled from the real ~400-record game
// dataset, so expected outputs here can be hand-verified. Gear and Bolt are
// deliberately shared between two different demand sources below — that's
// the exact case buildCraftsRequired() exists to consolidate correctly
// (each occurrence rounded/stocked once, not once per branch).
const ITEMS: ItemsMap = {
  Widget: {
    category: 'Test · Widget',
    gameTier: 1,
    value: 10,
    weight: 1,
    recipes: [
      {
        inputs: { Gear: 2 },
        output: 3,
        byproducts: {},
        machine: 'Workshop',
        machineTime: '9s',
        handTime: null,
        power: null
      }
    ]
  },
  Gear: {
    category: 'Test · Gear',
    gameTier: 1,
    value: 3,
    weight: 1,
    recipes: [
      {
        inputs: { Bolt: 2 },
        output: 1,
        byproducts: { Scrap: 1 },
        machine: 'Workshop',
        machineTime: '5s',
        handTime: null,
        power: null
      }
    ]
  }
}
const RAW_INFO: RawInfoMap = {
  Bolt: { category: 'Test · Raw', value: 1, weight: 0.1, pending: false },
  Scrap: { category: 'Test · Raw', value: 0.5, weight: 0.1, pending: false },
  Costly: { category: 'Test · Raw', value: 5, weight: 0.1, pending: false },
  Cheap: { category: 'Test · Raw', value: 1, weight: 0.1, pending: false }
}

// Multi-recipe item whose economically-best recipe (highest value-out minus
// cost-in, see bestRecipeIndex) is NOT recipe index 0 — reproduces the "Wire"
// bug where crafting math fell back to a hardcoded index 0 instead of the
// same bestRecipeIndex() fallback the UI uses when nothing's been manually
// selected yet.
ITEMS.Part = {
  category: 'Test · Part',
  gameTier: 1,
  value: 10,
  weight: 1,
  recipes: [
    { inputs: { Costly: 5 }, output: 1, byproducts: {}, machine: 'Workshop', machineTime: '1s', handTime: null, power: null },
    { inputs: { Cheap: 1 }, output: 1, byproducts: {}, machine: 'Workshop', machineTime: '1s', handTime: null, power: null }
  ]
}

vi.mock('../data', () => ({ ITEMS, RAW_INFO }))

const { buildCraftsRequired, resolveCraftTree, getStock, shouldCraftNode, optimalStageSeconds } = await import('../craftLogic')
const { bestRecipeIndex } = await import('../dataAccess')

function blankCtx() {
  return { selectedRecipe: {}, craftOverride: {}, stock: {}, machineCounts: {} }
}

// shouldCraftNode() now defaults to false (acquire directly) -- these fixtures opt the
// specific top-level demanded name(s) into recursing, matching the old default, so each
// test still exercises the multi-level cascade/consolidation behavior it's actually about.
function craftingCtx(...names: string[]) {
  return { ...blankCtx(), craftOverride: Object.fromEntries(names.map((n) => [n, true])) }
}

describe('buildCraftsRequired', () => {
  it('consolidates a shared material once across a direct demand and a cascading recipe demand', () => {
    // Bolt is demanded directly (1) AND indirectly via Gear's recipe (2 per
    // Gear, 4 Gear needed -> 8) — both must sum into ONE total of 9 before
    // batching/stock, not be resolved as two separate 1 + (2*4 rounded) pieces.
    const result = buildCraftsRequired(craftingCtx('Gear'), { Gear: 4, Bolt: 1 })

    expect(result.craftsRequired).toEqual([
      expect.objectContaining({ name: 'Gear', needed: 4, have: 0, toCraft: 4, batches: 4, excess: 0 })
    ])
    expect(result.materials).toEqual({ Bolt: 9 })
    expect(result.byproducts).toEqual({ Scrap: 4 })
    expect(result.totalByproductValue).toBeCloseTo(2) // 4 Scrap * 0.5 value
    expect(result.machineSeconds).toEqual({ Workshop: 20 }) // 4 batches * 5s
    expect(result.totalHybridSeconds).toBe(20) // no handTime, falls back to machine time
    expect(result.allNames.has('Gear')).toBe(true)
    expect(result.allNames.has('Bolt')).toBe(true)
  })

  it('rounds batches up and reports the resulting excess', () => {
    // Widget's recipe outputs 3 per batch; needing 7 requires 3 batches (9
    // produced), an excess of 2 the player didn't ask for but gets anyway.
    const result = buildCraftsRequired(craftingCtx('Widget'), { Widget: 7 } as unknown as Record<string, number>)
    // Widget isn't itself demanded via combinedDemand in the real flow (it'd be a flagged item, not a
    // material demand) but the batching math is identical for any craftable node, so this still
    // validates ceil()/excess correctly using Widget's 3-per-batch recipe.
    const widgetRow = result.craftsRequired.find((r) => r.name === 'Widget')
    expect(widgetRow).toMatchObject({ needed: 7, toCraft: 7, batches: 3, excess: 2 })
  })

  it('subtracts stock before computing how much still needs crafting', () => {
    const ctx = { ...craftingCtx('Gear'), stock: { Gear: 3 } }
    const result = buildCraftsRequired(ctx, { Gear: 4 })
    const gearRow = result.craftsRequired.find((r) => r.name === 'Gear')
    expect(gearRow).toMatchObject({ needed: 4, have: 3, toCraft: 1, batches: 1, excess: 0 })
    // Bolt demand should be sized to the 1 batch actually crafted, not the full 4 needed.
    expect(result.materials).toEqual({ Bolt: 2 })
  })

  it('treats an item with craftOverride=false as a raw acquisition, not a breakdown', () => {
    const ctx = { ...blankCtx(), craftOverride: { Gear: false } }
    const result = buildCraftsRequired(ctx, { Gear: 4 })
    expect(result.craftsRequired).toEqual([])
    expect(result.materials).toEqual({ Gear: 4 })
  })

  it('treats a craftable prerequisite with no craftOverride entry at all as a raw acquisition too -- the "break down" button in the Full Breakdown table starts disabled by default', () => {
    const result = buildCraftsRequired(blankCtx(), { Gear: 4 })
    expect(result.craftsRequired).toEqual([])
    expect(result.materials).toEqual({ Gear: 4 })
  })

  it('falls back to the economically-best recipe (not index 0) when nothing is manually selected', () => {
    expect(bestRecipeIndex('Part')).toBe(1) // the Cheap-input recipe, not the Costly one at index 0
    const result = buildCraftsRequired(craftingCtx('Part'), { Part: 2 })
    const partRow = result.craftsRequired.find((r) => r.name === 'Part')
    expect(partRow?.recipe.inputs).toEqual({ Cheap: 1 })
    expect(result.materials).toEqual({ Cheap: 2 })
    expect(result.materials.Costly).toBeUndefined()
  })

  it('a flagged item that is also demanded as a prerequisite ingredient consolidates into one node (have subtracted once)', () => {
    // Gear is flagged directly (target 2, have 1) AND demanded as Widget's ingredient (2 per Widget
    // batch, 2 Widget batches for 4 Widgets needed -> 4 more Gear). Both must land on the SAME node —
    // needed = 2 + 4 = 6, have (1) subtracted once -> toCraft 5, not two separate nodes each
    // independently subtracting the same 1 unit of stock.
    const ctx = { ...craftingCtx('Widget'), stock: { Gear: 1 }, flagged: ['Gear'], breakdownEnabled: ['Gear'] }
    const result = buildCraftsRequired(ctx, { Widget: 4, Gear: 2 })
    const gearRow = result.craftsRequired.find((r) => r.name === 'Gear')
    expect(gearRow).toMatchObject({ needed: 6, have: 1, toCraft: 5, batches: 5 })
    expect(result.materials).toEqual({ Bolt: 10 }) // 2 Bolt per Gear batch * 5 batches
  })

  it('breaks a self-referential cycle instead of infinite-looping', async () => {
    const cyclicItems: ItemsMap = {
      A: {
        category: 'Test',
        gameTier: 1,
        value: 1,
        weight: 1,
        recipes: [{ inputs: { B: 1 }, output: 1, byproducts: {}, machine: 'M', machineTime: '1s', handTime: null, power: null }]
      },
      B: {
        category: 'Test',
        gameTier: 1,
        value: 1,
        weight: 1,
        recipes: [{ inputs: { A: 1 }, output: 1, byproducts: {}, machine: 'M', machineTime: '1s', handTime: null, power: null }]
      }
    }
    vi.doMock('../data', () => ({ ITEMS: cyclicItems, RAW_INFO: {} }))
    vi.resetModules()
    const { buildCraftsRequired: build } = await import('../craftLogic')
    expect(() => build(blankCtx(), { A: 2 })).not.toThrow()
  })
})

describe('optimalStageSeconds', () => {
  it('splits batches between hand-crafting and one owned machine so both finish together', () => {
    // 100 batches, 9s/batch by machine, 1s/batch by hand, 1 machine owned: the balance point sends
    // 90 batches to hand (90s) and 10 to the machine (10 * 9s / 1 machine = 90s) — both finish at 90s,
    // faster than either "all by hand" (100s) or "all by machine" (900s).
    expect(optimalStageSeconds(100, 9, 1, 1)).toBeCloseTo(90)
  })

  it('sends more batches to machine time as owned machine count rises', () => {
    // Same recipe, 3 machines owned this time: budget scales with machine count, so more batches can
    // go to machine before it stops paying off — balance point at 75 batches by hand (75s), 25 by
    // machine (25 * 9s / 3 machines = 75s).
    expect(optimalStageSeconds(100, 9, 1, 3)).toBeCloseTo(75)
  })

  it('falls back to plain machine-time/count when there is no hand-craft option at all', () => {
    expect(optimalStageSeconds(10, 20, null, 2)).toBe(100)
  })

  it('returns 0 for zero batches', () => {
    expect(optimalStageSeconds(0, 9, 1, 1)).toBe(0)
  })
})

describe('resolveCraftTree', () => {
  it('consumes from a shared stock pool across occurrences via the takeStock callback', () => {
    const ctx = { ...blankCtx(), stock: { Bolt: 3 } }
    const stockRemaining: Record<string, number> = {}
    const takeStock = (name: string, qtyNeeded: number): number => {
      if (stockRemaining[name] === undefined) stockRemaining[name] = getStock(ctx, name)
      const used = Math.min(stockRemaining[name], qtyNeeded)
      stockRemaining[name] -= used
      return used
    }

    // Two separate resolveCraftTree calls simulate two branches both wanting Bolt directly.
    const node1 = resolveCraftTree(ctx, 'Bolt', 2, new Set(), true, takeStock)
    const node2 = resolveCraftTree(ctx, 'Bolt', 2, new Set(), true, takeStock)

    expect(node1.qtyFromStock).toBe(2)
    expect(node1.qtyToCraft).toBe(0)
    // only 1 left in the shared pool by the second call
    expect(node2.qtyFromStock).toBe(1)
    expect(node2.qtyToCraft).toBe(1)
  })

  it('stops recursing and marks acquireOnly when shouldCraftNode is false', () => {
    const ctx = { ...blankCtx(), craftOverride: { Gear: false } }
    expect(shouldCraftNode(ctx, 'Gear')).toBe(false)
    const node = resolveCraftTree(ctx, 'Gear', 5, new Set(), true, () => 0)
    expect(node.acquireOnly).toBe(true)
    expect(node.qtyToCraft).toBe(5)
    expect(node.children).toEqual([])
  })

  it('defaults to acquireOnly (not recursing) for a craftable item with no craftOverride entry at all', () => {
    // shouldCraftNode's default -- the Full Breakdown table's "break down" button starts
    // disabled per ingredient until the player explicitly opts it in.
    expect(shouldCraftNode(blankCtx(), 'Gear')).toBe(false)
    const node = resolveCraftTree(blankCtx(), 'Gear', 5, new Set(), true, () => 0)
    expect(node.acquireOnly).toBe(true)
    expect(node.qtyToCraft).toBe(5)
    expect(node.children).toEqual([])
  })

  it('recurses when craftOverride is explicitly true', () => {
    const ctx = { ...blankCtx(), craftOverride: { Gear: true } }
    expect(shouldCraftNode(ctx, 'Gear')).toBe(true)
    const node = resolveCraftTree(ctx, 'Gear', 5, new Set(), true, () => 0)
    expect(node.acquireOnly).toBeUndefined()
    expect(node.recipe).toBeDefined()
  })

  it('does not recurse into an item already on the current path (cycle guard)', () => {
    const ctx = blankCtx()
    const path = new Set(['Gear'])
    const node = resolveCraftTree(ctx, 'Gear', 5, path, true, () => 0)
    expect(node.acquireOnly).toBe(true)
  })
})
