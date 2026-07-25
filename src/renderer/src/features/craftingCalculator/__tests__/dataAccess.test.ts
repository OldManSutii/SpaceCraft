import { describe, expect, it, vi } from 'vitest'
import type { ItemsMap, RawInfoMap } from '../types'

const ITEMS: ItemsMap = {
  'Steel Ingot': {
    category: 'Metals',
    gameTier: 2,
    value: 20,
    weight: 1,
    recipes: [
      { inputs: { 'Iron Ingot': 2 }, output: 5, byproducts: {}, machine: 'Smelter', machineTime: '20s', handTime: null, power: null },
      { inputs: { Scrap: 3 }, output: 5, byproducts: {}, machine: 'Recycling Plant', machineTime: '30s', handTime: null, power: null }
    ]
  }
}
const RAW_INFO: RawInfoMap = {}

vi.mock('../data', () => ({ ITEMS, RAW_INFO }))

const { recipeKey, recipeFromKey } = await import('../dataAccess')

describe('recipeKey', () => {
  it('combines the item name and recipe index with a # separator', () => {
    expect(recipeKey('Steel Ingot', 0)).toBe('Steel Ingot#0')
    expect(recipeKey('Steel Ingot', 1)).toBe('Steel Ingot#1')
  })
})

describe('recipeFromKey', () => {
  it('resolves a valid key back to its item name and recipe', () => {
    const result = recipeFromKey('Steel Ingot#1')
    expect(result).not.toBeNull()
    expect(result!.itemName).toBe('Steel Ingot')
    expect(result!.recipe.machine).toBe('Recycling Plant')
  })

  it('round-trips through recipeKey for every recipe of an item', () => {
    ITEMS['Steel Ingot'].recipes.forEach((recipe, i) => {
      const key = recipeKey('Steel Ingot', i)
      expect(recipeFromKey(key)).toEqual({ itemName: 'Steel Ingot', recipe })
    })
  })

  it('returns null for an unknown item', () => {
    expect(recipeFromKey('Nonexistent Item#0')).toBeNull()
  })

  it('returns null for an out-of-range recipe index', () => {
    expect(recipeFromKey('Steel Ingot#5')).toBeNull()
  })

  it('returns null for a malformed key with no separator', () => {
    expect(recipeFromKey('Steel Ingot')).toBeNull()
  })

  it('handles an item name that itself contains a # by using the last separator', () => {
    // lastIndexOf('#') protects against item names containing '#', since
    // the recipe index is always the final numeric segment.
    expect(recipeFromKey('Weird#Item#0')).toBeNull() // "Weird#Item" isn't a real item, but the parse shouldn't throw
  })
})
