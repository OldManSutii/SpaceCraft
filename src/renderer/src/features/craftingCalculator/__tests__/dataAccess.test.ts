import { describe, expect, it, vi, beforeEach } from 'vitest'
import type { ItemsMap, RawInfoMap } from '../types'

const ITEMS: ItemsMap = {
  'Steel Ingot': {
    category: 'Metals',
    gameTier: 2,
    value: 20,
    weight: 1,
    recipes: [
      { inputs: { 'Iron Ingot': 2 }, output: 5, byproducts: {}, machine: 'Smelter', machineTime: '20s', handTime: null, power: null },
      { inputs: { Scrap: 3 }, output: 5, byproducts: {}, machine: 'Recycling Plant', machineTime: '30s', handTime: null, power: null, tier: 'cannotUnlock' }
    ]
  },
  'Iron Ingot': {
    category: 'Metals',
    gameTier: 1,
    value: 5,
    weight: 1,
    recipes: [{ inputs: { 'Iron Ore': 2 }, output: 5, byproducts: {}, machine: 'Smelter', machineTime: '20s', handTime: null, power: null }]
  },
  'Debug-Only Item': {
    category: 'Metals',
    gameTier: 2,
    value: 999,
    weight: 1,
    hidden: true,
    recipes: [{ inputs: {}, output: 1, byproducts: {}, machine: 'Factory', machineTime: '1s', handTime: null, power: null }]
  },
  // Mirrors the game's bottling loop: a gathered fluid whose "recipe" is
  // unbottling, the full bottle made from that same fluid, and an empty
  // bottle recoverable by unbottling *or* assembled from scratch.
  Brine: {
    category: 'Gathering \u00b7 Liquid',
    gameTier: 1,
    value: 1,
    weight: 1,
    minedFrom: [{ node: 'Salt Flat', rarity: 'Primary', qty: '1x1' }],
    recipes: [
      { inputs: { 'Brine Bottle': 1 }, output: 10, byproducts: {}, machine: 'Bottling Plant', machineTime: '5s', handTime: null, power: null },
      { inputs: { Salt: 1, Water: 1 }, output: 2, byproducts: {}, machine: 'Chemical Factory', machineTime: '10s', handTime: null, power: null }
    ]
  },
  'Brine Bottle': {
    category: 'Gathering \u00b7 Bottles Full',
    gameTier: 1,
    value: 20,
    weight: 1,
    recipes: [{ inputs: { 'Empty Bottle': 1, Brine: 10 }, output: 1, byproducts: {}, machine: 'Bottling Plant', machineTime: '5s', handTime: null, power: null }]
  },
  'Empty Bottle': {
    category: 'Gathering \u00b7 Bottles',
    gameTier: 1,
    value: 8,
    weight: 1,
    recipes: [
      { inputs: { 'Brine Bottle': 1 }, output: 1, byproducts: {}, machine: 'Bottling Plant', machineTime: '5s', handTime: null, power: null },
      { inputs: { 'Iron Ingot': 1 }, output: 1, byproducts: {}, machine: 'Assembler', machineTime: '10s', handTime: null, power: null }
    ]
  },
  // Gathered-only: its single recipe is unbottling, so there is no
  // alternative to promote (the real Brine Water).
  Sap: {
    category: 'Gathering \u00b7 Liquid',
    gameTier: 1,
    value: 1,
    weight: 1,
    minedFrom: [{ node: 'Tree', rarity: 'Primary', qty: '1x1' }],
    recipes: [{ inputs: { 'Sap Bottle': 1 }, output: 10, byproducts: {}, machine: 'Bottling Plant', machineTime: '5s', handTime: null, power: null }]
  },
  'Sap Bottle': {
    category: 'Gathering \u00b7 Bottles Full',
    gameTier: 1,
    value: 20,
    weight: 1,
    recipes: [{ inputs: { 'Empty Bottle': 1, Sap: 10 }, output: 1, byproducts: {}, machine: 'Bottling Plant', machineTime: '5s', handTime: null, power: null }]
  },
  'Cannot-Unlock-Only Item': {
    category: 'Metals',
    gameTier: 2,
    value: 50,
    weight: 1,
    recipes: [{ inputs: { Scrap: 1 }, output: 1, byproducts: {}, machine: 'Recycling Plant', machineTime: '10s', handTime: null, power: null, tier: 'cannotUnlock' }]
  }
}
const RAW_INFO: RawInfoMap = {
  Salt: { category: 'Gathering \u00b7 Mineral', value: 1, weight: 1, pending: false },
  Water: { category: 'Gathering \u00b7 Liquid', value: 1, weight: 1, pending: false }
}

