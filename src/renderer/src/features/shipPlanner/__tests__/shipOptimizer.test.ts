import { describe, expect, it, vi } from 'vitest'
import type { HullFrameDef, PatchDef, ShipPartDef } from '../types'
import type { ItemsMap, RawInfoMap } from '../../craftingCalculator/types'

// Small synthetic catalog, same decoupled-from-real-data convention as
// shipLogic.test.ts, sized just enough to exercise every move type the
// search makes: a singleton Cockpit slot (two options, different weight),
// the three real hard-validity requirements (Cockpit, Power Production,
// Power Storage), and an Engine category to optimize Top Speed against.
const HULL_FRAMES: HullFrameDef[] = [
  {
    key: 'hull-a',
    itemName: 'Hull A',
    material: 'Steel',
    variant: 'A',
    stats: { sp: 1000, frame: 100, weight: 50, hull: 50, steering: null, heatCap: 10, partsHeatInterface: 5, heatCond: 10, deco: 0 }
  }
]
const HULL_FRAMES_BY_KEY = Object.fromEntries(HULL_FRAMES.map((f) => [f.key, f]))

const SHIP_PARTS: ShipPartDef[] = [
  {
    key: 'cockpit__small',
    itemName: 'Small Cockpit',
    category: 'Cockpit',
    stats: { systemRequirements: { value: 50, unit: 'SP' }, weight: { value: 5, unit: 't' } }
  },
  {
    key: 'cockpit__big',
    itemName: 'Big Cockpit',
    category: 'Cockpit',
    stats: { systemRequirements: { value: 100, unit: 'SP' }, weight: { value: 20, unit: 't' } }
  },
  {
    key: 'generator__basic',
    itemName: 'Basic Generator',
    category: 'Power Generator',
    stats: { powerGeneration: { value: 10, unit: 'MA' }, systemRequirements: { value: 20, unit: 'SP' } }
  },
  {
    key: 'battery__basic',
    itemName: 'Basic Battery',
    category: 'Battery',
    stats: { powerStorage: { value: 50, unit: 'MA' }, systemRequirements: { value: 10, unit: 'SP' } }
  },
  {
    key: 'engine__weak',
    itemName: 'Weak Engine',
    category: 'Engine',
    stats: { force: { value: 50, unit: 't' }, thrust: { value: 10, unit: 'np/s' }, systemRequirements: { value: 30, unit: 'SP' } }
  },
  {
    key: 'engine__strong',
    itemName: 'Strong Engine',
    category: 'Engine',
    stats: { force: { value: 100, unit: 't' }, thrust: { value: 30, unit: 'np/s' }, systemRequirements: { value: 60, unit: 'SP' } }
  }
]
const SHIP_PARTS_BY_KEY = Object.fromEntries(SHIP_PARTS.map((p) => [p.key, p]))

const PATCHES: PatchDef[] = []
const PATCHES_BY_KEY = {}

const ITEMS: ItemsMap = Object.fromEntries(
  [...HULL_FRAMES, ...SHIP_PARTS].map((p) => [
    p.itemName,
    { category: 'Ship Parts', gameTier: null, value: 100, weight: 10, recipes: [{ inputs: {}, output: 1, byproducts: {}, machine: 'Assembler', machineTime: '1m', handTime: null, power: null }] }
  ])
)
const RAW_INFO: RawInfoMap = {}

vi.mock('../data', () => ({ HULL_FRAMES, HULL_FRAMES_BY_KEY, SHIP_PARTS, SHIP_PARTS_BY_KEY, PATCHES, PATCHES_BY_KEY }))
vi.mock('../../craftingCalculator/data', () => ({ ITEMS, RAW_INFO }))

const { runAutoFill } = await import('../shipOptimizer')

describe('runAutoFill', () => {
  it('builds up a minimal valid ship from a completely empty build', () => {
    const result = runAutoFill({ parts: {} }, {}, { objectiveKey: 'totalPieceCount', direction: 'minimize', constraints: [] })
    expect(result.satisfied).toBe(true)
    expect(result.totals.validityIssues).toEqual([])
    const cockpitQty = (result.parts['cockpit__small'] ?? 0) + (result.parts['cockpit__big'] ?? 0)
    expect(cockpitQty).toBe(1)
    expect(result.totals.powerGenerationSolar + result.totals.powerGenerationGenerators).toBeGreaterThan(0)
    expect(result.totals.powerStorage).toBeGreaterThan(0)
  })

  it('never touches a locked part, even one that blocks the rest of its own slot', () => {
    const build = { parts: { 'cockpit__small': 1 } }
    const result = runAutoFill(build, { 'cockpit__small': true }, { objectiveKey: 'totalPieceCount', direction: 'minimize', constraints: [] })
    expect(result.parts['cockpit__small']).toBe(1)
    expect(result.parts['cockpit__big'] ?? 0).toBe(0)
  })

  it('swaps an unlocked singleton part for a better one under the objective', () => {
    const build = {
      parts: { 'hull-a': 1, 'cockpit__small': 1, 'generator__basic': 1, 'battery__basic': 1 }
    }
    const locked = { 'hull-a': true, 'generator__basic': true, 'battery__basic': true }
    const result = runAutoFill(build, locked, { objectiveKey: 'raw.weight', direction: 'maximize', constraints: [] })
    expect(result.satisfied).toBe(true)
    // Big Cockpit (weight 20) beats Small Cockpit (weight 5) for maximizing weight,
    // and nothing else in this fixture contributes weight -- Engine has none.
    expect(result.parts['cockpit__big']).toBe(1)
    expect(result.parts['cockpit__small'] ?? 0).toBe(0)
    expect(result.parts['hull-a']).toBe(1)
    expect(result.parts['generator__basic']).toBe(1)
    expect(result.parts['battery__basic']).toBe(1)
  })

  it('adds engines to improve Top Speed while respecting a System Efficiency constraint, without touching locked parts', () => {
    const build = {
      parts: { 'hull-a': 1, 'cockpit__small': 1, 'generator__basic': 1, 'battery__basic': 1 }
    }
    const locked = { 'hull-a': true, 'cockpit__small': true, 'generator__basic': true, 'battery__basic': true }
    const baseline = runAutoFill(build, locked, { objectiveKey: 'maxSpeed', direction: 'maximize', constraints: [] }, 0).totals.maxSpeed
    const result = runAutoFill(build, locked, { objectiveKey: 'maxSpeed', direction: 'maximize', constraints: [{ statKey: 'systemEfficiency', op: '>=', value: 100 }] })
    expect(result.satisfied).toBe(true)
    expect(result.totals.systemRequirements).toBeLessThanOrEqual(result.totals.systemSupport)
    expect(result.totals.maxSpeed).toBeGreaterThan(baseline)
    expect(result.parts['hull-a']).toBe(1)
    expect(result.parts['cockpit__small']).toBe(1)
    expect(result.parts['generator__basic']).toBe(1)
    expect(result.parts['battery__basic']).toBe(1)
  })

  it('reports hitting the iteration limit without satisfying an out-of-reach constraint', () => {
    const build = {
      parts: { 'hull-a': 1, 'cockpit__small': 1, 'generator__basic': 1, 'battery__basic': 1 }
    }
    const result = runAutoFill(
      build,
      {},
      { objectiveKey: 'totalPieceCount', direction: 'minimize', constraints: [{ statKey: 'raw.weight', op: '>=', value: 999999 }] },
      5
    )
    expect(result.hitIterationLimit).toBe(true)
    expect(result.satisfied).toBe(false)
  })
})
