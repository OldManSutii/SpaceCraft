import { describe, expect, it, vi } from 'vitest'
import type { ItemsMap, RawInfoMap } from '../types'

const ITEMS: ItemsMap = {
  'Iron Ingot': {
    category: 'Metals',
    gameTier: 1,
    value: 5,
    weight: 1,
    recipes: [
      { inputs: {}, output: 1, byproducts: {}, machine: 'Smelter', machineTime: '10s', handTime: null, power: null, unlockSource: 'blueprint' }
    ]
  },
  'Steel Ingot': {
    category: 'Metals',
    gameTier: 2,
    value: 20,
    weight: 1,
    recipes: [
      { inputs: {}, output: 1, byproducts: {}, machine: 'Smelter', machineTime: '20s', handTime: null, power: null, unlockSource: 'blueprint' },
      { inputs: {}, output: 1, byproducts: {}, machine: 'Recycling Plant', machineTime: '30s', handTime: null, power: null, unlockSource: 'blueprint' }
    ]
  },
  'Copper Ingot': {
    category: 'Metals',
    gameTier: 1,
    value: 10,
    weight: 1,
    recipes: [
      // Index 0: gain = 1 * 10 = 10. Index 1: gain = 5 * 10 = 50 -- clearly
      // the better recipe by cost alone, used to prove ownership actually
      // overrides the cost-based pick rather than just agreeing with it.
      { inputs: {}, output: 1, byproducts: {}, machine: 'Smelter', machineTime: '10s', handTime: null, power: null, unlockSource: 'blueprint' },
      { inputs: {}, output: 5, byproducts: {}, machine: 'Recycling Plant', machineTime: '10s', handTime: null, power: null, unlockSource: 'blueprint' }
    ]
  }
}
const RAW_INFO: RawInfoMap = {}

vi.mock('../data', () => ({ ITEMS, RAW_INFO }))

const { allRecipeKeys, useBlueprintOwnershipStore, bestOwnedRecipeIndex } = await import('../blueprintStore')

describe('allRecipeKeys', () => {
  it('produces one key per recipe across every item', () => {
    expect(new Set(allRecipeKeys())).toEqual(
      new Set(['Iron Ingot#0', 'Steel Ingot#0', 'Steel Ingot#1', 'Copper Ingot#0', 'Copper Ingot#1'])
    )
  })
})

describe('useBlueprintOwnershipStore', () => {
  it('defaults to every current recipe owned (no persisted file yet)', () => {
    const { ownedRecipeKeys } = useBlueprintOwnershipStore.getState()
    expect(new Set(ownedRecipeKeys)).toEqual(new Set(allRecipeKeys()))
  })

  it('isOwned reflects the owned set, including for an unknown key', () => {
    expect(useBlueprintOwnershipStore.getState().isOwned('Iron Ingot#0')).toBe(true)
    expect(useBlueprintOwnershipStore.getState().isOwned('Nonexistent#0')).toBe(false)
  })

  it('setOwned(false) removes a key and setOwned(true) re-adds it', () => {
    useBlueprintOwnershipStore.getState().setOwned('Iron Ingot#0', false)
    expect(useBlueprintOwnershipStore.getState().isOwned('Iron Ingot#0')).toBe(false)

    useBlueprintOwnershipStore.getState().setOwned('Iron Ingot#0', true)
    expect(useBlueprintOwnershipStore.getState().isOwned('Iron Ingot#0')).toBe(true)
  })

  it('toggleOwned flips the current ownership state', () => {
    const before = useBlueprintOwnershipStore.getState().isOwned('Steel Ingot#0')
    useBlueprintOwnershipStore.getState().toggleOwned('Steel Ingot#0')
    expect(useBlueprintOwnershipStore.getState().isOwned('Steel Ingot#0')).toBe(!before)
    useBlueprintOwnershipStore.getState().toggleOwned('Steel Ingot#0') // restore
  })

  it('markAllUnowned clears the set; markAllOwned restores every current recipe', () => {
    useBlueprintOwnershipStore.getState().markAllUnowned()
    expect(useBlueprintOwnershipStore.getState().ownedRecipeKeys.size).toBe(0)

    useBlueprintOwnershipStore.getState().markAllOwned()
    expect(new Set(useBlueprintOwnershipStore.getState().ownedRecipeKeys)).toEqual(new Set(allRecipeKeys()))
  })
})

describe('bestOwnedRecipeIndex', () => {
  it('picks the highest-gain recipe when both are owned, agreeing with plain cost-based selection', () => {
    useBlueprintOwnershipStore.getState().markAllOwned()
    expect(bestOwnedRecipeIndex('Copper Ingot')).toBe(1)
  })

  it('prefers an owned recipe over a higher-gain unowned one', () => {
    useBlueprintOwnershipStore.getState().setOwned('Copper Ingot#1', false)
    expect(bestOwnedRecipeIndex('Copper Ingot')).toBe(0)
    useBlueprintOwnershipStore.getState().setOwned('Copper Ingot#1', true) // restore
  })

  it('falls back to the plain cost-based pick if no recipe for the item is owned', () => {
    useBlueprintOwnershipStore.getState().setOwned('Copper Ingot#0', false)
    useBlueprintOwnershipStore.getState().setOwned('Copper Ingot#1', false)
    expect(bestOwnedRecipeIndex('Copper Ingot')).toBe(1)
    useBlueprintOwnershipStore.getState().markAllOwned() // restore
  })
})