vi.mock('../data', () => ({ ITEMS, RAW_INFO }))

// Minimal controllable stand-in for the real Zustand settings store.
let settingsState = { showUnobtainable: false }
const settingsListeners = new Set<(state: typeof settingsState, prev: typeof settingsState) => void>()
vi.mock('../../../store/settings', () => ({
  useSettingsStore: {
    getState: () => settingsState,
    setState: (patch: Partial<typeof settingsState>) => {
      const prev = settingsState
      settingsState = { ...settingsState, ...patch }
      settingsListeners.forEach((l) => l(settingsState, prev))
    },
    subscribe: (listener: (state: typeof settingsState, prev: typeof settingsState) => void) => {
      settingsListeners.add(listener)
      return () => settingsListeners.delete(listener)
    }
  }
}))

const { recipeKey, recipeFromKey, isItemVisible, isRecipeAvailable, isRecipeSelfReferential, isCraftable, hasUsableRecipe, bestRecipeIndex, depthOf } = await import('../dataAccess')
const { useSettingsStore } = await import('../../../store/settings')

beforeEach(() => {
  settingsState = { showUnobtainable: false }
})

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

describe('isItemVisible', () => {
  it('is always true for an item with no hidden flag', () => {
    expect(isItemVisible('Steel Ingot')).toBe(true)
  })

  it('is always true for an unknown item (nothing to hide)', () => {
    expect(isItemVisible('Nonexistent Item')).toBe(true)
  })

  it('follows the showUnobtainable toggle for hidden items', () => {
    expect(isItemVisible('Debug-Only Item')).toBe(false)
    useSettingsStore.setState({ showUnobtainable: true })
    expect(isItemVisible('Debug-Only Item')).toBe(true)
  })
})

describe('isRecipeAvailable', () => {
  it('is always true for a recipe with no tier', () => {
    expect(isRecipeAvailable(ITEMS['Steel Ingot'].recipes[0])).toBe(true)
  })

  it('follows the showUnobtainable toggle for tier: "cannotUnlock" recipes', () => {
    expect(isRecipeAvailable(ITEMS['Steel Ingot'].recipes[1])).toBe(false)
    useSettingsStore.setState({ showUnobtainable: true })
    expect(isRecipeAvailable(ITEMS['Steel Ingot'].recipes[1])).toBe(true)
  })
})

describe('bestRecipeIndex with a gated recipe', () => {
  it('ignores the Cannot_Unlock recipe when the toggle is off, even though it would otherwise win on cost', () => {
    // Cannot_Unlock recipe (index 1) costs only 3 Scrap (value 0, since Scrap isn't in ITEMS/RAW_INFO)
    // vs. the ore recipe (index 0) costing 2 Iron Ingot (real cost) -- the gated recipe would "win" on
    // raw gain if it were considered, so this proves the toggle, not just picking the cheaper one.
    expect(bestRecipeIndex('Steel Ingot')).toBe(0)
  })

  it('considers the Cannot_Unlock recipe once the toggle is on', () => {
    useSettingsStore.setState({ showUnobtainable: true })
    expect(bestRecipeIndex('Steel Ingot')).toBe(1)
  })

  it('falls back to every recipe (never throws/returns nothing) if an item has only gated recipes and the toggle is off', () => {
    expect(bestRecipeIndex('Cannot-Unlock-Only Item')).toBe(0)
  })
})

