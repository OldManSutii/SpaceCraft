import { describe, expect, it, vi } from 'vitest'
import type { ItemsMap, RawInfoMap } from '../../features/craftingCalculator/types'

// A craftable item (Iron Ingot, in ITEMS) plus two RAW_INFO-only items: a
// confirmed non-craftable one (Big Intake Vent -- real value/weight, just no
// recipe) and a pending stub (Unidentified Scrap -- name recognized but its
// value/weight aren't actually known yet). Mirrors the real gap this module
// used to have: ITEMS[name]?.value ?? 0 silently zeroed out any RAW_INFO-only
// item's real cost/weight data instead of falling back to it.
const ITEMS: ItemsMap = {
  'Iron Ingot': {
    category: 'Metals',
    gameTier: 1,
    value: 5,
    weight: 2,
    recipes: [{ inputs: {}, output: 1, byproducts: {}, machine: 'Smelter', machineTime: '10s', handTime: null, power: null }]
  }
}
const RAW_INFO: RawInfoMap = {
  'Big Intake Vent': { category: 'Ship Parts · Non-Craftable', value: 0, weight: 0, pending: false },
  'Crude Battery': { category: 'Ship Parts · Non-Craftable', value: 65, weight: 10, pending: false },
  'Unidentified Scrap': { category: 'Unknown', value: 0, weight: 0, pending: true }
}

vi.mock('../../features/craftingCalculator/data', () => ({ ITEMS, RAW_INFO }))

const { itemValue, itemCraftWeight, itemExists } = await import('../itemInfo')

describe('itemExists', () => {
  it('is true for a craftable ITEMS entry', () => {
    expect(itemExists('Iron Ingot')).toBe(true)
  })

  it('is true for a non-craftable RAW_INFO entry with real (even zero) data', () => {
    expect(itemExists('Big Intake Vent')).toBe(true)
    expect(itemExists('Crude Battery')).toBe(true)
  })

  it('is false for a pending RAW_INFO stub -- recognized name, not real data yet', () => {
    expect(itemExists('Unidentified Scrap')).toBe(false)
  })

  it('is false for a name in neither map', () => {
    expect(itemExists('Nonexistent Thing')).toBe(false)
  })
})

describe('itemValue / itemCraftWeight', () => {
  it('read straight from ITEMS for a craftable item', () => {
    expect(itemValue('Iron Ingot')).toBe(5)
    expect(itemCraftWeight('Iron Ingot')).toBe(2)
  })

  it('fall back to RAW_INFO for a non-craftable item instead of silently returning 0', () => {
    expect(itemValue('Crude Battery')).toBe(65)
    expect(itemCraftWeight('Crude Battery')).toBe(10)
  })

  it('are 0 for a name in neither map', () => {
    expect(itemValue('Nonexistent Thing')).toBe(0)
    expect(itemCraftWeight('Nonexistent Thing')).toBe(0)
  })
})
