import { describe, expect, it, vi } from 'vitest'
import type { ItemsMap, RawInfoMap, PlanState } from '../types'

const ITEMS: ItemsMap = {
  Widget: {
    category: 'Test · Widget',
    gameTier: 1,
    value: 10,
    weight: 2,
    recipes: [
      {
        inputs: { Gear: 2, Bolt: 1 },
        output: 1,
        byproducts: {},
        machine: 'Workshop',
        machineTime: '10s',
        handTime: '5s',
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
        byproducts: {},
        machine: 'Workshop',
        machineTime: '5s',
        handTime: null,
        power: null
      }
    ]
  },
  Frame: {
    category: 'Test · Frame',
    gameTier: 1,
    value: 20,
    weight: 5,
    recipes: [
      {
        inputs: { Bolt: 1 },
        output: 1,
        byproducts: {},
        machine: 'Press',
        machineTime: '500s',
        handTime: null,
        power: null
      }
    ]
  },
  // Multi-recipe item whose economically-best recipe isn't index 0 —
  // regression coverage for the "Wire" bug where the plan's materials/via
  // fell back to a hardcoded index 0 instead of the same bestRecipeIndex()
  // fallback the item card uses when nothing's been manually selected.
  Part: {
    category: 'Test · Part',
    gameTier: 1,
    value: 10,
    weight: 1,
    recipes: [
      { inputs: { Costly: 5 }, output: 1, byproducts: {}, machine: 'Workshop', machineTime: '1s', handTime: null, power: null },
      { inputs: { Cheap: 1 }, output: 1, byproducts: {}, machine: 'Workshop', machineTime: '1s', handTime: null, power: null }
    ]
  },
  // Real game item names sometimes start with a lowercase letter (e.g. "c-Crystal Matrix",
  // "h-Crystal Matrix") -- this fixture reproduces that shape to exercise the combinedTrees
  // sort's case-insensitivity, distinct from the plain uppercase-only names above.
  Gadget: {
    category: 'Test · Gadget',
    gameTier: 1,
    value: 8,
    weight: 1,
    recipes: [
      { inputs: { 'a-Alloy': 1, Zeta: 1 }, output: 1, byproducts: {}, machine: 'Workshop', machineTime: '1s', handTime: null, power: null }
    ]
  }
}
const RAW_INFO: RawInfoMap = {
  Bolt: { category: 'Test · Raw', value: 1, weight: 0.1, pending: false },
  Costly: { category: 'Test · Raw', value: 5, weight: 0.1, pending: false },
  Cheap: { category: 'Test · Raw', value: 1, weight: 0.1, pending: false },
  'a-Alloy': { category: 'Test · Raw', value: 1, weight: 0.1, pending: false },
  Zeta: { category: 'Test · Raw', value: 1, weight: 0.1, pending: false }
}

vi.mock('../data', () => ({ ITEMS, RAW_INFO }))

const { computePlanSummary } = await import('../planSummary')

function blankState(overrides: Partial<PlanState> = {}): PlanState {
  return {
    flagged: [],
    selectedRecipe: {},
    machineCounts: {},
    breakdownEnabled: [],
    craftOverride: {},
    stock: {},
    qty: {},
    ...overrides
  }
}