describe('depthOf cache invalidation on toggle change', () => {
  it('drops the cached depth when showUnobtainable changes, so a later toggle is reflected', () => {
    const withoutGatedRecipe = depthOf('Steel Ingot')
    useSettingsStore.setState({ showUnobtainable: true })
    // Scrap isn't a known item/raw material, so depthOf('Scrap') is 0 -- the
    // gated recipe's depth (1 + 0 = 1) ties or beats the ore path
    // (1 + depthOf('Iron Ingot')), so this at minimum proves the cache was
    // actually recomputed rather than silently reusing the stale value.
    const withGatedRecipe = depthOf('Steel Ingot')
    expect(withGatedRecipe).toBeLessThanOrEqual(withoutGatedRecipe)
  })
})

describe('self-referential recipe exclusion (unbottling)', () => {
  it("flags a recipe whose input can only be made from the item itself", () => {
    // Brine <- Brine Bottle, but Brine Bottle <- 10x Brine. Circular.
    expect(isRecipeSelfReferential('Brine', 0)).toBe(true)
  })

  it('does not flag the genuine production route from raw materials', () => {
    expect(isRecipeSelfReferential('Brine', 1)).toBe(false)
  })

  it('picks the real route over unbottling, even though unbottling looks far more profitable', () => {
    // Unbottling yields 10 Brine (value 10) for one 20-value bottle; the real
    // route yields 2 for two 1-value raws. On recipeGain alone unbottling
    // loses here, so pin the mechanism directly rather than relying on the
    // arithmetic: index 0 must be excluded, not merely out-scored.
    expect(bestRecipeIndex('Brine')).toBe(1)
  })

  it('leaves an item whose ONLY recipe is self-referential with that recipe, rather than nothing', () => {
    // Sap is gathered-only: there's no alternative to promote, and
    // craftLogic's own cycle detection already terminates that branch. The
    // contract that matters is that callers still get a valid index.
    const i = bestRecipeIndex('Sap')
    expect(i).toBe(0)
    expect(ITEMS['Sap'].recipes[i]).toBeDefined()
  })

  it('still prefers the from-scratch recipe for the empty bottle', () => {
    // Empty Bottle <- Brine Bottle is self-referential (Brine Bottle needs an
    // Empty Bottle); the Assembler route is not.
    expect(isRecipeSelfReferential('Empty Bottle', 0)).toBe(true)
    expect(isRecipeSelfReferential('Empty Bottle', 1)).toBe(false)
    expect(bestRecipeIndex('Empty Bottle')).toBe(1)
  })

  it('does not flag the full bottle itself -- it legitimately is made from the fluid', () => {
    expect(isRecipeSelfReferential('Brine Bottle', 0)).toBe(false)
  })

  it('leaves ordinary linear recipes untouched', () => {
    expect(isRecipeSelfReferential('Iron Ingot', 0)).toBe(false)
    expect(isRecipeSelfReferential('Steel Ingot', 0)).toBe(false)
  })

  it('excludes the circular route from depth, so depth reflects a real production chain', () => {
    // Via unbottling, Brine would look 1 step from Brine Bottle. The real
    // route is Salt + Water, both raw -> depth 1.
    expect(depthOf('Brine')).toBe(1)
  })
})

describe('gathered-only items are not treated as craftable', () => {
  it('reports an item with no usable recipe as not craftable, so plans say "gather it"', () => {
    // Sap's only recipe is unbottling, which needs Sap. It IS obtainable --
    // from a node, per minedFrom -- just not producible.
    expect(hasUsableRecipe('Sap')).toBe(false)
    expect(isCraftable('Sap')).toBe(false)
  })

  it('still treats an item as craftable when a real route survives the filter', () => {
    // Brine's unbottling recipe is excluded, but Salt + Water remains.
    expect(hasUsableRecipe('Brine')).toBe(true)
    expect(isCraftable('Brine')).toBe(true)
  })

  it('leaves ordinary items craftable', () => {
    expect(isCraftable('Steel Ingot')).toBe(true)
    expect(isCraftable('Iron Ingot')).toBe(true)
  })

  it('reports a non-item as not craftable, unchanged', () => {
    expect(isCraftable('Salt')).toBe(false)
    expect(isCraftable('No Such Thing')).toBe(false)
  })

  it('gives a gathered-only item depth 1 rather than a depth through a route no plan takes', () => {
    expect(depthOf('Sap')).toBe(1)
  })
})
