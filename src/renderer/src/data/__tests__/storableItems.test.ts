import { describe, expect, it, vi } from 'vitest'
import type { ItemsMap, RawInfoMap } from '../../features/craftingCalculator/types'

const ITEMS: ItemsMap = {
  Motor: {
    category: 'Manufactured · Complex Product',
    gameTier: 2,
    value: 40,
    weight: 2,
    recipes: [{ inputs: { 'Iron Ingot': 4 }, output: 1, byproducts: {}, machine: 'Assembler', machineTime: '30s', handTime: null, power: null }]
  },
  Water: {
    category: 'Gathering · Liquid',
    gameTier: 1,
    value: 1,
    weight: 0.1,
    recipes: []
  },
  // Deliberately hidden so isItemVisible's default-off "show unobtainable" gate has something to exclude.
  DebugWidget: {
    category: 'Manufactured · Simple Product',
    gameTier: 1,
    value: 1,
    weight: 1,
    recipes: [],
    hidden: true
  }
}
const RAW_INFO: RawInfoMap = {
  'Iron Ore': { category: 'Gathering · Ore', value: 1, weight: 0.5, pending: false },
  'Polluted Water': { category: 'Gathering · Liquid', value: 1, weight: 0.1, pending: false }
}

vi.mock('../../features/craftingCalculator/data', () => ({ ITEMS, RAW_INFO }))

const { isLiquidItem, storableItemNames } = await import('../storableItems')

describe('isLiquidItem', () => {
  it('is true for an ITEMS entry categorized as Gathering · Liquid', () => {
    expect(isLiquidItem('Water')).toBe(true)
  })
  it('is true for a RAW_INFO entry categorized as Gathering · Liquid', () => {
    expect(isLiquidItem('Polluted Water')).toBe(true)
  })
  it('is false for a non-liquid item', () => {
    expect(isLiquidItem('Motor')).toBe(false)
    expect(isLiquidItem('Iron Ore')).toBe(false)
  })
})

describe('storableItemNames', () => {
  it('excludeLiquids lists every non-liquid, visible item/material', () => {
    expect(storableItemNames('excludeLiquids')).toEqual(['Iron Ore', 'Motor'])
  })
  it('liquidOnly lists only liquids, from both ITEMS and RAW_INFO', () => {
    expect(storableItemNames('liquidOnly')).toEqual(['Polluted Water', 'Water'])
  })
  it('excludes a hidden ITEMS entry from the non-liquid list', () => {
    expect(storableItemNames('excludeLiquids')).not.toContain('DebugWidget')
  })
  it('sorts case-insensitively', () => {
    expect(storableItemNames('excludeLiquids')).toEqual([...storableItemNames('excludeLiquids')].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' })))
  })
})