describe('computePlanSummary', () => {
  it('computes item row economics and pools breakdown-enabled demand with buildCraftsRequired', () => {
    const state = blankState({
      flagged: ['Widget'],
      breakdownEnabled: ['Widget'],
      // Gear is a non-flagged prerequisite -- shouldCraftNode() now defaults to false (the Full
      // Breakdown table's "break down" button starts disabled per ingredient), so opt it in
      // explicitly to keep exercising the multi-level cascade this test is actually about.
      craftOverride: { Gear: true },
      qty: { Widget: 5 }
    })
    const summary = computePlanSummary(state)

    expect(summary.itemRows).toHaveLength(1)
    const row = summary.itemRows[0]
    expect(row.name).toBe('Widget')
    expect(row.qty).toBe(5)
    expect(row.value).toBe(50) // 5 * value(10)
    expect(row.weight).toBe(10) // 5 * weight(2)
    // gainLoss = craftedValue - directMaterialCost = 50 - (5*2*Gear.value=30 + 5*1*Bolt.value=5) = 15
    expect(row.gainLoss).toBe(15)

    // Widget is now a node in the same unified graph as its own prerequisites (see the "flagged item
    // that is also a prerequisite" tests below for why) — its own target (needed=5, toCraft=5) shows
    // up as a craftsRequired row alongside Gear's. Widget's direct input Gear(2 per unit * 5 = 10) +
    // Bolt(1*5=5) get pooled into demand, then Gear's own recipe cascades another 2 Bolt per Gear
    // crafted (10 Gear -> 20 Bolt), all consolidated into one Bolt total: 5 (direct) + 20 (via Gear) = 25.
    expect(summary.craftsResult.craftsRequired).toEqual([
      expect.objectContaining({ name: 'Widget', needed: 5, toCraft: 5 }),
      expect.objectContaining({ name: 'Gear', needed: 10, toCraft: 10 })
    ])
    expect(summary.materialRows).toEqual([expect.objectContaining({ name: 'Bolt', qty: 25 })])
  })

  it('routes a non-breakdown item to the flat one-level material demand instead', () => {
    const state = blankState({ flagged: ['Widget'], breakdownEnabled: [], qty: { Widget: 1 } })
    const summary = computePlanSummary(state)
    // Gear itself should NOT be broken down further — its direct demand (2) shows as a material,
    // and Widget's other direct input Bolt(1) too — no cascading through Gear's own recipe. Widget
    // itself is still crafted (it's the flagged target) and still gets its own craftsRequired row.
    const names = summary.materialRows.map((r) => r.name).sort()
    expect(names).toEqual(['Bolt', 'Gear'])
    expect(summary.craftsResult.craftsRequired).toEqual([expect.objectContaining({ name: 'Widget', needed: 1, toCraft: 1 })])
  })

  it('computes overall gain/loss as value of what is actually crafted minus materials needed', () => {
    const state = blankState({ flagged: ['Widget'], breakdownEnabled: ['Widget'], qty: { Widget: 1 }, stock: { Widget: 1 } })
    const summary = computePlanSummary(state)
    // fully covered by stock -> toCraft=0 -> no materials needed -> overallGainLoss should be 0
    expect(summary.itemRows[0].toCraft).toBe(0)
    expect(summary.overallGainLoss).toBe(0)
  })

  it('sorts itemRows ("Items to Craft") alphabetically, not by ITEMS insertion order', () => {
    // ITEMS declares Widget, Gear, Frame in that order -- alphabetical is Frame, Gear, Widget.
    const state = blankState({ flagged: ['Widget', 'Gear', 'Frame'], qty: { Widget: 1, Gear: 1, Frame: 1 } })
    const summary = computePlanSummary(state)
    expect(summary.itemRows.map((r) => r.name)).toEqual(['Frame', 'Gear', 'Widget'])
  })

  it('sorts combinedTrees case-insensitively -- a lowercase-prefixed name like "a-Alloy" sorts near the top, not after every uppercase name', () => {
    const state = blankState({ flagged: ['Gadget'], breakdownEnabled: ['Gadget'], qty: { Gadget: 1 } })
    const summary = computePlanSummary(state)
    // Plain (non-locale) string sort would put 'Zeta' (code point 'Z' = 90) before 'a-Alloy'
    // ('a' = 97) -- the real-world bug this guards against (see planSummary.ts's combinedTrees).
    expect(summary.combinedTrees.map((t) => t.name)).toEqual(['a-Alloy', 'Zeta'])
  })

  it('with no manual recipe selection, uses the same economically-best recipe as the item card (not index 0)', () => {
    // Regression for the "Wire" bug: the item card shows the bestRecipeIndex() recipe as
    // selected by default, but the plan/breakdown fell back to a hardcoded index 0 whenever
    // planState.selectedRecipe had no explicit entry for the item — silently using a different,
    // often-worse recipe than what was visually marked active.
    const state = blankState({ flagged: ['Part'], breakdownEnabled: ['Part'], qty: { Part: 3 } })
    const summary = computePlanSummary(state)
    expect(summary.itemRows[0].via).toBe('Cheap') // recipe index 1's input, not Costly (index 0)
    expect(summary.materialRows).toEqual([expect.objectContaining({ name: 'Cheap', qty: 3 })])
  })
})

