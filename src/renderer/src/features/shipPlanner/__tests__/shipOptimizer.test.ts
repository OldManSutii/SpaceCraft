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
    patchFamilies: ['Generator'],
    stats: { powerGeneration: { value: 10, unit: 'MA' }, systemRequirements: { value: 20, unit: 'SP' }, patchSlots: { value: 1, unit: '' } }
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
    stats: {
      // Force is what a single engine can lift. Sized so one engine carries
      // ~10 Hull A (weight 50 each), matching the real catalog's proportions
      // -- at the original 50 an engine lifted exactly one hull piece, which
      // made every build unliftable once Engine Force became a hard rule.
      force: { value: 500, unit: 't' },
      thrust: { value: 10, unit: 'np/s' },
      systemRequirements: { value: 30, unit: 'SP' },
      powerConsumption: { value: 5, unit: 'MA' }
    }
  },
  {
    key: 'engine__strong',
    itemName: 'Strong Engine',
    category: 'Engine',
    stats: {
      force: { value: 1000, unit: 't' },
      thrust: { value: 30, unit: 'np/s' },
      systemRequirements: { value: 60, unit: 'SP' },
      powerConsumption: { value: 15, unit: 'MA' }
    }
  },
  {
    key: 'heat-module__heater',
    itemName: 'Heater Module',
    // 'Heat Tools' (external) rather than 'Heat Module' (internal) on
    // purpose: real Radiators are external and consume no module slot, so
    // the heat tests can place a hundred of them without the slot rule
    // becoming the thing under test. Category only affects power splitting
    // (see accumulateStatsGroup), so no heat behaviour changes.
    //
    // activeHeatGeneration, not heatGeneration: these tests need a heat
    // source that unconditionally warms the ship (a running tool, like a
    // mining laser). The heatGeneration attribute is the auto-heater stat,
    // which per the game's own bytecode only fires when the ship is already
    // cold and can never drive overheating -- see shipFormulas.ts's
    // ShipHeatParams.
    category: 'Heat Tools',
    patchFamilies: ['HeatAbsorberTest'],
    stats: { activeHeatGeneration: { value: 20, unit: 'MW' }, systemRequirements: { value: 5, unit: 'SP' }, patchSlots: { value: 1, unit: '' } }
  },
  {
    key: 'heat-module__cooler',
    itemName: 'Cooler Module',
    category: 'Heat Tools',
    stats: { heatDissipation: { value: 10, unit: 'MW' }, systemRequirements: { value: 5, unit: 'SP' } }
  },
  {
    key: 'module__ballast',
    itemName: 'Ballast Module',
    category: 'Module',
    stats: { systemRequirements: { value: 5000, unit: 'SP' } }
  },
  {
    key: 'generator__backup',
    itemName: 'Backup Generator',
    category: 'Power Generator',
    stats: { powerGeneration: { value: 5, unit: 'MA' }, systemRequirements: { value: 15, unit: 'SP' } }
  },
  // FTL Engines for the "Optimal FTL Engine" option: two publishing an
  // `optimalUpTo` weight and one deliberately without, mirroring the real
  // game data where only 3 of 6 engines carry the stat at all.
  // A zero-cost "free-rider": no systemRequirements, no weight, and its only
  // stat sits outside every constraint -- mirroring the 21 real parts shaped
  // this way (all 3 Lights, all 8 Ammunition, Power Projector, ...).
  {
    key: 'light__headlight',
    itemName: 'Headlight',
    category: 'Light',
    stats: { powerUsage: { value: 0.08, unit: 'MA' } }
  },
  {
    key: 'ftl__small',
    itemName: 'Small FTL Engine',
    category: 'FTL Module',
    installOnceTag: 'FTL Engine',
    stats: { systemRequirements: { value: 10, unit: 'SP' }, optimalUpTo: { value: 100, unit: 't' } }
  },
  {
    key: 'ftl__large',
    itemName: 'Large FTL Engine',
    category: 'FTL Module',
    installOnceTag: 'FTL Engine',
    stats: { systemRequirements: { value: 20, unit: 'SP' }, optimalUpTo: { value: 400, unit: 't' } }
  },
  {
    key: 'ftl__uncapped',
    itemName: 'Uncapped FTL Engine',
    category: 'FTL Module',
    installOnceTag: 'FTL Engine',
    stats: { systemRequirements: { value: 15, unit: 'SP' } }
  }
]
const SHIP_PARTS_BY_KEY = Object.fromEntries(SHIP_PARTS.map((p) => [p.key, p]))

/**
 * Iteration cap for tests that assert search *mechanics* -- does the combo
 * move fire, does repair avoid backtracking, are restarts counted correctly
 * -- rather than result quality. Pinned rather than inherited from
 * DEFAULT_MAX_ITERATIONS deliberately: these fixtures maximize `raw.thrust`
 * with weightless, free Engines, so the objective is genuinely unbounded and
 * every descent runs to whatever the cap happens to be. Inheriting the
 * default coupled test *runtime* to a production tuning value -- when that
 * default went 150 -> 2000, these tests jumped to ~11s per descent and timed
 * out, while still only asserting behaviour that happens in the first
 * handful of iterations. Tests that are genuinely about depth or result
 * quality pass their own budget instead.
 */
const TEST_MAX_ITERATIONS = 150

// One patch, enough to exercise "use my preferred patches": it doubles a
// Basic Generator's output, so a search that sees it needs half as many.
const GENERATOR_PATCH: PatchDef = {
  key: 'generator__output-ii',
  itemName: 'Generator Patch: Output II',
  family: 'Generator',
  group: 'Patch_PowerProduction',
  tier: 2,
  effects: [{ statKey: 'powerGeneration', value: 100, percent: true, unit: '%' }]
}
// Mirrors the real Heat Absorber patch: a percent effect on activeHeatGeneration,
// the same mechanism mining lasers and (as of the real catalog's own fix) fuel
// generators use -- confirms the optimizer's usePreferredPatches path exercises
// this stat, not just flat/power ones (see the "sizes the build against patched
// stats" test above for the generator__basic/GENERATOR_PATCH equivalent).
const HEAT_ABSORBER_PATCH: PatchDef = {
  key: 'heatabsorbertest__reduction',
  itemName: 'Heat Absorber Test Patch',
  family: 'HeatAbsorberTest',
  group: 'Patch_HeatAbsorberTest',
  tier: 1,
  effects: [{ statKey: 'activeHeatGeneration', value: -50, percent: true, unit: '%' }]
}
const PATCHES: PatchDef[] = [GENERATOR_PATCH, HEAT_ABSORBER_PATCH]
const PATCHES_BY_KEY = { [GENERATOR_PATCH.key]: GENERATOR_PATCH, [HEAT_ABSORBER_PATCH.key]: HEAT_ABSORBER_PATCH }

const ITEMS: ItemsMap = Object.fromEntries(
  [...HULL_FRAMES, ...SHIP_PARTS, GENERATOR_PATCH, HEAT_ABSORBER_PATCH].map((p) => [
    p.itemName,
    { category: 'Ship Parts', gameTier: null, value: 100, weight: 10, recipes: [{ inputs: {}, output: 1, byproducts: {}, machine: 'Assembler', machineTime: '1m', handTime: null, power: null, unlockSource: 'blueprint' }] }
  ])
)
const RAW_INFO: RawInfoMap = {}

vi.mock('../data', () => ({ HULL_FRAMES, HULL_FRAMES_BY_KEY, SHIP_PARTS, SHIP_PARTS_BY_KEY, PATCHES, PATCHES_BY_KEY }))
vi.mock('../../craftingCalculator/data', () => ({ ITEMS, RAW_INFO }))

