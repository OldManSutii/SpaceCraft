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
  }
}
const RAW_INFO: RawInfoMap = {
  Bolt: { category: 'Test · Raw', value: 1, weight: 0.1, pending: false }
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
})