describe('handcraft + machine hybrid time', () => {
  // Mirrors the real bug report: "Big" (machine-only, no hand option — like Large Module Kit in a
  // Factory) requires "Small" (hand OR machine — like Module Kit in an Assembler) as an ingredient.
  // The old implementation picked all-hand for Small whenever a hand option existed at all, ignoring
  // a perfectly idle Assembler sitting there the whole time; it should now split Small's own batches
  // between hand-crafting and the Assembler to finish that stage sooner, then still add Big's own
  // (unavoidable, machine-only) stage on top.
  const HYBRID_ITEMS: ItemsMap = {
    Big: {
      category: 'Test · Big',
      gameTier: 1,
      value: 100,
      weight: 1,
      recipes: [
        { inputs: { Small: 1 }, output: 1, byproducts: {}, machine: 'Factory', machineTime: '1440s', handTime: null, power: null }
      ]
    },
    Small: {
      category: 'Test · Small',
      gameTier: 1,
      value: 5,
      weight: 1,
      recipes: [{ inputs: {}, output: 1, byproducts: {}, machine: 'Assembler', machineTime: '9s', handTime: '1s', power: null }]
    }
  }

  function hybridState(overrides: Partial<PlanState> = {}): PlanState {
    return {
      flagged: ['Big'],
      selectedRecipe: {},
      machineCounts: {},
      breakdownEnabled: ['Big'],
      // Small is a non-flagged prerequisite -- opt it into recursing (shouldCraftNode()'s new
      // default is false) so its own hand/machine hybrid timing still gets exercised.
      craftOverride: { Small: true },
      stock: {},
      qty: { Big: 100 },
      ...overrides
    }
  }

  it('uses idle machine capacity for the hand-craftable ingredient instead of hand-crafting all of it', async () => {
    vi.doMock('../data', () => ({ ITEMS: HYBRID_ITEMS, RAW_INFO: {} }))
    vi.resetModules()
    const { computePlanSummary: compute } = await import('../planSummary')
    const summary = compute(hybridState())

    // Big: 100 batches * 1440s, no hand option, 1 Factory owned -> 144000s, unaffected by this fix.
    // Small: 100 batches needed (1 per Big); optimal split sends 90 to hand (90s) and 10 to the
    // Assembler (10 * 9s / 1 machine = 90s), both finishing at 90s — down from 100s doing it all by
    // hand, which is what the old "hand-craft where possible" logic produced.
    expect(summary.totalHybridSeconds).toBeCloseTo(144000 + 90)
    // The pure hand-craft total is unaffected — it's still "what if everything hand-craftable were
    // done entirely by hand", a different, deliberately machine-count-blind metric.
    expect(summary.totalHandSeconds).toBeCloseTo(100)
  })

  it('shortens further as more of the ingredient machine is owned', async () => {
    vi.doMock('../data', () => ({ ITEMS: HYBRID_ITEMS, RAW_INFO: {} }))
    vi.resetModules()
    const { computePlanSummary: compute } = await import('../planSummary')
    const summary = compute(hybridState({ machineCounts: { Assembler: 3 } }))
    // 3 Assemblers: balance point at 75 batches by hand (75s) / 25 by machine (25*9s/3 = 75s).
    expect(summary.totalHybridSeconds).toBeCloseTo(144000 + 75)
  })
})

