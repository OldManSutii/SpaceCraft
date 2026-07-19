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
  }
}
const RAW_INFO: RawInfoMap = {
  Bolt: { category: 'Test · Raw', value: 1, weight: 0.1, pending: false },
  Costly: { category: 'Test · Raw', value: 5, weight: 0.1, pending: false },
  Cheap: { category: 'Test · Raw', value: 1, weight: 0.1, pending: false }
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

    // Widget's direct input Gear(2 per unit * 5 = 10) + Bolt(1*5=5) get pooled into combinedDemand,
    // then Gear's own recipe cascades another 2 Bolt per Gear crafted (10 Gear -> 20 Bolt), all
    // consolidated by buildCraftsRequired into one Bolt total: 5 (direct) + 20 (via Gear) = 25.
    expect(summary.craftsResult.craftsRequired).toEqual([expect.objectContaining({ name: 'Gear', needed: 10, toCraft: 10 })])
    expect(summary.materialRows).toEqual([expect.objectContaining({ name: 'Bolt', qty: 25 })])
  })

  it('routes a non-breakdown item to the flat one-level material demand instead', () => {
    const state = blankState({ flagged: ['Widget'], breakdownEnabled: [], qty: { Widget: 1 } })
    const summary = computePlanSummary(state)
    // Gear itself should NOT be broken down further — its direct demand (2) shows as a material,
    // and Widget's other direct input Bolt(1) too — no cascading through Gear's own recipe.
    const names = summary.materialRows.map((r) => r.name).sort()
    expect(names).toEqual(['Bolt', 'Gear'])
    expect(summary.craftsResult.craftsRequired).toEqual([])
  })

  it('computes overall gain/loss as value of what is actually crafted minus materials needed', () => {
    const state = blankState({ flagged: ['Widget'], breakdownEnabled: ['Widget'], qty: { Widget: 1 }, stock: { Widget: 1 } })
    const summary = computePlanSummary(state)
    // fully covered by stock -> toCraft=0 -> no materials needed -> overallGainLoss should be 0
    expect(summary.itemRows[0].toCraft).toBe(0)
    expect(summary.overallGainLoss).toBe(0)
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
