import { describe, expect, it, vi } from 'vitest'
import type { ItemsMap, RawInfoMap } from '../../features/craftingCalculator/types'

// Small synthetic dataset, decoupled from the real ~400-record items.json,
// so expected outputs here are hand-verifiable. Two machines (Smelter,
// Assembler), plus one item with an empty machineTime to exercise the
// divide-by-zero guard. Steel Ingot has a higher raw output value than Iron
// Ingot but a costlier input (2x Iron Ingot), so it deliberately loses on
// gain/hour despite a higher headline value — proving ranking is
// profit-based, not raw-output-based.
const ITEMS: ItemsMap = {
  'Iron Ingot': {
    category: 'Metals',
    gameTier: 1,
    value: 5,
    weight: 1,
    recipes: [
      {
        inputs: { 'Iron Ore': 2 },
        output: 10,
        byproducts: {},
        machine: 'Smelter',
        machineTime: '10s',
        handTime: null,
        power: null
      }
    ]
  },
  'Steel Ingot': {
    category: 'Metals',
    gameTier: 2,
    value: 20,
    weight: 1,
    recipes: [
      {
        inputs: { 'Iron Ingot': 2, Coal: 1 },
        output: 5,
        byproducts: {},
        machine: 'Smelter',
        machineTime: '20s',
        handTime: null,
        power: null
      }
    ]
  },
  Widget: {
    category: 'Parts',
    gameTier: 1,
    value: 3,
    weight: 1,
    recipes: [
      {
        inputs: { 'Iron Ingot': 1 },
        output: 4,
        byproducts: {},
        machine: 'Assembler',
        machineTime: '1m',
        handTime: null,
        power: null
      }
    ]
  },
  Broken: {
    category: 'Parts',
    gameTier: 1,
    value: 999,
    weight: 1,
    recipes: [
      // Deliberately bad/empty machineTime, despite a huge value — must be
      // skipped by bestOutputPerHour rather than crashing or winning by
      // default via a divide-by-zero.
      { inputs: {}, output: 1, byproducts: {}, machine: 'Smelter', machineTime: '', handTime: null, power: null }
    ]
  },
  // On a different machine than Widget (Chemical Factory, unused elsewhere in this fixture)
  // specifically so adding it doesn't perturb the existing bestOutputPerHour('Assembler')
  // test's assumption that Widget is the machine's only candidate.
  Gizmo: {
    category: 'Parts',
    gameTier: 1,
    value: 8,
    weight: 1,
    recipes: [
      { inputs: { 'Iron Ingot': 1 }, output: 2, byproducts: {}, machine: 'Chemical Factory', machineTime: '30s', handTime: null, power: '4 MA·s' }
    ]
  }
}
const RAW_INFO: RawInfoMap = {}

vi.mock('../../features/craftingCalculator/data', () => ({ ITEMS, RAW_INFO }))

const {
  recipesForMachine,
  recipeOptionsForMachine,
  outputPerHour,
  inputRatesPerHour,
  outputRateForRecipeKey,
  recipeForKey,
  smelterRecipeForMaterial,
  bestOutputPerHour,
  recipePower,
  recipePowerForKey,
  BUILDING_TO_MACHINE,
  MANUAL_OPERATION_MACHINES
} = await import('../machineRecipes')

describe('recipesForMachine', () => {
  it('collects every recipe across every item whose machine matches, ignoring others', () => {
    const smelterRecipes = recipesForMachine('Smelter')
    expect(smelterRecipes).toHaveLength(3) // Iron Ingot, Steel Ingot, Broken
    expect(
      smelterRecipes.map((r) => r.output).sort((a, b) => a - b)
    ).toEqual([1, 5, 10])
  })

  it('returns an empty array for a machine with no matching recipes', () => {
    expect(recipesForMachine('Nonexistent Machine')).toEqual([])
  })
})