describe('a flagged item that is also a prerequisite of another flagged item', () => {
  // Real bug report: "Core" is flagged directly (qty 1000, have 100) AND is itself an ingredient of
  // "Chamber" (also flagged, qty 60, needing 2 Core each -> 120 more Core). The old implementation
  // resolved Core's own target (toCraft = 1000 - 100 = 900) completely separately from its demand as
  // Chamber's ingredient (which independently re-subtracted the same 100 "have" again) — silently
  // treating 100 units of stock as if there were 200. Total Core actually needed is 1000 + 120 = 1120;
  // "have" of 100 should come off that combined total exactly once, leaving 1020 to craft — not 920
  // (double-subtracted) and not 900 (Chamber's extra demand dropped entirely).
  const ITEMS: ItemsMap = {
    Core: {
      category: 'Test · Core',
      gameTier: 1,
      value: 10,
      weight: 1,
      recipes: [{ inputs: { Nugget: 3 }, output: 1, byproducts: {}, machine: 'Smelter', machineTime: '1s', handTime: null, power: null }]
    },
    Chamber: {
      category: 'Test · Chamber',
      gameTier: 1,
      value: 50,
      weight: 5,
      recipes: [{ inputs: { Core: 2 }, output: 1, byproducts: {}, machine: 'Assembler', machineTime: '1s', handTime: null, power: null }]
    }
  }
  const RAW_INFO: RawInfoMap = { Nugget: { category: 'Test · Raw', value: 1, weight: 0.1, pending: false } }

  function state(overrides: Partial<PlanState> = {}): PlanState {
    return {
      flagged: ['Core', 'Chamber'],
      selectedRecipe: {},
      machineCounts: {},
      breakdownEnabled: ['Core', 'Chamber'],
      craftOverride: {},
      stock: { Core: 100 },
      qty: { Core: 1000, Chamber: 60 },
      ...overrides
    }
  }

  it('subtracts "have" once against the combined total, not once per role', async () => {
    vi.doMock('../data', () => ({ ITEMS, RAW_INFO }))
    vi.resetModules()
    const { computePlanSummary: compute } = await import('../planSummary')
    const summary = compute(state())

    const coreRow = summary.craftsResult.craftsRequired.find((r) => r.name === 'Core')
    expect(coreRow).toMatchObject({ needed: 1120, have: 100, toCraft: 1020, batches: 1020 })

    const chamberRow = summary.craftsResult.craftsRequired.find((r) => r.name === 'Chamber')
    expect(chamberRow).toMatchObject({ needed: 60, have: 0, toCraft: 60, batches: 60 })

    // 3 Nugget per Core, 1020 Core to craft -> 3060, not 2760 (the old double-subtracted result).
    // Core itself also shows up now (qty 100, its recorded stock) -- Core is crafted, never a flat
    // "acquire" entry on its own, so without surfacing stocked items directly the 100 the player is
    // meant to already have would never appear anywhere in this table.
    expect(summary.materialRows).toEqual([
      expect.objectContaining({ name: 'Core', qty: 100 }),
      expect.objectContaining({ name: 'Nugget', qty: 3060 })
    ])
    // Core's stocked-qty row doesn't count toward the acquisition total -- it's stock already owned,
    // not a new cost. Only Nugget (the real acquire-need) contributes.
    const nuggetRow = summary.materialRows.find((r) => r.name === 'Nugget')!
    expect(summary.totalMatValue).toBe(nuggetRow.value)
    expect(summary.totalMatWeight).toBe(nuggetRow.weight)

    // The "Items to Craft" row for Core keeps showing ITS OWN target in isolation (1000 - 100 have =
    // 900) — deliberately different from the 1020 combined total above, which also covers Chamber's
    // extra demand for Core.
    const coreItemRow = summary.itemRows.find((r) => r.name === 'Core')
    expect(coreItemRow).toMatchObject({ qty: 1000, have: 100, toCraft: 900 })
  })

  it('still reports the correct total with have=0 (no double-subtraction to trigger)', async () => {
    vi.doMock('../data', () => ({ ITEMS, RAW_INFO }))
    vi.resetModules()
    const { computePlanSummary: compute } = await import('../planSummary')
    const summary = compute(state({ stock: {} }))
    const coreRow = summary.craftsResult.craftsRequired.find((r) => r.name === 'Core')
    expect(coreRow).toMatchObject({ needed: 1120, have: 0, toCraft: 1120, batches: 1120 })
    expect(summary.materialRows).toEqual([expect.objectContaining({ name: 'Nugget', qty: 3360 })])
  })
})