const { runAutoFill, runAutoFillSearch, runAutoFillSearchSteps } = await import('../shipOptimizer')
const { computeShipTotals } = await import('../shipLogic')
const { useBlueprintOwnershipStore } = await import('../../craftingCalculator/blueprintStore')
const { recipeKey } = await import('../../craftingCalculator/dataAccess')
const { usePatchLoadoutStore } = await import('../patchLoadoutStore')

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
      parts: { 'hull-a': 2, 'cockpit__small': 1, 'generator__basic': 1, 'battery__basic': 1 }
    }
    const locked = { 'hull-a': true, 'generator__basic': true, 'battery__basic': true }
    const result = runAutoFill(build, locked, { objectiveKey: 'raw.weight', direction: 'maximize', constraints: [] })
    expect(result.satisfied).toBe(true)
    // Big Cockpit (weight 20) beats Small Cockpit (weight 5) for maximizing weight,
    // and nothing else in this fixture contributes weight -- Engine has none.
    expect(result.parts['cockpit__big']).toBe(1)
    expect(result.parts['cockpit__small'] ?? 0).toBe(0)
    expect(result.parts['hull-a']).toBe(2)
    expect(result.parts['generator__basic']).toBe(1)
    expect(result.parts['battery__basic']).toBe(1)
  })

  it('adds engines to improve Top Speed while respecting a System Efficiency constraint, without touching locked parts', () => {
    const build = {
      parts: { 'hull-a': 2, 'cockpit__small': 1, 'generator__basic': 1, 'battery__basic': 1 }
    }
    const locked = { 'hull-a': true, 'cockpit__small': true, 'generator__basic': true, 'battery__basic': true }
    const baseline = runAutoFill(build, locked, { objectiveKey: 'maxSpeed', direction: 'maximize', constraints: [] }, 0).totals.maxSpeed
    const result = runAutoFill(build, locked, { objectiveKey: 'maxSpeed', direction: 'maximize', constraints: [{ statKey: 'systemEfficiency', op: '>=', value: 100 }] })
    expect(result.satisfied).toBe(true)
    expect(result.totals.systemRequirements).toBeLessThanOrEqual(result.totals.systemSupport)
    expect(result.totals.maxSpeed).toBeGreaterThan(baseline)
    expect(result.parts['hull-a']).toBe(2)
    expect(result.parts['cockpit__small']).toBe(1)
    expect(result.parts['generator__basic']).toBe(1)
    expect(result.parts['battery__basic']).toBe(1)
  })

  it('escapes System Efficiency\'s clamped floor by adding hull across several steps, not just one', () => {
    // Requirement (5080) starts so far above Support (0, no hull yet) that
    // System Efficiency is clamped to its 1% floor -- and stays exactly
    // there for the first two hull additions too (support 1000 and 2000
    // both still read as the identical clamped 1%). A search that only
    // ever looks at the *displayed* (clamped) value sees zero improvement
    // for any of those steps and gives up immediately, never reaching the
    // 3rd/4th addition where the real, unclamped ratio finally crosses back
    // above the floor and becomes visible again.
    const build = {
      parts: { 'module__ballast': 1, 'cockpit__small': 1, 'generator__basic': 1, 'battery__basic': 1 }
    }
    const locked = { 'module__ballast': true, 'cockpit__small': true, 'generator__basic': true, 'battery__basic': true }
    const result = runAutoFill(build, locked, {
      objectiveKey: 'totalPieceCount',
      direction: 'minimize',
      constraints: [{ statKey: 'systemEfficiency', op: '>=', value: 50 }]
    })
    expect(result.satisfied).toBe(true)
    expect(result.totals.systemEfficiency * 100).toBeGreaterThanOrEqual(50)
    expect(result.parts['hull-a']).toBeGreaterThan(0)
  })

  it('trades a constraint dip for an objective gain by pairing an engine addition with a compensating hull addition', () => {
    // hull-a's own Support (1000) covers the fixed baseline (80) with huge
    // room to spare, so a "safe-moves-only" sweep can add engines freely
    // for a while -- but eventually pushing Requirement past 1000 would
    // violate System Efficiency >= 100%, and neither "add one more engine"
    // nor "add one more hull piece" alone is worth taking at that exact
    // point (the engine alone breaks the constraint; the hull alone doesn't
    // improve Thrust). Only the *paired* move -- add an engine AND a hull
    // piece in the same step -- is both feasible and an improvement.
    // The battery is deliberately *not* locked here, unlike the other fixtures:
    // every engine added draws power, and Power Storage must cover total draw
    // (shipValidity.checkPowerStorageCoversUsage), so pinning it at one 50-unit
    // battery would cap the build at ~10 engines and the paired move under test
    // would never get far enough to be exercised.
    const build = { parts: { 'hull-a': 2, 'cockpit__small': 1, 'generator__basic': 1, 'battery__basic': 1 } }
    const locked = { 'cockpit__small': true, 'generator__basic': true }
    const result = runAutoFill(build, locked, {
      objectiveKey: 'raw.thrust',
      direction: 'maximize',
      constraints: [{ statKey: 'systemEfficiency', op: '>=', value: 100 }]
    }, TEST_MAX_ITERATIONS)
    expect(result.satisfied).toBe(true)
    expect(result.totals.systemRequirements).toBeLessThanOrEqual(result.totals.systemSupport)
    // Couldn't have pushed Requirement past the original 1000 Support budget
    // without also growing hull past its starting 1 unit -- proof the combo
    // move actually fired, not just the plain safe-moves-only sweep.
    expect(result.totals.systemRequirements).toBeGreaterThan(1000)
    expect(result.parts['hull-a']).toBeGreaterThan(1)
  })

  it('keeps an FTL Engine when requireFtlEngine is set, and lets the search drop it when it is not', () => {
    // The game permits a driveless ship, so nothing in shipValidity.ts stops
    // the search stripping an FTL Engine it sees no objective value in --
    // which is what a player hit. Minimizing piece count is the sharpest
    // version of that pressure: the engine is pure cost.
    const build = { parts: { 'hull-a': 1, 'cockpit__small': 1, 'generator__basic': 1, 'battery__basic': 1, 'ftl__small': 1 } }
    const goal = { objectiveKey: 'totalPieceCount', direction: 'minimize' as const, constraints: [] }
    // Counted across the whole slot: the search is free to swap which engine
    // it fits, so pinning one key would test the wrong thing.
    const ftlCount = (parts: Record<string, number>): number =>
      (parts['ftl__small'] ?? 0) + (parts['ftl__large'] ?? 0) + (parts['ftl__uncapped'] ?? 0)

    const dropped = runAutoFill(build, {}, goal, TEST_MAX_ITERATIONS)
    expect(ftlCount(dropped.parts)).toBe(0)

    const kept = runAutoFill(build, {}, goal, TEST_MAX_ITERATIONS, false, false, undefined, undefined, true)
    expect(kept.satisfied).toBe(true)
    expect(ftlCount(kept.parts)).toBe(1)
  })

  it('fits an FTL Engine that was never placed at all when requireFtlEngine is set', () => {
    const build = { parts: { 'hull-a': 1, 'cockpit__small': 1, 'generator__basic': 1, 'battery__basic': 1 } }
    const goal = { objectiveKey: 'totalPieceCount', direction: 'minimize' as const, constraints: [] }
    const result = runAutoFill(build, {}, goal, TEST_MAX_ITERATIONS, false, false, undefined, undefined, true)
    expect(result.satisfied).toBe(true)
    expect((result.parts['ftl__small'] ?? 0) + (result.parts['ftl__large'] ?? 0) + (result.parts['ftl__uncapped'] ?? 0)).toBe(1)
  })

  it('crosses a module-slot valley to satisfy a constraint, adding hull to make room', () => {
    // Repair is otherwise strictly monotonic, so it stalls here: a Power
    // Production floor of 40 needs 4 Generators, but hull-a: 2 gives only 2
    // module slots and the battery holds one. Adding a Generator closes gap
    // worth ~0.25 while opening a 500-point slot shortfall, and adding hull
    // first helps nothing yet. Before the repair lookahead this returned 1
    // Generator, unsatisfied.
    const build = { parts: { 'hull-a': 2, 'cockpit__small': 1, 'battery__basic': 1, 'engine__weak': 1 } }
    const result = runAutoFill(build, {}, {
      objectiveKey: 'totalPieceCount',
      direction: 'minimize',
      constraints: [{ statKey: 'powerGenerationGenerators', op: '>=', value: 40 }]
    }, TEST_MAX_ITERATIONS)

    expect(result.satisfied).toBe(true)
    expect(result.totals.validityIssues).toEqual([])
    expect(result.totals.powerGenerationGenerators).toBeGreaterThanOrEqual(40)
    // It had to buy the slots: 4 Generators plus the battery need 5, so hull
    // must have grown past its starting 2.
    expect(result.parts['generator__basic']).toBe(4)
    expect(result.parts['hull-a']).toBeGreaterThan(2)
    expect(result.totals.moduleSlotsUsed).toBeLessThanOrEqual(result.totals.moduleSlotCapacity)
  })

  it('sizes the build against patched stats when usePreferredPatches is on', () => {
    // The whole point of the option: a patched Basic Generator makes 20 MA,
    // not 10, so a Power Production floor of 40 needs 2 generators instead
    // of 4. Without it the search sizes on unpatched numbers and the patches
    // are only bolted on afterwards.
    usePatchLoadoutStore.setState({ loadout: { 'generator__basic': ['generator__output-ii'] } })
    // Ample hull up front: module slots are not what this test is about, and
    // a slot shortfall costs 500 against a constraint gap worth ~1, so a
    // slot-starved build stalls before the patch difference can show.
    const build = { parts: { 'hull-a': 8, 'cockpit__small': 1, 'battery__basic': 1, 'engine__weak': 1 } }
    const goal = {
      objectiveKey: 'totalPieceCount',
      direction: 'minimize' as const,
      constraints: [{ statKey: 'powerGenerationGenerators', op: '>=' as const, value: 40 }]
    }

    const unpatched = runAutoFill(build, {}, goal, TEST_MAX_ITERATIONS)
    const patched = runAutoFill(build, {}, goal, TEST_MAX_ITERATIONS, false, false, undefined, undefined, false, true)

    expect(unpatched.satisfied).toBe(true)
    expect(patched.satisfied).toBe(true)
    expect(unpatched.parts['generator__basic']).toBe(4)
    expect(patched.parts['generator__basic']).toBe(2)
    // Both really clear the floor -- the patched one just does it with fewer.
    expect(patched.totals.powerGenerationGenerators).toBeGreaterThanOrEqual(40)
    usePatchLoadoutStore.setState({ loadout: {} })
  })

  it('applies the preferred loadout to a heat-generating part\'s activeHeatGeneration, sizing the build around the patched value', () => {
    // Mirrors the real Heat Absorber gap: the fix (see docs/V2-ROADMAP.md
    // refinements #72) was that Heat Absorber's own effect never reached
    // activeHeatGeneration at all, so this checks the exact stat the bug was
    // in, not a stand-in. A minimum-heat floor is the inverse of the
    // "sizes the build against patched stats" test above (there a patched
    // Generator needs *fewer* placed to hit a floor; here a patched Heater
    // makes *less* heat each, so it takes *more* of them to hit the same
    // floor) -- same evaluate() path Auto-Fill uses for every real candidate,
    // proven from the other direction. Locking the part isn't an option here:
    // preferredPatches() deliberately skips locked parts (a lock means "the
    // player already decided this, patches included"), so the quantity has to
    // be left for the search to size, same as the generator test does.
    usePatchLoadoutStore.setState({ loadout: { 'heat-module__heater': [HEAT_ABSORBER_PATCH.key] } })
    const build = { parts: { 'hull-a': 8, 'cockpit__small': 1, 'generator__basic': 1, 'battery__basic': 1, 'engine__weak': 1 } }
    const goal = {
      objectiveKey: 'totalPieceCount',
      direction: 'minimize' as const,
      constraints: [{ statKey: 'raw.activeHeatGeneration', op: '>=' as const, value: 80 }]
    }

    const unpatched = runAutoFill(build, {}, goal, TEST_MAX_ITERATIONS)
    const patched = runAutoFill(build, {}, goal, TEST_MAX_ITERATIONS, false, false, undefined, undefined, false, true)

    expect(unpatched.satisfied).toBe(true)
    expect(patched.satisfied).toBe(true)
    expect(unpatched.parts['heat-module__heater']).toBe(4) // 4 * 20 = 80
    expect(patched.parts['heat-module__heater']).toBe(8) // patched to half output: 8 * 20 * 0.5 = 80
    expect(patched.totals.raw.activeHeatGeneration).toBeGreaterThanOrEqual(80)
    usePatchLoadoutStore.setState({ loadout: {} })
  })

  it('leaves a hand-patched part alone even with usePreferredPatches on', () => {
    // A build that already has allocations for a part expresses a decision,
    // so the preferred loadout must not overwrite it -- same rule the manual
    // placement path follows.
    usePatchLoadoutStore.setState({ loadout: { 'generator__basic': ['generator__output-ii'] } })
    const build = {
      parts: { 'hull-a': 8, 'cockpit__small': 1, 'battery__basic': 1, 'engine__weak': 1, 'generator__basic': 4 },
      patches: { 'generator__basic': [{ qty: 4, patchKeys: [] }] }
    }
    const goal = {
      objectiveKey: 'totalPieceCount',
      direction: 'minimize' as const,
      constraints: [{ statKey: 'powerGenerationGenerators', op: '>=' as const, value: 40 }]
    }
    const result = runAutoFill(build, {}, goal, TEST_MAX_ITERATIONS, false, false, undefined, undefined, false, true)
    // Deliberately unpatched, so it still takes 4 generators to reach 40.
    expect(result.parts['generator__basic']).toBe(4)
    usePatchLoadoutStore.setState({ loadout: {} })
  })

  it('fits engines to carry the ship, rather than returning a hull that cannot move', () => {
    // The reported symptom was a default Auto-Fill run coming back with zero
    // power draw -- i.e. no engines -- because Engine Force was only ever a
    // stat colour, never a validity issue the repair phase could see.
    const result = runAutoFill({ parts: {} }, {}, { objectiveKey: 'totalPieceCount', direction: 'minimize', constraints: [] })
    expect(result.satisfied).toBe(true)
    expect(result.totals.validityIssues).toEqual([])
    expect(result.totals.engineForce).toBeGreaterThanOrEqual(result.totals.raw.weight ?? 0)
    expect((result.parts['engine__weak'] ?? 0) + (result.parts['engine__strong'] ?? 0)).toBeGreaterThan(0)
  })

  it('keeps Power Storage above total Power Usage, since all draw routes through the batteries', () => {
    // Generation is deliberately ample (the fixture generator makes 10 per
    // unit and the search may add as many as it likes); what must hold is
    // storage >= usage. Maximizing thrust piles on engines, each drawing
    // power, so the batteries have to keep pace.
    const build = { parts: { 'hull-a': 2, 'cockpit__small': 1, 'generator__basic': 1, 'battery__basic': 1 } }
    const result = runAutoFill(build, {}, { objectiveKey: 'raw.thrust', direction: 'maximize', constraints: [] }, TEST_MAX_ITERATIONS)
    expect(result.satisfied).toBe(true)
    // Checked against the all-systems figure, which is what the build rule
    // itself uses -- the displayed `powerUsage` drops engine draw while
    // stationary, and the game doesn't let a parked ship dodge the rule.
    expect(result.totals.powerUsageAllSystems).toBeGreaterThan(0)
    expect(result.totals.powerStorage).toBeGreaterThanOrEqual(result.totals.powerUsageAllSystems)
  })

  it('excludes a part with no owned recipe from the search when ownedRecipesOnly is set, using an owned alternative instead', () => {
    useBlueprintOwnershipStore.getState().setOwned(recipeKey('Basic Generator', 0), false)
    try {
      const result = runAutoFill(
        { parts: {} },
        {},
        { objectiveKey: 'totalPieceCount', direction: 'minimize', constraints: [] },
        150,
        true
      )
      expect(result.parts['generator__basic'] ?? 0).toBe(0)
      expect(result.parts['generator__backup']).toBe(1)
      expect(result.totals.validityIssues).toEqual([])
    } finally {
      useBlueprintOwnershipStore.getState().setOwned(recipeKey('Basic Generator', 0), true) // restore for other tests
    }
  })

  it('allows an unowned part again once ownedRecipesOnly is left off (the default)', () => {
    useBlueprintOwnershipStore.getState().setOwned(recipeKey('Basic Generator', 0), false)
    try {
      const result = runAutoFill({ parts: {} }, {}, { objectiveKey: 'totalPieceCount', direction: 'minimize', constraints: [] })
      const generatorQty = (result.parts['generator__basic'] ?? 0) + (result.parts['generator__backup'] ?? 0)
      expect(generatorQty).toBeGreaterThan(0)
    } finally {
      useBlueprintOwnershipStore.getState().setOwned(recipeKey('Basic Generator', 0), true)
    }
  })

  it('a ratio constraint keeps Power Production at least a set percentage of combined Engine+Boost Usage', () => {
    const build = { parts: { 'hull-a': 2, 'cockpit__small': 1, 'battery__basic': 1 } }
    const locked = { 'hull-a': true, 'cockpit__small': true, 'battery__basic': true }
    const result = runAutoFill(build, locked, {
      objectiveKey: 'raw.thrust',
      direction: 'maximize',
      constraints: [],
      ratioConstraints: [
        { numeratorKeys: ['powerGenerationTotal'], denominatorKeys: ['powerUsageEngines', 'powerUsageBoost'], op: '>=', percentValue: 80 }
      ]
    }, TEST_MAX_ITERATIONS)
    expect(result.satisfied).toBe(true)
    const usage = result.totals.powerUsageEngines + result.totals.powerUsageBoost
    const production = result.totals.powerGenerationSolar + result.totals.powerGenerationGenerators
    expect(usage).toBeGreaterThan(0) // objective actually pushed it to add engines
    expect(production / usage).toBeGreaterThanOrEqual(0.8 - 1e-9)
    expect(result.parts['generator__basic']).toBeGreaterThan(0)
  })

  it('finds a combo needing MULTIPLE repair moves, not just one, after the objective-improving move breaks a ratio constraint', () => {
    // Adding a single Strong Engine (powerConsumption 15) instantly breaks a
    // trivially-satisfied ratio constraint (no engines yet -> denominator 0)
    // into a real one needing >=15 production -- a single Basic Generator
    // (10 MA) isn't enough on its own, a second one is required. A search
    // whose combo lookahead only tries one repair step after the objective
    // move can never find this trade at all (see this bug's own writeup in
    // docs/V2-ROADMAP.md and shipOptimizer.ts's repairToConvergence()) --
    // it would see "add Strong Engine" as unfixably worse in one step and
    // never take it, staying stuck at zero engines/zero thrust forever.
    // 4 hull pieces = 4 module slots, enough for the Battery plus the 2+
    // Generators this trade needs -- hull is locked, so the search can't make
    // room for them itself. Engines are ShipPart and consume no slot.
    const build = { parts: { 'hull-a': 4, 'cockpit__small': 1, 'battery__basic': 1 } }
    const locked = { 'hull-a': true, 'cockpit__small': true, 'battery__basic': true }
    const result = runAutoFill(build, locked, {
      objectiveKey: 'raw.thrust',
      direction: 'maximize',
      constraints: [],
      ratioConstraints: [
        { numeratorKeys: ['powerGenerationTotal'], denominatorKeys: ['powerUsageEngines', 'powerUsageBoost'], op: '>=', percentValue: 100 }
      ]
    }, TEST_MAX_ITERATIONS)
    expect(result.satisfied).toBe(true)
    expect(result.totals.attenuatedThrust).toBeGreaterThan(0) // didn't stay stuck at zero engines
    expect(result.parts['generator__basic'] ?? 0).toBeGreaterThanOrEqual(2)
    const usage = result.totals.powerUsageEngines + result.totals.powerUsageBoost
    const production = result.totals.powerGenerationSolar + result.totals.powerGenerationGenerators
    expect(production / usage).toBeGreaterThanOrEqual(1 - 1e-9)
  })

  it('does not undo the objective-improving move itself while repairing the constraints it broke', () => {
    // Same setup as above, but locks in on the specific failure mode: an
    // unprotected repair search can "fix" a huge one-time violation more
    // cheaply by reverting the very engine addition that caused it (a
    // bigger single-step violation reduction than incrementally adding
    // generators) -- see repairToConvergence()'s protectedKeys parameter.
    const build = { parts: { 'hull-a': 2, 'cockpit__small': 1, 'battery__basic': 1 } }
    const locked = { 'hull-a': true, 'cockpit__small': true, 'battery__basic': true }
    const result = runAutoFill(build, locked, {
      objectiveKey: 'raw.thrust',
      direction: 'maximize',
      constraints: [],
      ratioConstraints: [
        { numeratorKeys: ['powerGenerationTotal'], denominatorKeys: ['powerUsageEngines', 'powerUsageBoost'], op: '>=', percentValue: 100 }
      ]
    }, TEST_MAX_ITERATIONS)
    const engineQty = (result.parts['engine__strong'] ?? 0) + (result.parts['engine__weak'] ?? 0)
    expect(engineQty).toBeGreaterThan(0)
  })

  it('a ratio constraint forces Heat Dissipation to keep pace with a fixed Heat Generation source', () => {
    const build = {
      parts: { 'hull-a': 2, 'cockpit__small': 1, 'generator__basic': 1, 'battery__basic': 1, 'heat-module__heater': 5 }
    }
    const locked = { 'hull-a': true, 'cockpit__small': true, 'generator__basic': true, 'battery__basic': true, 'heat-module__heater': true }
    const result = runAutoFill(build, locked, {
      objectiveKey: 'totalPieceCount',
      direction: 'minimize',
      constraints: [],
      ratioConstraints: [{ numeratorKeys: ['heatDissipation'], denominatorKeys: ['heatGeneration'], op: '>=', percentValue: 80 }]
    })
    expect(result.satisfied).toBe(true)
    expect(result.totals.heatGeneration).toBe(100) // 5 locked heaters * 20, unchanged
    expect(result.totals.heatDissipation).toBeGreaterThanOrEqual(80 - 1e-9)
    expect(result.parts['heat-module__cooler']).toBeGreaterThan(0)
  })

  it('treats a ratio constraint as trivially satisfied when its denominator is zero', () => {
    const result = runAutoFill(
      { parts: {} },
      {},
      {
        objectiveKey: 'totalPieceCount',
        direction: 'minimize',
        constraints: [],
        ratioConstraints: [{ numeratorKeys: ['heatDissipation'], denominatorKeys: ['heatGeneration'], op: '>=', percentValue: 80 }]
      }
    )
    expect(result.satisfied).toBe(true)
    expect(result.totals.heatGeneration).toBe(0)
    expect(result.parts['heat-module__cooler'] ?? 0).toBe(0) // nothing to dissipate, so none added
  })

  it('threads a build\'s environment through the search, changing Time to Overheat between Frozen and Very Hot', () => {
    const build = {
      parts: { 'hull-a': 2, 'cockpit__small': 1, 'generator__basic': 1, 'battery__basic': 1, 'heat-module__heater': 1 }
    }
    const locked = { 'hull-a': true, 'cockpit__small': true, 'generator__basic': true, 'battery__basic': true, 'heat-module__heater': true }
    const goal = { objectiveKey: 'totalPieceCount', direction: 'minimize' as const, constraints: [] }
    const frozen = runAutoFill({ ...build, environment: 'frozen' as const }, locked, goal, 0).totals.timeToOverheatSeconds
    const veryHot = runAutoFill({ ...build, environment: 'veryHot' as const }, locked, goal, 0).totals.timeToOverheatSeconds
    // Very Hot's environment scales byproduct heat up (divides by System
    // Efficiency) while Frozen scales it down (multiplies by it) -- see
    // simulateShipHeat() in shipFormulas.ts -- so the same loadout must be
    // less safe (a shorter, or at least not-longer, time to overheat) in
    // Very Hot than in Frozen. null ("Never") counts as the longest time.
    expect(veryHot ?? Infinity).toBeLessThan(frozen ?? Infinity)
  })

  it('maximizes Time to Overheat by adding cooler modules', () => {
    // A big enough fixed heat source (100 locked heaters) that this
    // fixture's very strong natural cooling (partsHeatInterface 5 -> a huge
    // ship-level Heat Interface via heatInterfaceShip()'s concave power law)
    // doesn't already trivialize the search to "Never" with no coolers at all.
    const build = {
      parts: { 'hull-a': 2, 'cockpit__small': 1, 'generator__basic': 1, 'battery__basic': 1, 'heat-module__heater': 100 },
      environment: 'hot' as const
    }
    const locked = { 'hull-a': true, 'cockpit__small': true, 'generator__basic': true, 'battery__basic': true, 'heat-module__heater': true }
    const goal = { objectiveKey: 'timeToOverheatSeconds', direction: 'maximize' as const, constraints: [] }
    const baseline = runAutoFill(build, locked, goal, 0).totals.timeToOverheatSeconds
    const result = runAutoFill(build, locked, goal)
    expect(result.parts['heat-module__cooler']).toBeGreaterThan(0)
    expect(result.totals.timeToOverheatSeconds ?? Infinity).toBeGreaterThan(baseline ?? Infinity)
  })

  it('a Time to Overheat constraint forces adding coolers until the threshold is met', () => {
    const build = {
      parts: { 'hull-a': 2, 'cockpit__small': 1, 'generator__basic': 1, 'battery__basic': 1, 'heat-module__heater': 100 },
      environment: 'hot' as const
    }
    const locked = { 'hull-a': true, 'cockpit__small': true, 'generator__basic': true, 'battery__basic': true, 'heat-module__heater': true }
    const result = runAutoFill(build, locked, {
      objectiveKey: 'totalPieceCount',
      direction: 'minimize',
      constraints: [{ statKey: 'timeToOverheatSeconds', op: '>=', value: 5 }]
    })
    expect(result.satisfied).toBe(true)
    const t = result.totals.timeToOverheatSeconds
    expect(t === null || t >= 5).toBe(true)
    expect(result.parts['heat-module__cooler']).toBeGreaterThan(0)
  })

  it('maximizes Time to Critical Heat by adding cooler modules, past the point Time to Overheat alone would stop', () => {
    const build = {
      parts: { 'hull-a': 2, 'cockpit__small': 1, 'generator__basic': 1, 'battery__basic': 1, 'heat-module__heater': 100 },
      environment: 'hot' as const
    }
    const locked = { 'hull-a': true, 'cockpit__small': true, 'generator__basic': true, 'battery__basic': true, 'heat-module__heater': true }
    const goal = { objectiveKey: 'timeToCriticalHeatSeconds', direction: 'maximize' as const, constraints: [] }
    const baseline = runAutoFill(build, locked, goal, 0).totals.timeToCriticalHeatSeconds
    const result = runAutoFill(build, locked, goal)
    expect(result.parts['heat-module__cooler']).toBeGreaterThan(0)
    expect(result.totals.timeToCriticalHeatSeconds ?? Infinity).toBeGreaterThan(baseline ?? Infinity)
  })

  it('threads environment through Time to Cold: Frozen reaches Cold in real, finite time, every other environment in this fixture never does', () => {
    const build = { parts: { 'hull-a': 2, 'cockpit__small': 1, 'generator__basic': 1, 'battery__basic': 1 } }
    const locked = { 'hull-a': true, 'cockpit__small': true, 'generator__basic': true, 'battery__basic': true }
    const goal = { objectiveKey: 'totalPieceCount', direction: 'minimize' as const, constraints: [] }
    const frozen = runAutoFill({ ...build, environment: 'frozen' as const }, locked, goal, 0)
    const hot = runAutoFill({ ...build, environment: 'hot' as const }, locked, goal, 0)
    // Confirmed by a player: a ship's temperature climbs toward a cold (or
    // hot) environment's resting point gradually after arriving, rather than
    // starting there already -- simulateShipHeat() now starts from a neutral
    // baseline and simulates that climb, so this is a real positive number,
    // not an instant 0 the way it used to read.
    expect(frozen.totals.timeToColdSeconds).not.toBeNull()
    expect(frozen.totals.timeToColdSeconds!).toBeGreaterThan(0)
    expect(hot.totals.timeToColdSeconds).toBeNull()
    // Critical Cold is unreachable given this planner's 5 environments (see
    // shipFormulas.ts's simulateShipHeat() doc comment) -- confirmed still
    // null even in the one environment whose resting point is already Cold.
    expect(frozen.totals.timeToCriticalColdSeconds).toBeNull()
  })

  it('a Time to Cold constraint is trivially satisfied by Frozen alone, with no extra parts needed', () => {
    const build = { parts: { 'hull-a': 2, 'cockpit__small': 1, 'generator__basic': 1, 'battery__basic': 1 } }
    const result = runAutoFill({ ...build, environment: 'frozen' as const }, {}, {
      objectiveKey: 'totalPieceCount',
      direction: 'minimize',
      constraints: [{ statKey: 'timeToColdSeconds', op: '<=', value: 10 }]
    })
    expect(result.satisfied).toBe(true)
    expect(result.totals.timeToColdSeconds).not.toBeNull()
    expect(result.totals.timeToColdSeconds!).toBeLessThanOrEqual(10)
  })

  it('objectiveMax caps a maximize goal, stopping once the real value reaches it instead of chasing more', () => {
    // A locked Weak Engine carries the hull's weight from the start, so the
    // repair phase has no Engine Force gap of its own to close and the
    // optimize phase is measured on its own -- without it, repair fits an
    // engine for force and the count below stops being about objectiveMax
    // at all.
    const build = { parts: { 'hull-a': 2, 'cockpit__small': 1, 'battery__basic': 1, 'engine__weak': 1 } }
    const locked = { 'hull-a': true, 'cockpit__small': true, 'battery__basic': true, 'engine__weak': true }
    const result = runAutoFill(build, locked, { objectiveKey: 'raw.thrust', direction: 'maximize', objectiveMax: 15, constraints: [] })
    // Strong Engine alone (thrust 30) already clears the cap in one move --
    // a search that kept chasing the uncapped maximum would add more.
    expect(result.parts['engine__strong'] ?? 0).toBe(1)
    expect(result.totals.raw.thrust).toBeGreaterThanOrEqual(15)
  })

  it('objectiveMin is a required floor for a maximize goal -- satisfied once cleared', () => {
    const build = { parts: { 'hull-a': 2, 'cockpit__small': 1, 'battery__basic': 1 } }
    const locked = { 'hull-a': true, 'cockpit__small': true, 'battery__basic': true }
    const result = runAutoFill(build, locked, { objectiveKey: 'raw.thrust', direction: 'maximize', objectiveMin: 25, constraints: [] }, TEST_MAX_ITERATIONS)
    expect(result.satisfied).toBe(true)
    expect(result.totals.raw.thrust).toBeGreaterThanOrEqual(25)
  })

  it('objectiveMin as a required floor for a maximize goal reports unsatisfied when out of reach', () => {
    const build = { parts: { 'hull-a': 2, 'cockpit__small': 1, 'battery__basic': 1 } }
    const locked = { 'hull-a': true, 'cockpit__small': true, 'battery__basic': true }
    const result = runAutoFill(build, locked, { objectiveKey: 'raw.thrust', direction: 'maximize', objectiveMin: 999999, constraints: [] }, 20)
    expect(result.satisfied).toBe(false)
  })

  it('objectiveMax is a required ceiling for a minimize goal', () => {
    // Minimizing thrust while a separate constraint forces some Engine to
    // exist (force >= 50) -- both engines clear the force floor, but only
    // Weak Engine (thrust 10) respects a thrust <= 15 ceiling; Strong
    // Engine (thrust 30) would violate it.
    const build = { parts: { 'hull-a': 2, 'cockpit__small': 1, 'battery__basic': 1 } }
    const locked = { 'hull-a': true, 'cockpit__small': true, 'battery__basic': true }
    const result = runAutoFill(build, locked, {
      objectiveKey: 'raw.thrust',
      direction: 'minimize',
      objectiveMax: 15,
      constraints: [{ statKey: 'raw.force', op: '>=', value: 50 }]
    })
    expect(result.satisfied).toBe(true)
    expect(result.totals.raw.thrust).toBeLessThanOrEqual(15)
    expect(result.parts['engine__weak']).toBe(1)
    expect(result.parts['engine__strong'] ?? 0).toBe(0)
  })

  it('reports hitting the iteration limit without satisfying an out-of-reach constraint', () => {
    const build = {
      parts: { 'hull-a': 2, 'cockpit__small': 1, 'generator__basic': 1, 'battery__basic': 1 }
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

describe('internal module slots', () => {
  const goal = { objectiveKey: 'totalPieceCount', direction: 'minimize' as const, constraints: [] }

  it('flags a build with more internal modules than hull slots', () => {
    // Generator + Battery are both internal (2 slots) against 1 hull piece.
    const t = computeShipTotals({ 'hull-a': 1, 'cockpit__small': 1, 'generator__basic': 1, 'battery__basic': 1 })
    expect(t.moduleSlotsUsed).toBe(2)
    expect(t.moduleSlotCapacity).toBe(1)
    expect(t.validityIssues.map((i) => i.id)).toContain('module-slots')
  })

  it('is satisfied once there is a hull piece per internal module', () => {
    const t = computeShipTotals({ 'hull-a': 2, 'cockpit__small': 1, 'generator__basic': 1, 'battery__basic': 1 })
    expect(t.moduleSlotsUsed).toBe(2)
    expect(t.moduleSlotCapacity).toBe(2)
    expect(t.validityIssues.map((i) => i.id)).not.toContain('module-slots')
  })

  it('counts only internal modules against slots -- Cockpits, Engines and external tools are free', () => {
    // Cockpit and Engine are ShipPart; Heater/Cooler are Heat Tools (external).
    const t = computeShipTotals({ 'hull-a': 1, 'cockpit__small': 1, 'engine__strong': 3, 'heat-module__cooler': 5, 'battery__basic': 1 })
    expect(t.moduleSlotsUsed).toBe(1) // the Battery alone
    expect(t.moduleSlotCapacity).toBe(1)
    expect(t.validityIssues.map((i) => i.id)).not.toContain('module-slots')
  })

  it('gives each hull piece exactly one slot regardless of its size', () => {
    expect(computeShipTotals({ 'hull-a': 5 }).moduleSlotCapacity).toBe(5)
  })

  it('auto-fill adds hull to make room, rather than stalling on an unsatisfiable build', () => {
    // The deadlock case: from a bare Cockpit, adding a Generator resolves
    // Power Production but creates a slot violation, so a count-only
    // violation score sees no improvement in any direction.
    const r = runAutoFill({ parts: {} }, {}, goal, TEST_MAX_ITERATIONS)
    expect(r.satisfied).toBe(true)
    expect(r.totals.validityIssues).toEqual([])
    expect(r.totals.moduleSlotsUsed).toBeLessThanOrEqual(r.totals.moduleSlotCapacity)
    expect(r.totals.moduleSlotCapacity).toBeGreaterThan(0)
  })

  it('never proposes a slot-invalid loadout when chasing a weightless objective', () => {
    // Power Storage is unbounded on weight alone -- batteries cost nothing
    // there. Slots are what actually bound it, since each extra Battery now
    // demands another hull piece.
    const r = runAutoFill({ parts: {} }, {}, { objectiveKey: 'powerStorage', direction: 'maximize', constraints: [] }, TEST_MAX_ITERATIONS)
    expect(r.totals.moduleSlotsUsed).toBeLessThanOrEqual(r.totals.moduleSlotCapacity)
    expect(r.totals.validityIssues).toEqual([])
  })
})

describe('optimalFtlEngine option', () => {
  // Maximizing hull piles on weight (50/piece) without limit, so this goal
  // is exactly the runaway the option is meant to bound.
  const goal = { objectiveKey: 'effectiveHull', direction: 'maximize' as const, constraints: [] }

  // Uses ftl__large (optimal 400), not ftl__small (100), because the module
  // slot rule sets a floor on how small the ship can be: Generator, Battery
  // and the FTL Engine are 3 internal modules needing 3 hull pieces at 50t
  // each, so any valid ship here already weighs 155t. A Small FTL Engine
  // genuinely cannot support a ship large enough to house its own modules --
  // a real interaction between the two rules, not a fixture artifact.
  it('caps total weight at a LOCKED engine\'s published optimal weight, and never swaps the locked engine', () => {
    const build = { parts: { 'cockpit__small': 1, 'generator__basic': 1, 'battery__basic': 1, 'ftl__large': 1 } }
    const locked = { 'ftl__large': true }
    const r = runAutoFill(build, locked, goal, 400, false, true)
    expect(r.parts['ftl__large']).toBe(1) // locked choice preserved
    expect(r.totals.raw.weight ?? 0).toBeLessThanOrEqual(400) // ftl__large's optimalUpTo
    expect(r.totals.raw.weight ?? 0).toBeGreaterThan(100) // and it really did grow past the small engine's cap
    expect(r.satisfied).toBe(true)
  })

  it('without the option the same build blows straight past that weight', () => {
    const build = { parts: { 'cockpit__small': 1, 'generator__basic': 1, 'battery__basic': 1, 'ftl__large': 1 } }
    const locked = { 'ftl__large': true }
    const r = runAutoFill(build, locked, goal, 400, false, false)
    expect(r.totals.raw.weight ?? 0).toBeGreaterThan(400)
  })

  it('never equips an engine that publishes no optimal weight while the option is on', () => {
    const r = runAutoFill({ parts: {} }, {}, goal, 400, false, true)
    expect(r.parts['ftl__uncapped'] ?? 0).toBe(0)
  })

  it('leaves that engine selectable when the option is off', () => {
    // Not asserting it *is* chosen (the search has no reason to want an FTL
    // engine for a hull goal) -- just that the pool no longer excludes it.
    const seeded = { parts: { 'cockpit__small': 1, 'generator__basic': 1, 'battery__basic': 1, 'ftl__uncapped': 1 } }
    const r = runAutoFill(seeded, { 'ftl__uncapped': true }, goal, 200, false, false)
    expect(r.parts['ftl__uncapped']).toBe(1)
  })

  it('a locked engine with no published optimal imposes no cap, even with the option on', () => {
    // Locked choices are never overridden, so an uncapped engine can still be
    // present -- and with no optimal weight there is nothing to constrain to.
    const build = { parts: { 'cockpit__small': 1, 'generator__basic': 1, 'battery__basic': 1, 'ftl__uncapped': 1 } }
    const r = runAutoFill(build, { 'ftl__uncapped': true }, goal, 400, false, true)
    expect(r.parts['ftl__uncapped']).toBe(1)
    expect(r.totals.raw.weight ?? 0).toBeGreaterThan(100)
  })

  it('with no FTL engine at all there is nothing to be optimal for, so no cap applies', () => {
    const r = runAutoFill({ parts: { 'cockpit__small': 1, 'generator__basic': 1, 'battery__basic': 1 } }, {}, goal, 400, false, true)
    const ftlQty = (r.parts['ftl__small'] ?? 0) + (r.parts['ftl__large'] ?? 0) + (r.parts['ftl__uncapped'] ?? 0)
    if (ftlQty === 0) expect(r.totals.raw.weight ?? 0).toBeGreaterThan(100)
  })
})

describe('free-rider pruning', () => {
  const goal = { objectiveKey: 'raw.thrust', direction: 'maximize' as const, constraints: [] }
  const base = { 'hull-a': 2, 'cockpit__small': 1, 'generator__basic': 1, 'battery__basic': 1 }

  it('strips a zero-cost part the search was seeded with but the user never placed', () => {
    // Simulates exactly what perturb() does to a restart: hand the descent a
    // starting loadout containing junk, with the *user's* build (which has
    // none) as the prune floor.
    const seeded = { parts: { ...base, 'light__headlight': 3 } }
    const r = runAutoFill(seeded, {}, goal, TEST_MAX_ITERATIONS, false, false, undefined, base)
    expect(r.parts['light__headlight'] ?? 0).toBe(0)
  })

  it('keeps a zero-cost part the user placed themselves -- that is intent, not clutter', () => {
    const userBuild = { parts: { ...base, 'light__headlight': 2 } }
    const r = runAutoFill(userBuild, {}, goal, TEST_MAX_ITERATIONS, false, false, undefined, userBuild.parts)
    expect(r.parts['light__headlight']).toBe(2)
  })

  it('prunes only down to the user\'s own quantity, not past it', () => {
    const userBuild = { parts: { ...base, 'light__headlight': 1 } }
    const seeded = { parts: { ...base, 'light__headlight': 5 } }
    const r = runAutoFill(seeded, {}, goal, TEST_MAX_ITERATIONS, false, false, undefined, userBuild.parts)
    expect(r.parts['light__headlight']).toBe(1)
  })

  it('never prunes a part that is actually earning its keep', () => {
    // Engines drive the objective here, so no amount of pruning should touch
    // them -- guards against the pass being over-eager.
    const r = runAutoFill({ parts: base }, {}, goal, TEST_MAX_ITERATIONS, false, false, undefined, base)
    const engineQty = (r.parts['engine__strong'] ?? 0) + (r.parts['engine__weak'] ?? 0)
    expect(engineQty).toBeGreaterThan(0)
    expect(r.totals.raw.thrust ?? 0).toBeGreaterThan(0)
  })

  it('keeps free-riders out of a full multi-restart search, where perturbation injects them', () => {
    // The end-to-end shape of the reported bug: perturb() adds junk, the
    // descent has no gradient to remove it, and it rides along on the winning
    // restart. Several seeds because the failure was stochastic -- only 1 of 3
    // seeds reproduced it on real data.
    for (const seed of [1, 2, 3, 4]) {
      const r = runAutoFillSearch({ parts: base }, {}, goal, {
        maxIterations: TEST_MAX_ITERATIONS,
        timeBudgetMs: 60000,
        maxRestarts: 4,
        seed
      })
      expect(r.parts['light__headlight'] ?? 0).toBe(0)
      expect(r.satisfied).toBe(true)
    }
    // Explicit budget: 4 seeds x 4 restarts is 16 real descents, which
    // genuinely doesn't fit vitest's 5s default. Kept multi-seed on purpose
    // -- the bug was stochastic, reproducing on only 1 of 3 seeds against
    // real data, so a single-seed version of this test could pass while
    // fully regressed.
  }, 30000)
})

describe('runAutoFillSearch (multi-restart)', () => {
  it('runs unbounded with an infinite budget, stopping only when cancelled', () => {
    // The "Unlimited" effort preset. Infinity needs no special handling in
    // the search: every bound is a `Date.now() >= x` comparison, never true
    // against startedAt + Infinity. What this pins is that the *restart cap*
    // is then the only thing left, so cancellation has to be what ends it.
    const build = { parts: { 'hull-a': 2, 'cockpit__small': 1 } }
    const goal = { objectiveKey: 'raw.thrust', direction: 'maximize' as const, constraints: [] }
    let seen = 0
    const r = runAutoFillSearch(build, {}, goal, {
      maxIterations: TEST_MAX_ITERATIONS,
      timeBudgetMs: Number.POSITIVE_INFINITY,
      maxRestarts: Number.POSITIVE_INFINITY,
      // Without this the search would never return at all -- which is the point.
      shouldCancel: () => ++seen > 5
    })
    expect(r.cancelled).toBe(true)
    expect(r.hitTimeBudget).toBe(false)
    // `restarts` is 1 here, and that is the improvement rather than a
    // regression: shouldCancel is now polled *inside* a descent, so a cancel
    // lands during the first one instead of waiting for it to finish. Before,
    // a Stop click during a long descent did nothing until that descent ended
    // -- which on the first descent means the entire time budget.
    expect(r.restarts).toBeGreaterThanOrEqual(1)
    expect(r.totals).toBeDefined()
    // Explicit timeout: cancelling only after several full TEST_MAX_ITERATIONS
    // descents is the point of the test, and that genuinely takes seconds. The
    // 5s default left it passing on an idle machine and timing out under load
    // — a flake in the harness, not in the search.
  }, 30_000)

  it('keeps the best loadout found so far when an unlimited run is stopped', () => {
    // Stopping must not discard the work: the result is whatever was best at
    // the moment of cancellation, not an empty or partial build.
    const build = { parts: { 'hull-a': 2, 'cockpit__small': 1, 'generator__basic': 1, 'battery__basic': 1, 'engine__weak': 1 } }
    const goal = { objectiveKey: 'raw.thrust', direction: 'maximize' as const, constraints: [] }
    let seen = 0
    const r = runAutoFillSearch(build, {}, goal, {
      maxIterations: TEST_MAX_ITERATIONS,
      timeBudgetMs: Number.POSITIVE_INFINITY,
      maxRestarts: Number.POSITIVE_INFINITY,
      shouldCancel: () => ++seen > 3
    })
    expect(r.cancelled).toBe(true)
    expect(r.satisfied).toBe(true)
    expect(r.totals.raw.thrust ?? 0).toBeGreaterThan(0)
  }, 30_000)

  const build = { parts: { 'hull-a': 2, 'cockpit__small': 1, 'battery__basic': 1 } }
  const locked = { 'hull-a': true, 'cockpit__small': true, 'battery__basic': true }
  const goal = { objectiveKey: 'raw.thrust', direction: 'maximize' as const, constraints: [] }

  it('never returns a worse result than a single descent -- the unperturbed descent is always among the candidates', () => {
    const single = runAutoFill(build, locked, goal, 150)
    const searched = runAutoFillSearch(build, locked, goal, { maxIterations: TEST_MAX_ITERATIONS, timeBudgetMs: 1500, maxRestarts: 50 })
    expect(searched.totals.raw.thrust ?? 0).toBeGreaterThanOrEqual(single.totals.raw.thrust ?? 0)
    expect(searched.restarts).toBeGreaterThan(1)
  })

  // Budget is deliberately far larger than these 12 restarts need, so the
  // run is bounded by maxRestarts and never by wall clock. That distinction
  // is the whole point: seeded determinism holds only while the *time
  // budget* isn't the binding limit. Once descents are cut mid-flight by
  // their deadline (see runAutoFill's `deadline`), identical seeds
  // legitimately diverge -- observed at 1200ms here as 772 vs 797 Engines
  // on an unbounded objective. That's inherent to any wall-clock-bounded
  // search, not a bug to fix: you can have an honest time budget or exact
  // reproducibility under one, not both. The seed governs which basins get
  // explored; the clock governs how far each gets to go.
  it('is deterministic for a given seed, and a different seed is still a valid search', () => {
    const a = runAutoFillSearch(build, locked, goal, { maxIterations: TEST_MAX_ITERATIONS, timeBudgetMs: 60000, maxRestarts: 3, seed: 1 })
    const b = runAutoFillSearch(build, locked, goal, { maxIterations: TEST_MAX_ITERATIONS, timeBudgetMs: 60000, maxRestarts: 3, seed: 1 })
    expect(b.parts).toEqual(a.parts)
    expect(a.hitTimeBudget).toBe(false) // the guarantee above only holds here
    const c = runAutoFillSearch(build, locked, goal, { maxIterations: TEST_MAX_ITERATIONS, timeBudgetMs: 60000, maxRestarts: 3, seed: 999 })
    expect(c.satisfied).toBe(true)
  })

  it('stops at maxRestarts and reports how many ran', () => {
    const r = runAutoFillSearch(build, locked, goal, { maxIterations: TEST_MAX_ITERATIONS, timeBudgetMs: 60000, maxRestarts: 4 })
    expect(r.restarts).toBe(4)
    expect(r.hitTimeBudget).toBe(false)
    expect(r.cancelled).toBe(false)
  })

  it('honours shouldCancel between restarts, returning the best found so far', () => {
    let calls = 0
    const r = runAutoFillSearch(build, locked, goal, {
      maxIterations: TEST_MAX_ITERATIONS,
      timeBudgetMs: 60000,
      maxRestarts: 1000,
      shouldCancel: () => ++calls >= 3
    })
    expect(r.cancelled).toBe(true)
    expect(r.restarts).toBeLessThan(1000)
    expect(r.satisfied).toBe(true) // still a usable result, not a discarded run
  })

  it('reports progress after every descent, plus once before any work, with a monotonically non-worsening best objective', () => {
    const seen: (number | null)[] = []
    runAutoFillSearch(build, locked, goal, {
      maxIterations: TEST_MAX_ITERATIONS,
      timeBudgetMs: 60000,
      maxRestarts: 6,
      onProgress: (p) => seen.push(p.bestObjective)
    })
    // 6 descents plus one opening tick. That first one exists so the modal
    // can paint its progress bar immediately instead of after descent #1 --
    // which, being bounded by the whole time budget, could be the entire run.
    expect(seen.length).toBe(7)
    expect(seen[0]).toBeNull() // nothing found yet, which is what null means here
    const found = seen.slice(1) as number[]
    for (let i = 1; i < found.length; i++) expect(found[i]).toBeGreaterThanOrEqual(found[i - 1])
  })

  it('respects a time budget rather than running to maxRestarts', () => {
    const t0 = Date.now()
    const r = runAutoFillSearch(build, locked, goal, { maxIterations: TEST_MAX_ITERATIONS, timeBudgetMs: 300, maxRestarts: 100000 })
    // The budget bounds "stop starting new descents", so a single in-flight
    // descent can overshoot -- generous upper bound, the point is it stopped
    // far short of 100000 restarts rather than finishing them all.
    expect(Date.now() - t0).toBeLessThan(15000)
    expect(r.hitTimeBudget).toBe(true)
    expect(r.restarts).toBeLessThan(100000)
  })
})

describe('No engine stacking', () => {
  // Maximising thrust with free, weightless fixture engines is deliberately
  // unbounded -- the same shape as the real "maximise Boost Speed" run that
  // returned thousands of thrusters.
  const goal = { objectiveKey: 'raw.thrust', direction: 'maximize' as const, constraints: [] }

  it('holds engines to one per hull piece, where an unconstrained search stacks far past it', () => {
    const build = { parts: { 'hull-a': 2, 'cockpit__small': 1, 'generator__basic': 1, 'battery__basic': 1 } }
    const stacked = runAutoFill(build, {}, goal, TEST_MAX_ITERATIONS)
    const limited = runAutoFill(build, {}, goal, TEST_MAX_ITERATIONS, false, false, undefined, undefined, false, false, {
      noEngineStacking: true
    })

    const engines = (r: { parts: Record<string, number> }): number =>
      (r.parts['engine__weak'] ?? 0) + (r.parts['engine__strong'] ?? 0)

    expect(engines(stacked)).toBeGreaterThan(stacked.totals.engineSlotCapacity)
    expect(engines(limited)).toBeLessThanOrEqual(limited.totals.engineSlotCapacity)
    expect(engines(limited)).toBe(limited.totals.engineSlotsUsed)
  })

  it('still returns a valid build rather than deadlocking, which the scoring band exists to prevent', () => {
    // From scratch, so the search has to satisfy Engine Force -- fixed by
    // adding an engine, the very move the engine-slot rule now charges for.
    // Priced above FORCE_FLOOR this stalls with no engines and no hull; the
    // point of this test is that it doesn't.
    const r = runAutoFill({ parts: {} }, {}, goal, TEST_MAX_ITERATIONS, false, false, undefined, undefined, false, false, {
      noEngineStacking: true
    })
    expect(r.satisfied).toBe(true)
    expect(r.totals.validityIssues).toEqual([])
    expect(r.totals.engineSlotsUsed).toBeLessThanOrEqual(r.totals.engineSlotCapacity)
    expect(r.totals.engineSlotsUsed).toBeGreaterThan(0) // an engine really was fitted
  })

  it('is off unless asked for, so nothing changes for a caller that never sets it', () => {
    const build = { parts: { 'hull-a': 2, 'cockpit__small': 1, 'generator__basic': 1, 'battery__basic': 1 } }
    const a = runAutoFill(build, {}, goal, TEST_MAX_ITERATIONS)
    const b = runAutoFill(build, {}, goal, TEST_MAX_ITERATIONS, false, false, undefined, undefined, false, false, {})
    expect(b.parts).toEqual(a.parts)
  })
})

describe('minimum integrity', () => {
  it('never returns a build under the integrity floor, which a real search result did before the rule existed', () => {
    // Hull A is weight 50 / frame 100, so integrity is 2 - 0.07n and drops
    // under 20% from 26 pieces. Handing the search a build already past that
    // is the reported case: every constraint met, the ship still unsaveable,
    // one hull piece too many.
    const overloaded = { parts: { 'hull-a': 30, 'cockpit__small': 1, 'generator__basic': 1, 'battery__basic': 1 } }
    const before = computeShipTotals(overloaded.parts)
    expect(before.integrityPercent).toBeLessThan(20)
    expect(before.validityIssues.map((i) => i.id)).toContain('min-integrity')

    const r = runAutoFill(overloaded, {}, { objectiveKey: 'raw.thrust', direction: 'maximize', constraints: [] }, TEST_MAX_ITERATIONS)
    expect(r.totals.integrityPercent).toBeGreaterThanOrEqual(20)
    expect(r.totals.validityIssues).toEqual([])
    expect(r.satisfied).toBe(true)
  })
})

describe('search responsiveness', () => {
  it('yields many times inside a single descent, not just between descents', () => {
    // The reported freeze: the first descent is bounded by the whole time
    // budget, and the search used to yield only after it finished -- so a
    // hard search blocked the renderer start to finish. A descent must now
    // hand control back repeatedly while it runs.
    const goal = { objectiveKey: 'raw.thrust', direction: 'maximize' as const, constraints: [] }
    const iterator = runAutoFillSearchSteps({ parts: {} }, {}, goal, {
      maxIterations: TEST_MAX_ITERATIONS,
      timeBudgetMs: 1500,
      maxRestarts: 1 // exactly one descent, so every yield beyond the opening tick is from inside it
    })
    let yields = 0
    let step = iterator.next()
    while (!step.done) {
      yields++
      step = iterator.next()
    }
    expect(step.value.restarts).toBe(1)
    // One opening tick + one after the descent would be 2; anything above
    // that came from inside the descent itself.
    expect(yields).toBeGreaterThan(2)
  }, 30_000)
})
