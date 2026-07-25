import { describe, expect, it, vi } from 'vitest'
import type { HullFrameDef } from '../types'
import type { ItemsMap, RawInfoMap } from '../../craftingCalculator/types'

// Small synthetic hull catalog + item DB, decoupled from the real 48-item
// catalog, so expected outputs here are hand-verifiable.
const HULL_FRAMES: HullFrameDef[] = [
  {
    key: 'steel-4x3x1',
    itemName: 'Steel 4x3x1',
    material: 'Steel',
    variant: '4x3x1',
    stats: { sp: 96, frame: 40, weight: 20, hull: 10, steering: null, heatCap: 20, heatCond: 60, deco: 4 }
  },
  {
    key: 'titanium-4x3x1',
    itemName: 'Titanium 4x3x1',
    material: 'Titanium',
    variant: '4x3x1',
    stats: { sp: 96, frame: 40, weight: 16, hull: 10, steering: null, heatCap: 22, heatCond: 60, deco: 4 }
  },
  {
    key: 'alloy-x-4x3x1',
    itemName: 'Alloy X 4x3x1',
    material: 'Alloy X',
    variant: '4x3x1',
    stats: null
  }
]
const HULL_FRAMES_BY_KEY = Object.fromEntries(HULL_FRAMES.map((f) => [f.key, f]))

const ITEMS: ItemsMap = {
  'Steel 4x3x1': {
    category: 'Ship Parts · Hull_Steel',
    gameTier: null,
    value: 800,
    weight: 20,
    recipes: [{ inputs: { 'Steel Ingot': 10 }, output: 1, byproducts: {}, machine: 'Assembler', machineTime: '1m', handTime: null, power: null }]
  },
  'Titanium 4x3x1': {
    category: 'Ship Parts · Hull_Titanium',
    gameTier: null,
    value: 1810,
    weight: 20,
    recipes: [{ inputs: { 'Titanium Ingot': 10 }, output: 1, byproducts: {}, machine: 'Assembler', machineTime: '1m', handTime: null, power: null }]
  },
  'Alloy X 4x3x1': {
    category: 'Ship Parts · Hull_Alloy X',
    gameTier: null,
    value: 2000,
    weight: 20,
    recipes: [{ inputs: { 'Alloy X Ingot': 10 }, output: 1, byproducts: {}, machine: 'Assembler', machineTime: '1m', handTime: null, power: null }]
  }
}
const RAW_INFO: RawInfoMap = {}

vi.mock('../data', () => ({ HULL_FRAMES, HULL_FRAMES_BY_KEY }))
vi.mock('../../craftingCalculator/data', () => ({ ITEMS, RAW_INFO }))

const { computeHullTotals } = await import('../shipLogic')

describe('computeHullTotals', () => {
  it('sums stats across placed pieces, scaled by quantity', () => {
    const totals = computeHullTotals({ 'steel-4x3x1': 2, 'titanium-4x3x1': 1 })
    expect(totals.sp).toBe(96 * 2 + 96 * 1)
    expect(totals.frame).toBe(40 * 2 + 40 * 1)
    expect(totals.weight).toBe(20 * 2 + 16 * 1)
    expect(totals.hull).toBe(10 * 2 + 10 * 1)
    expect(totals.heatCap).toBe(20 * 2 + 22 * 1)
    expect(totals.heatCond).toBe(60 * 2 + 60 * 1)
    expect(totals.deco).toBe(4 * 2 + 4 * 1)
    expect(totals.totalPieceCount).toBe(3)
  })

  it('treats null steering as zero contribution', () => {
    const totals = computeHullTotals({ 'steel-4x3x1': 1 })
    expect(totals.steering).toBe(0)
  })

  it('excludes stats-pending pieces from the numeric totals but counts them separately', () => {
    const totals = computeHullTotals({ 'alloy-x-4x3x1': 5 })
    expect(totals.sp).toBe(0)
    expect(totals.frame).toBe(0)
    expect(totals.statsPendingPieceCount).toBe(5)
    expect(totals.totalPieceCount).toBe(5)
    // Cost/value still counts for stats-pending pieces -- they're real craftable items.
    expect(totals.totalCraftValue).toBe(2000 * 5)
  })

  it('aggregates crafting value/weight and materials needed across all pieces regardless of stats coverage', () => {
    const totals = computeHullTotals({ 'steel-4x3x1': 2, 'alloy-x-4x3x1': 1 })
    expect(totals.totalCraftValue).toBe(800 * 2 + 2000 * 1)
    expect(totals.totalCraftWeight).toBe(20 * 2 + 20 * 1)
    expect(totals.materialsNeeded).toEqual({ 'Steel Ingot': 20, 'Alloy X Ingot': 10 })
  })

  it('ignores zero/negative quantities and stale keys not present in the catalog', () => {
    const totals = computeHullTotals({ 'steel-4x3x1': 0, 'nonexistent-key': 3, 'titanium-4x3x1': -1 })
    expect(totals.totalPieceCount).toBe(0)
    expect(totals.sp).toBe(0)
  })

  it('returns all-zero totals for an empty build', () => {
    const totals = computeHullTotals({})
    expect(totals.totalPieceCount).toBe(0)
    expect(totals.statsPendingPieceCount).toBe(0)
    expect(totals.materialsNeeded).toEqual({})
  })
})