describe('a flagged item whose own target is covered by stock but is also short as an ingredient', () => {
  // Real bug report: "Pipe" flagged directly (qty 100, have 100 -- its own target row already reads
  // "0 to craft") is ALSO an ingredient of "Pump" (flagged, qty 20, needing 2 Pipe each -> 40 more
  // Pipe). Combined demand is 140; the 100 in stock only covers 100 of that, leaving 40 that must
  // still be crafted. Turning Pipe's own breakdown off in that state used to be a silent no-op for a
  // different reason than intended (buildCraftsRequired never even looks at craftOverride for a
  // flagged name) — worse, if it HAD taken effect, the 40 that must still be crafted would fall out
  // as "acquire 40 more Pipe" — a self-referential, confusing answer for something already being
  // crafted via its own recipe. Forcing keeps it recursing so the shortfall resolves down through
  // Pipe's real recipe (Copper Ingot, which itself cascades to Copper Ore) instead.
  const ITEMS: ItemsMap = {
    Pipe: {
      category: 'Test · Pipe',
      gameTier: 1,
      value: 5,
      weight: 1,
      recipes: [{ inputs: { 'Copper Ingot': 2 }, output: 1, byproducts: {}, machine: 'Press', machineTime: '1s', handTime: null, power: null }]
    },
    Pump: {
      category: 'Test · Pump',
      gameTier: 2,
      value: 40,
      weight: 4,
      recipes: [{ inputs: { Pipe: 2 }, output: 1, byproducts: {}, machine: 'Assembler', machineTime: '1s', handTime: null, power: null }]
    },
    'Copper Ingot': {
      category: 'Test · Copper Ingot',
      gameTier: 1,
      value: 2,
      weight: 0.5,
      recipes: [{ inputs: { 'Copper Ore': 1 }, output: 1, byproducts: {}, machine: 'Smelter', machineTime: '1s', handTime: null, power: null }]
    }
  }
  const RAW_INFO: RawInfoMap = { 'Copper Ore': { category: 'Test · Raw', value: 1, weight: 0.2, pending: false } }

  // breakdownEnabled deliberately excludes Pipe -- as if the player (or a UI bug routing the click to
  // the wrong flag) had turned its breakdown off. The forced condition should override this regardless.
  function state(overrides: Partial<PlanState> = {}): PlanState {
    return {
      flagged: ['Pipe', 'Pump'],
      selectedRecipe: {},
      machineCounts: {},
      breakdownEnabled: ['Pump'],
      // Copper Ingot is a non-flagged prerequisite of Pipe -- opt it into recursing (shouldCraftNode()'s
      // new default is false) so the forced-Pipe cascade still reaches all the way to Copper Ore.
      craftOverride: { 'Copper Ingot': true },
      stock: { Pipe: 100 },
      qty: { Pipe: 100, Pump: 20 },
      ...overrides
    }
  }

  it('forces Pipe to keep recursing despite breakdownEnabled excluding it, cascading all the way to Copper Ore', async () => {
    vi.doMock('../data', () => ({ ITEMS, RAW_INFO }))
    vi.resetModules()
    const { computePlanSummary: compute } = await import('../planSummary')
    const summary = compute(state())

    expect(summary.forcedBreakdownNames.has('Pipe')).toBe(true)

    const pipeItemRow = summary.itemRows.find((r) => r.name === 'Pipe')
    expect(pipeItemRow).toMatchObject({ qty: 100, have: 100, toCraft: 0, breakdownForced: true, breakdownEnabled: true })

    const pipeRow = summary.craftsResult.craftsRequired.find((r) => r.name === 'Pipe')
    expect(pipeRow).toMatchObject({ needed: 140, have: 100, toCraft: 40, batches: 40 })

    // 40 Pipe to craft * 2 Copper Ingot each -> 80 Copper Ingot, all the way down to 80 Copper Ore --
    // NOT "acquire 40x Pipe" (self-referential) and not stopping at "Copper Ingot" either.
    const copperIngotRow = summary.craftsResult.craftsRequired.find((r) => r.name === 'Copper Ingot')
    expect(copperIngotRow).toMatchObject({ needed: 80, have: 0, toCraft: 80, batches: 80 })
    // Pure alphabetical order (not grouped by category) -- "Copper Ore" sorts before "Pipe".
    expect(summary.materialRows).toEqual([
      expect.objectContaining({ name: 'Copper Ore', qty: 80 }),
      expect.objectContaining({ name: 'Pipe', qty: 100 }) // the have-only backstop row, see the Core/Chamber suite above
    ])
  })

  it('does not force when the combined demand is already fully covered by stock', async () => {
    vi.doMock('../data', () => ({ ITEMS, RAW_INFO }))
    vi.resetModules()
    const { computePlanSummary: compute } = await import('../planSummary')
    const summary = compute(state({ stock: { Pipe: 140 } }))
    expect(summary.forcedBreakdownNames.size).toBe(0)
    const pipeRow = summary.craftsResult.craftsRequired.find((r) => r.name === 'Pipe')
    expect(pipeRow).toMatchObject({ needed: 140, have: 140, toCraft: 0 })
  })

  it('does not force when Pipe\'s own target alone still needs crafting (not yet covered by stock)', async () => {
    vi.doMock('../data', () => ({ ITEMS, RAW_INFO }))
    vi.resetModules()
    const { computePlanSummary: compute } = await import('../planSummary')
    const summary = compute(state({ stock: { Pipe: 50 } })) // own target (100) not yet covered
    expect(summary.forcedBreakdownNames.size).toBe(0)
    const pipeItemRow = summary.itemRows.find((r) => r.name === 'Pipe')
    expect(pipeItemRow!.toCraft).toBe(50) // own shortfall alone, nonzero -- not the ambiguous case
  })
})