describe('recipeOptionsForMachine', () => {
  it('returns one option per matching recipe, with a stable recipeKey-scheme key', () => {
    const options = recipeOptionsForMachine('Smelter')
    expect(options).toHaveLength(3)
    const ironOption = options.find((o) => o.itemName === 'Iron Ingot')
    expect(ironOption).toMatchObject({ key: 'Iron Ingot#0', itemName: 'Iron Ingot', recipeIndex: 0 })
  })

  it('returns an empty array for a machine with no matching recipes', () => {
    expect(recipeOptionsForMachine('Nonexistent Machine')).toEqual([])
  })
})

describe('outputPerHour', () => {
  it('computes raw output/hour for a specific recipe', () => {
    expect(outputPerHour(ITEMS['Iron Ingot'].recipes[0])).toBeCloseTo(3600) // 10 output / 10s
    expect(outputPerHour(ITEMS.Widget.recipes[0])).toBeCloseTo(240) // 4 output / 60s
  })

  it('returns 0 for an unparseable/empty machineTime instead of dividing by zero', () => {
    expect(outputPerHour(ITEMS.Broken.recipes[0])).toBe(0)
  })
})

describe('inputRatesPerHour', () => {
  it('computes every input item\'s consumption rate/hour for a recipe', () => {
    // 20s machineTime -> 180 cycles/hr; 2 Iron Ingot/cycle -> 360/hr, 1 Coal/cycle -> 180/hr
    expect(inputRatesPerHour(ITEMS['Steel Ingot'].recipes[0])).toEqual({ 'Iron Ingot': 360, Coal: 180 })
  })

  it('returns {} for a recipe with no inputs at all', () => {
    const noInputs = { ...ITEMS['Iron Ingot'].recipes[0], inputs: {} }
    expect(inputRatesPerHour(noInputs)).toEqual({})
  })

  it('returns {} for an unparseable/empty machineTime, even with real inputs, instead of dividing by zero', () => {
    const badTimeWithInputs = { ...ITEMS.Broken.recipes[0], inputs: { 'Iron Ore': 1 } }
    expect(inputRatesPerHour(badTimeWithInputs)).toEqual({})
  })
})

describe('recipePower', () => {
  it('parses a numeric value off the power string, ignoring the unit suffix', () => {
    expect(recipePower(ITEMS.Gizmo.recipes[0])).toBe(4)
  })

  it('is null when the recipe has no power modeled at all', () => {
    expect(recipePower(ITEMS['Iron Ingot'].recipes[0])).toBeNull()
  })
})

describe('recipePowerForKey', () => {
  it('resolves a valid recipeKey to its recipe\'s power value', () => {
    expect(recipePowerForKey('Gizmo#0')).toBe(4)
  })

  it('is null for a recipe with no power modeled, or an empty/unselected/stale key', () => {
    expect(recipePowerForKey('Iron Ingot#0')).toBeNull()
    expect(recipePowerForKey('')).toBeNull()
    expect(recipePowerForKey(undefined)).toBeNull()
    expect(recipePowerForKey('Nonexistent Item#0')).toBeNull()
  })
})

describe('outputRateForRecipeKey', () => {
  it('resolves a valid recipeKey to its item name and output/hour', () => {
    expect(outputRateForRecipeKey('Iron Ingot#0')).toEqual({ itemName: 'Iron Ingot', perHour: 3600 })
    expect(outputRateForRecipeKey('Widget#0')).toEqual({ itemName: 'Widget', perHour: 240 })
  })

  it('returns null for an empty/unselected key', () => {
    expect(outputRateForRecipeKey('')).toBeNull()
    expect(outputRateForRecipeKey(undefined)).toBeNull()
  })

  it('returns null for a stale/unknown key rather than throwing', () => {
    expect(outputRateForRecipeKey('Nonexistent Item#0')).toBeNull()
    expect(outputRateForRecipeKey('Iron Ingot#5')).toBeNull()
  })
})

describe('recipeForKey', () => {
  it('resolves a valid recipeKey to its full {itemName, recipe}', () => {
    const resolved = recipeForKey('Iron Ingot#0')
    expect(resolved?.itemName).toBe('Iron Ingot')
    expect(resolved?.recipe).toBe(ITEMS['Iron Ingot'].recipes[0])
  })

  it('returns null for an empty/unselected/stale key', () => {
    expect(recipeForKey('')).toBeNull()
    expect(recipeForKey(undefined)).toBeNull()
    expect(recipeForKey('Nonexistent Item#0')).toBeNull()
  })
})

describe('smelterRecipeForMaterial', () => {
  it('resolves a single-input recipe by its one input material name (Ore/Nuggets tier)', () => {
    const resolved = smelterRecipeForMaterial('Iron Ore')
    expect(resolved?.itemName).toBe('Iron Ingot')
  })

  it('resolves a multi-input recipe by its output item name instead (Alloys tier)', () => {
    // Steel Ingot <- Iron Ingot + Coal has no single input to key off, so the label is the
    // recipe's own output name -- exactly what buildings.json's Alloys-tier `materials` keys use.
    const resolved = smelterRecipeForMaterial('Steel Ingot')
    expect(resolved?.itemName).toBe('Steel Ingot')
  })

  it('returns null for an unmatched label, or no selection', () => {
    expect(smelterRecipeForMaterial(undefined)).toBeNull()
    expect(smelterRecipeForMaterial('Nonexistent Material')).toBeNull()
  })

  it('only matches against Smelter recipes, not other machines', () => {
    // Widget is an Assembler recipe with a single input ("Iron Ingot") that would otherwise
    // collide with a Smelter label if this weren't scoped to recipeOptionsForMachine('Smelter').
    expect(smelterRecipeForMaterial('Widget')).toBeNull()
  })
})

describe('bestOutputPerHour', () => {
  it('picks the recipe with the highest profit/hour, not raw output/hour', () => {
    // Iron Ingot: gain = 10*5 - 0 = 50; gain/hr = 50 * 360 = 18000
    // Steel Ingot: gain = 5*20 - (2*5) = 90; gain/hr = 90 * 180 = 16200
    // Iron Ingot wins despite Steel Ingot having a higher item value.
    const result = bestOutputPerHour('Smelter')
    expect(result).not.toBeNull()
    expect(result!.itemName).toBe('Iron Ingot')
    expect(result!.perHour).toBeCloseTo(3600)
  })

  it('skips a recipe with an unparseable/empty machineTime instead of crashing or winning by default', () => {
    // Broken has value 999 (the highest in the fixture) but an empty
    // machineTime, so it must never be selected.
    const result = bestOutputPerHour('Smelter')
    expect(result!.itemName).not.toBe('Broken')
  })

  it('computes perHour correctly for a single-recipe machine', () => {
    const result = bestOutputPerHour('Assembler')
    expect(result).toEqual(expect.objectContaining({ itemName: 'Widget', perHour: 240 }))
  })

  it('returns null for a machine with no recipes at all', () => {
    expect(bestOutputPerHour('Nonexistent Machine')).toBeNull()
  })
})

describe('BUILDING_TO_MACHINE', () => {
  it('maps every crafting-machine building name to its Recipe.machine string, including Xenic Farm', () => {
    expect(BUILDING_TO_MACHINE).toEqual({
      Smelter: 'Smelter',
      Assembler: 'Assembler',
      Factory: 'Factory',
      'Chemical Factory': 'Chemical Factory',
      Crystallizer: 'Crystallizer',
      'Bottling Plant': 'Bottling Plant',
      'Xenic Farm': 'Seed Extractor'
    })
  })
})

describe('MANUAL_OPERATION_MACHINES', () => {
  it('flags Seed Extractor as manual operation', () => {
    expect(MANUAL_OPERATION_MACHINES.has('Seed Extractor')).toBe(true)
  })

  it('does not flag fully-automated machines', () => {
    expect(MANUAL_OPERATION_MACHINES.has('Smelter')).toBe(false)
    expect(MANUAL_OPERATION_MACHINES.has('Assembler')).toBe(false)
  })
})