describe('machine bottleneck detection', () => {
  // Widget (breakdown on, qty 10) needs Workshop for itself (10 batches *
  // 10s = 100s) plus Workshop again for its Gear input (20 batches * 5s =
  // 100s) = 200s Workshop total. Frame (qty 1) needs Press for 500s. Press
  // is the slower one at count=1, so it should be the marked bottleneck —
  // mirrors the real "Wire needs Workshop, its Copper Ingot input needs a
  // Smelter" case that looks broken if you only watch the total after
  // bumping the machine that ISN'T the one actually gating it.
  function twoMachineState(overrides: Partial<PlanState> = {}): PlanState {
    return blankState({
      flagged: ['Widget', 'Frame'],
      breakdownEnabled: ['Widget'],
      // Gear is a non-flagged prerequisite of Widget -- opt it into recursing (shouldCraftNode()'s
      // new default is false) so its own Workshop time still counts toward the bottleneck total.
      craftOverride: { Gear: true },
      qty: { Widget: 10, Frame: 1 },
      ...overrides
    })
  }

  it('marks the slower machine as the bottleneck and sizes the total to it', () => {
    const summary = computePlanSummary(twoMachineState())
    const byName = Object.fromEntries(summary.machineRows.map((r) => [r.machine, r]))
    expect(byName.Workshop).toMatchObject({ adjusted: 200, isBottleneck: false })
    expect(byName.Press).toMatchObject({ adjusted: 500, isBottleneck: true })
    expect(summary.bottleneckSeconds).toBe(500)
  })

  it('raising the non-bottleneck machine count leaves the total unchanged', () => {
    const summary = computePlanSummary(twoMachineState({ machineCounts: { Workshop: 10 } }))
    // Workshop's own per-machine time drops, but Press (untouched, still count 1) still gates the total.
    const byName = Object.fromEntries(summary.machineRows.map((r) => [r.machine, r]))
    expect(byName.Workshop.adjusted).toBe(20)
    expect(summary.bottleneckSeconds).toBe(500)
  })

  it('raising the bottleneck machine count reduces the total and can hand the bottleneck to the other machine', () => {
    const summary = computePlanSummary(twoMachineState({ machineCounts: { Press: 5 } }))
    const byName = Object.fromEntries(summary.machineRows.map((r) => [r.machine, r]))
    expect(byName.Press.adjusted).toBe(100)
    expect(byName.Workshop).toMatchObject({ adjusted: 200, isBottleneck: true })
    expect(byName.Press.isBottleneck).toBe(false)
    expect(summary.bottleneckSeconds).toBe(200)
  })
})
