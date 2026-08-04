import { describe, expect, it, vi } from 'vitest'
import type { HullFrameDef, PatchDef, ShipPartDef } from '../types'
import type { ItemsMap, RawInfoMap } from '../../craftingCalculator/types'

// Small synthetic catalog, decoupled from the real data files, so expected
// outputs here are hand-verifiable and don't churn when real data changes.
const HULL_FRAMES: HullFrameDef[] = [
  {
    key: 'steel-4x3x1',
    itemName: 'Steel 4x3x1',
    material: 'Steel',
    variant: '4x3x1',
    stats: { sp: 96, frame: 40, weight: 20, hull: 10, steering: null, heatCap: 20, partsHeatInterface: 12, heatCond: 60, deco: 4 }
  },
  {
    key: 'steel-4x3x2',
    itemName: 'Steel 4x3x2',
    material: 'Steel',
    variant: '4x3x2',
    stats: { sp: 240, frame: 36, weight: 30, hull: 15, steering: null, heatCap: 30, partsHeatInterface: 18, heatCond: 60, deco: 6 }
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

const SHIP_PARTS: ShipPartDef[] = [
  {
    key: 'engine__cart-pusher',
    itemName: '"Cart Pusher" Thruster',
    category: 'Engine',
    stats: {
      systemRequirements: { value: 300, unit: 'SP' },
      force: { value: 300, unit: 't' },
      thrust: { value: 50, unit: 'np/s' },
      steeringStrength: { value: 8, unit: '' },
      boostThrust: { value: 100, unit: '' }
    }
  },
  {
    key: 'power-generator__fusion-generator',
    itemName: 'Fusion Generator',
    category: 'Power Generator',
    stats: { systemRequirements: { value: 100, unit: 'SP' }, powerGeneration: { value: 15, unit: 'MA' } }
  },
  {
    key: 'ammunition__small-cartridge',
    itemName: 'Small Cartridge',
    category: 'Ammunition',
    stats: {}
  },
  // Two battery types differing in both capacity and charge speed, so all
  // three aggregation rules have something to distinguish: the big one is
  // 100x the capacity and 2x the charge speed of the small one.
  {
    key: 'battery__big-cell',
    itemName: 'Big Cell',
    category: 'Battery',
    stats: {
      powerStorage: { value: 10000, unit: 'MAs' },
      maxChargeSpeed: { value: 1000, unit: 'MA' },
      theoreticalEfficiency: { value: 0.7, unit: '%' },
      selfDischarge: { value: 0.0001, unit: '%/s' }
    }
  },
  {
    key: 'battery__small-cell',
    itemName: 'Small Cell',
    category: 'Battery',
    stats: {
      powerStorage: { value: 100, unit: 'MAs' },
      maxChargeSpeed: { value: 500, unit: 'MA' },
      theoreticalEfficiency: { value: 1, unit: '%' },
      selfDischarge: { value: 0.008, unit: '%/s' }
    }
  },
  {
    key: 'mining-laser__basic-laser',
    itemName: 'Basic Laser',
    category: 'Mining Laser',
    stats: { miningTier: { value: 2, unit: '' }, systemRequirements: { value: 50, unit: 'SP' }, powerUsage: { value: 100, unit: 'MA' } },
    hasActiveSkill: true
  },
  {
    key: 'mining-laser__strong-laser',
    itemName: 'Strong Laser',
    category: 'Mining Laser',
    stats: { miningTier: { value: 5, unit: '' }, systemRequirements: { value: 80, unit: 'SP' } }
  },
  {
    key: 'radar__weak-detector',
    itemName: 'Weak Detector',
    category: 'Radar',
    stats: { maxRange: { value: 40, unit: 'np' }, scanningTier: { value: 1, unit: '' }, powerUsage: { value: 20, unit: 'MA' } }
  },
  {
    key: 'radar__strong-detector',
    itemName: 'Strong Detector',
    category: 'Radar',
    stats: { maxRange: { value: 100, unit: 'np' }, scanningTier: { value: 3, unit: '' } }
  },
  {
    key: 'light__headlight',
    itemName: 'Headlight',
    category: 'Light',
    stats: { lightAngle: { value: 90, unit: '' } }
  },
  {
    key: 'engine__ion-thruster',
    itemName: 'Ion Thruster',
    category: 'Engine',
    stats: { powerConsumption: { value: 40, unit: 'MA' }, boostPowerConsumption: { value: 60, unit: 'MA' } }
  },
  {
    key: 'booster__mini-booster',
    itemName: 'Mini Booster',
    category: 'Booster',
    stats: { boostPowerConsumption: { value: 25, unit: 'MA' } }
  },
  {
    key: 'heat-module__cold-heater',
    itemName: 'Cold Heater',
    category: 'Heat Module',
    stats: { heatGeneration: { value: 50, unit: 'MW' }, heatDissipation: { value: 10, unit: 'MW' } }
  },
  {
    key: 'power-generator__test-generator',
    itemName: 'Test Generator',
    category: 'Power Generator',
    stats: { powerGeneration: { value: 100, unit: 'MA' }, activeHeatGeneration: { value: 1200, unit: 'MW' } }
  },
  {
    key: 'cockpit__test-cockpit',
    itemName: 'Test Cockpit',
    category: 'Cockpit',
    stats: { activeHeatGeneration: { value: 1000, unit: 'MW' } }
  },
  {
    key: 'shield__basic-shield',
    itemName: 'Basic Shield',
    category: 'Shield',
    stats: { powerUsage: { value: 15, unit: 'MA' }, regenPowerConsumption: { value: 35, unit: 'MA' } }
  },
  {
    key: 'weapon__missile-launcher',
    itemName: 'Missile Launcher',
    category: 'Weapon',
    stats: { projectileSpeed: { value: 0.5, unit: 'np/s' }, systemRequirements: { value: 400, unit: 'SP' } }
  },
  {
    key: 'weapon__gun-turret',
    itemName: 'Gun Turret',
    category: 'Weapon',
    stats: { projectileSpeed: { value: 0.5, unit: 'np/s' } }
  },
  {
    key: 'mining-laser__dual-mode-laser',
    itemName: 'Dual Mode Laser',
    category: 'Mining Laser',
    stats: { systemRequirements: { value: 100, unit: 'SP' } },
    modes: {
      mining: { powerUsage: { value: 90, unit: 'MA' }, activeHeatGeneration: { value: 900, unit: 'MW' }, miningTier: { value: 2, unit: '' } },
      attack: { powerUsage: { value: 250, unit: 'MA' }, activeHeatGeneration: { value: 1350, unit: 'MW' }, structuralDamage: { value: 100, unit: 'hp' } }
    }
  }
]
const SHIP_PARTS_BY_KEY = Object.fromEntries(SHIP_PARTS.map((p) => [p.key, p]))

const PATCHES: PatchDef[] = [
  {
    key: 'system__module-patch-system-i',
    itemName: 'Module Patch: System I',
    family: 'System',
    group: 'Patch_SystemIntegration',
    tier: 1,
    effects: [{ statKey: 'systemRequirements', value: -10, percent: true, unit: '%' }]
  },
  {
    key: 'generator__generator-patch-power-i',
    itemName: 'Generator Patch: Power I',
    family: 'Generator',
    group: 'Patch_PowerProduction',
    tier: 1,
    effects: [
      { statKey: 'powerGeneration', value: 5, percent: false, unit: '' },
      { statKey: null, value: 5, percent: true, unit: '%' } // e.g. an FTL-style effect with no tracked stat
    ]
  },
  {
    key: 'laser__laser-patch-increased-output-i',
    itemName: 'Laser Patch: Increased Output I',
    family: 'Laser',
    group: 'Patch_IncreasedOutput',
    tier: 1,
    effects: [
      { statKey: 'miningOutputIncrease', value: 25, percent: false, unit: '%' }, // e.g. a Mining Laser loot-bonus with no base value at all
      { statKey: 'shieldMaxCharge', value: 999, percent: true, unit: '%' } // a percent effect targeting a stat this part doesn't have -> must stay a no-op, not "introduce from zero"
    ]
  },
  {
    key: 'laser__laser-patch-mining-tier-ii',
    itemName: 'Laser Patch: Mining Tier II',
    family: 'Laser',
    group: 'Patch_MiningTier',
    tier: 2,
    effects: [{ statKey: 'miningTier', value: 4, percent: false, unit: '' }]
  }
]
const PATCHES_BY_KEY = Object.fromEntries(PATCHES.map((p) => [p.key, p]))

const ITEMS: ItemsMap = {
  'Steel 4x3x1': {
    category: 'Ship Parts · Hull_Steel',
    gameTier: null,
    value: 800,
    weight: 20,
    recipes: [{ inputs: { 'Steel Ingot': 10 }, output: 1, byproducts: {}, machine: 'Assembler', machineTime: '1m', handTime: null, power: null }]
  },
  '"Cart Pusher" Thruster': {
    category: 'Ship Parts · Engine',
    gameTier: null,
    value: 315,
    weight: 20,
    recipes: [{ inputs: { 'Support Hardware': 5 }, output: 1, byproducts: {}, machine: 'Assembler', machineTime: '1m', handTime: null, power: null }]
  },
  'Fusion Generator': {
    category: 'Ship Parts · Power Generator',
    gameTier: null,
    value: 500,
    weight: 10,
    recipes: [{ inputs: { Microchip: 2 }, output: 1, byproducts: {}, machine: 'Assembler', machineTime: '1m', handTime: null, power: null }]
  },
  'Generator Patch: Power I': {
    category: 'Consumables · Patch',
    gameTier: null,
    value: 25,
    weight: 1,
    recipes: [{ inputs: { 'Magnetic Coil': 2 }, output: 1, byproducts: {}, machine: 'Assembler', machineTime: '1m', handTime: null, power: null }]
  }
  // 'Alloy X 4x3x1' and 'Small Cartridge' deliberately absent -> no cost data
  // 'Module Patch: System I' deliberately absent -> exercises a patch with no cost data too
}
const RAW_INFO: RawInfoMap = {}

vi.mock('../data', () => ({ HULL_FRAMES, HULL_FRAMES_BY_KEY, SHIP_PARTS, SHIP_PARTS_BY_KEY, PATCHES, PATCHES_BY_KEY }))
vi.mock('../../craftingCalculator/data', () => ({ ITEMS, RAW_INFO }))

const { aggregateBatteries, computeShipTotals } = await import('../shipLogic')

describe('computeShipTotals', () => {
  it('sums raw stats across hull and non-hull parts alike, under normalized keys', () => {
    const totals = computeShipTotals({ 'steel-4x3x1': 1, 'engine__cart-pusher': 1, 'power-generator__fusion-generator': 1 })
    expect(totals.raw.systemSupport).toBe(96)
    expect(totals.raw.systemRequirements).toBe(400)
    expect(totals.raw.weight).toBe(20)
    expect(totals.raw.force).toBe(300)
    expect(totals.raw.powerGeneration).toBe(15)
    expect(totals.totalPieceCount).toBe(3)
  })

  it('derives System Efficiency, Integrity, Effective Hull, and Ship Points from the raw sums (golden build 2)', () => {
    const totals = computeShipTotals({ 'steel-4x3x1': 1, 'engine__cart-pusher': 1, 'power-generator__fusion-generator': 1 })
    expect(totals.systemSupport).toBe(96)
    expect(totals.systemRequirements).toBe(400)
    expect(totals.systemEfficiency).toBeCloseTo(0.01, 5)
    expect(totals.effectiveHull).toBe(19)
    expect(totals.shipPoints).toBe(45)
    expect(totals.maxSpeed).toBeCloseTo(7.18, 1)
    expect(totals.maxBoostSpeed).toBeCloseTo(32.18, 1)
    expect(totals.maneuverability).toBeCloseTo(2504.4, 1) // ×100 display scale, see shipFormulas.ts's maneuverability()
    expect(totals.isUnderpowered).toBe(false)
  })

  it('routes Power Generation into the solar or generator bucket by category, not blended', () => {
    const totals = computeShipTotals({ 'power-generator__fusion-generator': 1 })
    expect(totals.powerGenerationGenerators).toBe(15)
    expect(totals.powerGenerationSolar).toBe(0)
  })

  it('treats a part with an entirely empty stats bag as noStatsPieceCount, not zero-valued raw stats', () => {
    const totals = computeShipTotals({ 'ammunition__small-cartridge': 4 })
    expect(totals.noStatsPieceCount).toBe(4)
    expect(totals.totalPieceCount).toBe(4)
    expect(Object.keys(totals.raw)).toHaveLength(0)
  })

  it('treats a Hull item with stats: null the same way as an empty-stats non-hull part', () => {
    const totals = computeShipTotals({ 'alloy-x-4x3x1': 2 })
    expect(totals.noStatsPieceCount).toBe(2)
    expect(totals.raw.systemSupport).toBeUndefined()
  })

  it('flags items with no crafting-cost data without excluding their stat contribution', () => {
    const totals = computeShipTotals({ 'alloy-x-4x3x1': 1, 'steel-4x3x1': 1 })
    expect(totals.noCostDataPieceCount).toBe(1)
    expect(totals.totalCraftValue).toBe(800) // only Steel 4x3x1 has cost data
  })

  it('aggregates crafting value/weight and materials needed across every part regardless of category', () => {
    const totals = computeShipTotals({ 'steel-4x3x1': 2, 'engine__cart-pusher': 1 })
    expect(totals.totalCraftValue).toBe(800 * 2 + 315)
    expect(totals.totalCraftWeight).toBe(20 * 2 + 20)
    expect(totals.materialsNeeded).toEqual({ 'Steel Ingot': 20, 'Support Hardware': 5 })
    // The intended final craft items themselves (parts), not their flattened materials --
    // see craftItemsNeeded's own doc comment and the "Crafting Plan" hand-off in handoff.ts.
    expect(totals.craftItemsNeeded).toEqual({ 'Steel 4x3x1': 2, '"Cart Pusher" Thruster': 1 })
  })

  it('ignores zero/negative quantities and stale keys not present in either catalog', () => {
    const totals = computeShipTotals({ 'steel-4x3x1': 0, 'nonexistent-key': 3, 'engine__cart-pusher': -1 })
    expect(totals.totalPieceCount).toBe(0)
  })

  it('returns all-zero totals for an empty build', () => {
    const totals = computeShipTotals({})
    expect(totals.totalPieceCount).toBe(0)
    expect(totals.systemEfficiency).toBe(1)
    expect(totals.materialsNeeded).toEqual({})
    expect(totals.craftItemsNeeded).toEqual({})
  })
})

describe('patch effects', () => {
  it('applies a percent effect to the matching stat key, scaled by the allocation qty, with the remainder unpatched', () => {
    const totals = computeShipTotals(
      { 'engine__cart-pusher': 2 },
      { 'engine__cart-pusher': [{ qty: 2, patchKeys: ['system__module-patch-system-i'] }] }
    )
    // base systemRequirements 300, -10% -> 270, times qty 2 (fully allocated)
    expect(totals.raw.systemRequirements).toBe(540)
  })

  it('applies a flat effect and silently skips an effect whose statKey is absent or null', () => {
    const totals = computeShipTotals(
      { 'power-generator__fusion-generator': 1 },
      { 'power-generator__fusion-generator': [{ qty: 1, patchKeys: ['generator__generator-patch-power-i'] }] }
    )
    // base powerGeneration 15, flat +5 -> 20; the null-statKey effect is a no-op
    expect(totals.raw.powerGeneration).toBe(20)
  })

  it('adds patch material cost/value/weight scaled by the allocation qty, not the full part qty, on top of the part\'s own cost', () => {
    const withoutPatch = computeShipTotals({ 'power-generator__fusion-generator': 3 })
    const withPatch = computeShipTotals(
      { 'power-generator__fusion-generator': 3 },
      { 'power-generator__fusion-generator': [{ qty: 2, patchKeys: ['generator__generator-patch-power-i'] }] }
    )
    // only 2 of the 3 placed generators are in the allocation
    expect(withPatch.totalCraftValue).toBe(withoutPatch.totalCraftValue + 25 * 2)
    expect(withPatch.totalCraftWeight).toBe(withoutPatch.totalCraftWeight + 1 * 2)
    expect(withPatch.materialsNeeded['Magnetic Coil']).toBe(4)
    // the patch itself isn't a placed ship piece
    expect(withPatch.totalPieceCount).toBe(withoutPatch.totalPieceCount)
    // craftItemsNeeded lists the patch as its own craft item, scaled by the allocation qty (2),
    // alongside the full part qty (3) -- the patch doesn't change how many base parts are needed.
    expect(withPatch.craftItemsNeeded).toEqual({ 'Fusion Generator': 3, 'Generator Patch: Power I': 2 })
  })

  it('ignores a stale patch key not present in the catalog', () => {
    const totals = computeShipTotals({ 'engine__cart-pusher': 1 }, { 'engine__cart-pusher': [{ qty: 1, patchKeys: ['nonexistent-patch'] }] })
    expect(totals.raw.systemRequirements).toBe(300)
  })

  it('initializes a flat effect from 0 when the part has no base value for that stat at all, scaled by quantity, but leaves a percent effect on an absent stat as a no-op', () => {
    const totals = computeShipTotals(
      { 'engine__cart-pusher': 3 },
      { 'engine__cart-pusher': [{ qty: 3, patchKeys: ['laser__laser-patch-increased-output-i'] }] }
    )
    expect(totals.raw.miningOutputIncrease).toBe(75) // 25 flat, introduced from 0, times qty 3
    expect(totals.raw.shieldMaxCharge).toBeUndefined() // percent-of-nothing stays a no-op, not introduced
  })

  it('sums an introduced-from-zero stat across multiple different patched part keys', () => {
    const totals = computeShipTotals(
      { 'engine__cart-pusher': 1, 'power-generator__fusion-generator': 1 },
      {
        'engine__cart-pusher': [{ qty: 1, patchKeys: ['laser__laser-patch-increased-output-i'] }],
        'power-generator__fusion-generator': [{ qty: 1, patchKeys: ['laser__laser-patch-increased-output-i'] }]
      }
    )
    expect(totals.raw.miningOutputIncrease).toBe(50) // 25 from each of the two patched part keys
  })

  describe('multiple allocations on the same part key', () => {
    it('splits different patches across different quantities of the same part, summing correctly', () => {
      // 10 total, 5 with a +5 flat effect, 5 with a +10 flat effect
      const totals = computeShipTotals(
        { 'engine__cart-pusher': 10 },
        {
          'engine__cart-pusher': [
            { qty: 5, patchKeys: ['laser__laser-patch-increased-output-i'] }, // +25 flat each -> 125
            { qty: 5, patchKeys: [] } // no patches, contributes the base miningOutputIncrease (none — stays absent for these 5)
          ]
        }
      )
      expect(totals.raw.miningOutputIncrease).toBe(125)
    })

    it('leaves any quantity not covered by an allocation unpatched', () => {
      const totals = computeShipTotals(
        { 'engine__cart-pusher': 10 },
        { 'engine__cart-pusher': [{ qty: 4, patchKeys: ['system__module-patch-system-i'] }] } // only 4 of 10 patched
      )
      // 4 patched at 300*0.9=270, 6 unpatched at 300 -> 4*270 + 6*300 = 2880
      expect(totals.raw.systemRequirements).toBe(2880)
    })

    it('clamps an over-committed allocation (more allocated than placed) defensively rather than double-counting', () => {
      const totals = computeShipTotals(
        { 'engine__cart-pusher': 2 },
        {
          'engine__cart-pusher': [
            { qty: 5, patchKeys: ['system__module-patch-system-i'] }, // over-committed: only 2 exist
            { qty: 5, patchKeys: [] }
          ]
        }
      )
      // clamped to exactly 2 patched, 0 unpatched, not 2*270 plus a phantom unpatched group
      expect(totals.raw.systemRequirements).toBe(540)
    })
  })
})

describe('AggregateByMax stats (Mining Tier, Light Angle, Scanning Tier, Radar Max Range)', () => {
  it('Mining Tier takes the single highest laser, not the sum, across different part keys', () => {
    const totals = computeShipTotals({ 'mining-laser__basic-laser': 3, 'mining-laser__strong-laser': 1 })
    // Old (wrong) sum would be 2*3 + 5*1 = 11 -- the real mechanic is only one laser's Tier
    // ever applies at a time, so the ship's Mining Tier is just the highest one carried, 5.
    expect(totals.raw.miningTier).toBe(5)
  })

  it('a patched allocation can push a single instance above every other contributor', () => {
    // 2 unpatched Basic Lasers (Tier 2) plus 1 Strong Laser (Tier 5) plus 1 Basic Laser
    // patched to Tier 2+4=6 -- the patched instance is now the overall max, not the
    // Strong Laser's unpatched 5, and not summed with anything else.
    const totals = computeShipTotals(
      { 'mining-laser__basic-laser': 3, 'mining-laser__strong-laser': 1 },
      { 'mining-laser__basic-laser': [{ qty: 1, patchKeys: ['laser__laser-patch-mining-tier-ii'] }] }
    )
    expect(totals.raw.miningTier).toBe(6)
  })

  it('Radar Max Range and Scanning Tier each take the max independently across different radar parts', () => {
    const totals = computeShipTotals({ 'radar__weak-detector': 5, 'radar__strong-detector': 1 })
    expect(totals.raw.maxRange).toBe(100) // not 40*5 + 100*1 = 300
    expect(totals.raw.scanningTier).toBe(3) // not 1*5 + 3*1 = 8
  })

  it('Light Angle takes the max across multiple identical lights, not qty × value', () => {
    const totals = computeShipTotals({ light__headlight: 4 })
    expect(totals.raw.lightAngle).toBe(90) // not 90*4 = 360
  })

  it('a different stat on the same parts keeps summing normally alongside the max-aggregated one', () => {
    const totals = computeShipTotals({ 'mining-laser__basic-laser': 3, 'mining-laser__strong-laser': 1 })
    expect(totals.raw.miningTier).toBe(5) // max, not summed
    expect(totals.raw.systemRequirements).toBe(230) // 50*3 + 80*1 = 230, summed as normal
  })
})

describe('Projectile Speed (AggregateByPriority) sums across Tools since Ammo/Skill never contribute', () => {
  it('sums linearly across multiple weapon parts, matching the CDB rule\'s Tools-sum fallback', () => {
    // CDB: ProjectileSpeed's AggregateByPriority rule is "Ammo first, then Skill, then Tools
    // (sum)". Every ProjectileSpeed value in the real CDB (Single/8-Tube Missile Launcher, Small
    // Gun Turret, Gun Turret) is defined at the weapon-item ("Tools") tier only -- no
    // ShipAmmunition item and no skill's own base attributes ever define one -- so the
    // higher-priority tiers never have a value to contribute, and the cascade always falls
    // through to its Tools-sum fallback, same as a plain linear sum.
    const totals = computeShipTotals({ 'weapon__missile-launcher': 2, 'weapon__gun-turret': 1 })
    expect(totals.raw.projectileSpeed).toBe(1.5) // 0.5*2 + 0.5*1, not maxed or overridden
  })
})

describe('power usage breakdown by category', () => {
  it('splits Engine baseline draw and Boost draw into their own buckets, previously omitted from Usage entirely', () => {
    const totals = computeShipTotals({ 'engine__ion-thruster': 2 })
    expect(totals.powerUsageEngines).toBe(80) // 40 * 2, was never counted at all before this fix
    expect(totals.powerUsageBoost).toBe(120) // 60 * 2, was never counted at all before this fix
  })

  it('Boost draw sums across both Engine and Booster categories, since both can contribute it', () => {
    const totals = computeShipTotals({ 'engine__ion-thruster': 1, 'booster__mini-booster': 3 })
    expect(totals.powerUsageBoost).toBe(60 + 25 * 3) // 60 + 75 = 135
  })

  it('splits the shared powerUsage stat key by category into Mining Lasers, Shields, and every other module', () => {
    const totals = computeShipTotals({ 'mining-laser__basic-laser': 2, 'radar__weak-detector': 1, 'shield__basic-shield': 1 })
    expect(totals.powerUsageMiningLasers).toBe(200) // 100 * 2, Mining Laser category only
    expect(totals.powerUsageShields).toBe(15) // the shield's own baseline draw, reported next to its regen draw
    expect(totals.powerUsageOtherModules).toBe(20) // 20 (Radar) -- everything left sharing the same key
    expect(totals.raw.powerUsage).toBe(235) // the unsplit raw sum, for reference -- 200 + 15 + 20
  })

  it('itemises Other Modules for the breakdown panel, excluding the two categories with their own cards', () => {
    const totals = computeShipTotals({ 'mining-laser__basic-laser': 2, 'radar__weak-detector': 1, 'shield__basic-shield': 1 })
    expect(totals.powerUsageOtherModulesBreakdown.map((r) => [r.category, r.qty, r.powerUsage])).toEqual([['Radar', 1, 20]])
  })

  it('tracks Shield Regen draw as its own bucket, previously omitted from Usage entirely', () => {
    const totals = computeShipTotals({ 'shield__basic-shield': 2 })
    expect(totals.powerUsageShieldRegen).toBe(70) // 35 * 2, was never counted at all before this fix
  })

  it('Engines and Boosters gate the total independently, and neither moves the all-systems figure', () => {
    const build = {
      'engine__ion-thruster': 1,
      'booster__mini-booster': 1,
      'mining-laser__basic-laser': 1,
      'radar__weak-detector': 1,
      'shield__basic-shield': 1
    }
    // Engines 40, Boost 60+25=85, Shield Regen 35, powerUsage 100+20+15=135.
    const ALWAYS = 35 + 135
    const parked = computeShipTotals(build) // both off is the default
    const running = computeShipTotals(build, {}, {}, {}, 'temperate', undefined, true, false)
    const boosting = computeShipTotals(build, {}, {}, {}, 'temperate', undefined, true, true)

    expect(parked.powerUsage).toBe(ALWAYS)
    expect(running.powerUsage).toBe(ALWAYS + 40) // engines only -- boosters are a separate switch
    expect(boosting.powerUsage).toBe(ALWAYS + 40 + 85)

    // The all-systems figure is what the build rule uses, so it must not move
    // with any of these.
    for (const t of [parked, running, boosting]) expect(t.powerUsageAllSystems).toBe(295)
    // Nor do the per-bucket cards: they always report what each *would* draw.
    for (const t of [parked, running, boosting]) {
      expect(t.powerUsageEngines).toBe(40)
      expect(t.powerUsageBoost).toBe(85)
    }
  })

  it('reports battery runtime from the production-vs-usage balance, and null when production keeps up', () => {
    // basic-laser draws 100; with no generator at all the batteries carry it.
    const draining = computeShipTotals({ 'mining-laser__basic-laser': 1, 'battery__big-cell': 1 })
    expect(draining.batteryRuntimeSeconds).toBeCloseTo(10000 / 100, 9)

    const idle = computeShipTotals({ 'battery__big-cell': 1 })
    expect(idle.batteryRuntimeSeconds).toBeNull() // nothing drawing -- never empties

    // A generator that covers the draw means the batteries never empty either.
    const covered = computeShipTotals({ 'mining-laser__basic-laser': 1, 'battery__big-cell': 1, 'power-generator__fusion-generator': 10 })
    expect(covered.batteryRuntimeSeconds).toBeNull() // 150 produced vs 100 drawn
  })
})

describe('battery stats aggregate three different ways, none of them a plain sum', () => {
  it('Max Charge Speed is an attenuated sum -- a slower cell counts less unless it holds most of the pack', () => {
    const totals = computeShipTotals({ 'battery__big-cell': 1, 'battery__small-cell': 1 })
    expect(totals.powerStorage).toBe(10100)
    // 1000 * (1000/1000)^(1 - 10000/10100)  +  500 * (500/1000)^(1 - 100/10100)
    const expected = 1000 * Math.pow(1, 1 - 10000 / 10100) + 500 * Math.pow(0.5, 1 - 100 / 10100)
    expect(totals.batteryChargeSpeed).toBeCloseTo(expected, 9)
    // Well short of the naive 1500 sum: the small cell is nearly fully
    // attenuated because it holds under 1% of the pack's charge.
    expect(totals.batteryChargeSpeed).toBeLessThan(1500)
    expect(totals.batteryChargeSpeed).toBeCloseTo(1251.72, 2)
  })

  it('a cell that IS the whole pack keeps its full rating, however slow it is', () => {
    // The exponent is 1 - (this cell's own storage / the pack's total), so a
    // lone cell has an exponent of 0 and no attenuation at all -- there is
    // nothing faster for it to be measured against.
    const alone = computeShipTotals({ 'battery__small-cell': 1 })
    expect(alone.batteryChargeSpeed).toBeCloseTo(500, 9)

    // Put a battery 100x its size beside it and its contribution nearly
    // halves, to the bare speed ratio.
    const beside = computeShipTotals({ 'battery__big-cell': 1, 'battery__small-cell': 1 })
    expect(beside.batteryChargeSpeed - 1000).toBeCloseTo(251.72, 2)

    // And it is each cell's *own* share that counts, not its type's: adding
    // more small cells grows the pack, shrinking every individual share, so
    // each one is attenuated slightly harder rather than less.
    const many = computeShipTotals({ 'battery__big-cell': 1, 'battery__small-cell': 10 })
    expect((many.batteryChargeSpeed - 1000) / 10).toBeLessThan(beside.batteryChargeSpeed - 1000)
  })

  it('Theoretical Efficiency weights by chargeSpeed x storage; Self-Discharge weights by storage alone', () => {
    const totals = computeShipTotals({ 'battery__big-cell': 1, 'battery__small-cell': 1 })
    // Summing these would give 1.7 ("170% efficient") and 0.0081.
    expect(totals.batteryEfficiency!).toBeCloseTo((1000 * 10000 * 0.7 + 500 * 100 * 1) / (1000 * 10000 + 500 * 100), 12)
    expect(totals.batterySelfDischarge!).toBeCloseTo((10000 * 0.0001 + 100 * 0.008) / 10100, 12)

    // The two weightings are genuinely different: storage-only weighting of
    // the same pack gives a measurably different efficiency, which is the
    // distinction a single real-world observation couldn't resolve.
    const storageOnly = (10000 * 0.7 + 100 * 1) / 10100
    expect(totals.batteryEfficiency!).not.toBeCloseTo(storageOnly, 4)
  })

  it("reproduces the game's own reading for a real ship's battery pack", () => {
    // 4x BESS Module (1000 MA, 80,000 MAs after Battery Patch: Overload III,
    // 70%, 0.0001/s) and 2x Flywheel Battery (500 MA, 500 MAs, 100%,
    // 0.008/s). The game displays 4500.54 MA, 70% and 0.01%/s; a plain sum of
    // the charge speeds would have said 5000.
    const real = aggregateBatteries([
      { qty: 4, storage: 80000, chargeSpeed: 1000, efficiency: 0.7, selfDischarge: 0.0001 },
      { qty: 2, storage: 500, chargeSpeed: 500, efficiency: 1, selfDischarge: 0.008 }
    ])
    expect(real.chargeSpeed).toBeCloseTo(4500.54, 2)
    expect(real.efficiency! * 100).toBeCloseTo(70.047, 3) // displays as 70%
    expect(real.selfDischarge! * 100).toBeCloseTo(0.0125, 4) // displays as 0.01%/s
  })

  it('a ship with no batteries reports no battery characteristics at all, rather than a misleading zero', () => {
    const totals = computeShipTotals({ 'mining-laser__basic-laser': 1 })
    expect(totals.batteryEfficiency).toBeNull()
    expect(totals.batterySelfDischarge).toBeNull()
    expect(totals.batteryChargeSpeed).toBe(0)
  })

  it('a pack of cells that cannot be charged at all is handled, not divided by zero', () => {
    // The Paradoxical Battery really does have a Max Charge Speed of 0, so
    // there is no fastest cell to measure the others against.
    const oddball = aggregateBatteries([{ qty: 2, storage: 2000, chargeSpeed: 0, efficiency: 1, selfDischarge: 0.002 }])
    expect(oddball.chargeSpeed).toBe(0)
    expect(oddball.efficiency!).toBeCloseTo(1, 12) // falls back to capacity weighting
    expect(oddball.selfDischarge!).toBeCloseTo(0.002, 12)
  })
})

describe('whole-system group toggles', () => {
  it('switches off a category with no in-game active skill, dropping its output but keeping it installed', () => {
    const on = computeShipTotals({ 'power-generator__fusion-generator': 4 })
    const off = computeShipTotals({ 'power-generator__fusion-generator': 4 }, {}, {}, { 'power-generator__fusion-generator': false })
    expect(on.powerGenerationGenerators).toBe(60)
    expect(off.powerGenerationGenerators).toBe(0)
    // Still bolted to the ship: its System Requirements draw doesn't go away
    // just because it isn't producing.
    expect(off.systemRequirements).toBe(on.systemRequirements)
  })

  it('switching production off does not make the ship report as unbuildable -- the build rule is about what is fitted', () => {
    const off = computeShipTotals({ 'power-generator__fusion-generator': 4 }, {}, {}, { 'power-generator__fusion-generator': false })
    expect(off.powerGenerationInstalled).toBe(60) // still fitted, just idle
    expect(off.validityIssues.map((i) => i.id)).not.toContain('power-production')

    // A ship with genuinely no generator or panel still fails the rule.
    const none = computeShipTotals({ 'mining-laser__basic-laser': 1 })
    expect(none.powerGenerationInstalled).toBe(0)
    expect(none.validityIssues.map((i) => i.id)).toContain('power-production')
  })
})

describe('dual-mode items default to the non-combat mode', () => {
  it('defaults to modes.mining when no override is given -- matches a real player-confirmed in-game reading (90 power, 900 heat), not modes.attack', () => {
    const totals = computeShipTotals({ 'mining-laser__dual-mode-laser': 1 })
    expect(totals.raw.powerUsage).toBe(90)
    expect(totals.raw.activeHeatGeneration).toBe(900)
    expect(totals.raw.miningTier).toBe(2) // only present in modes.mining -- a side benefit of this default
    expect(totals.raw.structuralDamage).toBeUndefined() // modes.attack-only stat, absent by default
  })

  it('an explicit modeOverrides entry switches a part key to modes.attack', () => {
    const totals = computeShipTotals({ 'mining-laser__dual-mode-laser': 1 }, {}, { 'mining-laser__dual-mode-laser': 'attack' })
    expect(totals.raw.powerUsage).toBe(250)
    expect(totals.raw.activeHeatGeneration).toBe(1350)
    expect(totals.raw.structuralDamage).toBe(100)
    expect(totals.raw.miningTier).toBeUndefined() // modes.mining-only stat, absent once switched to attack
  })

  it('scales by qty like any other stat, in whichever mode is selected', () => {
    const totals = computeShipTotals({ 'mining-laser__dual-mode-laser': 3 }, {}, { 'mining-laser__dual-mode-laser': 'attack' })
    expect(totals.raw.powerUsage).toBe(750) // 250 * 3
  })
})

describe('Heat Generated includes both passive and active-tool sources', () => {
  it('sums heatGeneration (passive heaters) and activeHeatGeneration (activated tools, e.g. a mining laser) into one total -- previously only the first was ever counted', () => {
    const totals = computeShipTotals({ 'heat-module__cold-heater': 1, 'mining-laser__dual-mode-laser': 1 })
    expect(totals.raw.heatGeneration).toBe(50)
    expect(totals.raw.activeHeatGeneration).toBe(900) // modes.mining default
    expect(totals.heatGeneration).toBe(950) // 50 + 900, was previously just 50
  })

  it('netHeat also accounts for activeHeatGeneration, not just the passive source', () => {
    const totals = computeShipTotals({ 'heat-module__cold-heater': 1, 'mining-laser__dual-mode-laser': 1 })
    expect(totals.netHeat).toBe(940) // (50 + 900) - 10 dissipation
  })
})

describe('Power Generator/Cockpit heat is ActiveHeatGeneration in the CDB, not a gated auto-heater', () => {
  // Root-cause correction: a user-reported build (8 Small Fuel Generators, 0
  // heatDissipation, Temperate) showed Heat Generated rising but every rate
  // staying at 0/Never. The real game's own CDB export (checked directly)
  // shows Small/Large Fuel Generator, LR Nitrogenerator, and "Anvil" Cockpit
  // all carry their heat under `ActiveHeatGeneration` inside a skill
  // (FuelGenerator/Nitrogenerator/OnBoardSmelter), the same mechanism mining
  // lasers already use -- NOT the flat, gated `HeatGeneration` attribute
  // Heat Module's dedicated heaters (Boiler/Electric Heater) carry. The fix
  // was retagging shipParts.json to match the CDB, not a new sim term --
  // this generator fixture already uses `activeHeatGeneration` (see its
  // definition above), so it flows through the existing, already-tested
  // Term B (activeToolHeat) pathway with no shipLogic.ts/shipFormulas.ts
  // changes needed.
  it('raw.activeHeatGeneration sums Power Generator + Cockpit + Mining Laser heat together, separate from Heat Module’s raw.heatGeneration', () => {
    const totals = computeShipTotals({
      'heat-module__cold-heater': 1,
      'power-generator__test-generator': 2,
      'cockpit__test-cockpit': 1
    })
    expect(totals.raw.heatGeneration).toBe(50) // Heat Module only
    expect(totals.raw.activeHeatGeneration).toBe(1200 * 2 + 1000) // generator + cockpit
  })

  it('a Power Generator alone, with no dissipation, actually overheats a Temperate ship at rest -- reproduces the user-reported bug (heat generated rising while every rate stayed at 0)', () => {
    // Real symptom: 8 Small Fuel Generators, 0 heatDissipation, Temperate.
    // Before this fix, shipParts.json mistagged the generator's heat as the
    // flat `heatGeneration` auto-heater attribute, which per the confirmed
    // bytecode trace only ever fires in the control term's warming branch --
    // never engaged here, since Temperate's equilibrium coincides with the
    // simulation's neutral starting point. Retagging to `activeHeatGeneration`
    // routes it through Term B instead, which has no such gap.
    const totals = computeShipTotals({ 'steel-4x3x1': 1, 'power-generator__test-generator': 8 }, {}, {}, {}, 'temperate')
    expect(totals.heatChangePerSecond).toBeGreaterThan(0)
    expect(totals.timeToOverheatSeconds).not.toBeNull()
  })

  it('a Heat Module alone, under the same conditions, still never overheats the ship -- the gated auto-heater behavior is correct and unchanged for its own category', () => {
    const totals = computeShipTotals({ 'steel-4x3x1': 1, 'heat-module__cold-heater': 20 }, {}, {}, {}, 'temperate')
    expect(totals.heatChangePerSecond).toBe(0)
    expect(totals.timeToOverheatSeconds).toBeNull()
  })
})

describe('active/inactive toggle for hasActiveSkill parts', () => {
  it('defaults to active with no override -- full stats count, same as before this feature existed', () => {
    const totals = computeShipTotals({ 'mining-laser__basic-laser': 1 })
    expect(totals.raw.powerUsage).toBe(100)
    expect(totals.raw.miningTier).toBe(2)
    expect(totals.raw.systemRequirements).toBe(50)
  })

  it('switched inactive: power draw and situational bonus stats drop out, but ALWAYS_ON_STATS (System Requirements) still counts', () => {
    const totals = computeShipTotals({ 'mining-laser__basic-laser': 1 }, {}, {}, { 'mining-laser__basic-laser': false })
    expect(totals.raw.powerUsage).toBeUndefined()
    expect(totals.raw.miningTier).toBeUndefined()
    expect(totals.raw.systemRequirements).toBe(50) // still installed, still draws its System Requirement budget
  })

  it('an inactive part still contributes toward Usage (Mining Lasers) as exactly 0, not by omission', () => {
    const totals = computeShipTotals({ 'mining-laser__basic-laser': 1 }, {}, {}, { 'mining-laser__basic-laser': false })
    expect(totals.powerUsageMiningLasers).toBe(0)
  })

  it('a flat patch effect does not "introduce from zero" a stat stripped by inactivity, matching "do not apply their bonuses"', () => {
    // laser__laser-patch-mining-tier-ii is a flat +4 miningTier effect. If applied naively
    // after stripping, it would wrongly set miningTier=4 on an inactive laser from nothing.
    const totals = computeShipTotals(
      { 'mining-laser__basic-laser': 1 },
      { 'mining-laser__basic-laser': [{ qty: 1, patchKeys: ['laser__laser-patch-mining-tier-ii'] }] },
      {},
      { 'mining-laser__basic-laser': false }
    )
    expect(totals.raw.miningTier).toBeUndefined()
  })

  it('scales by qty like any other stat while active, and stays fully stripped while inactive regardless of qty', () => {
    const active = computeShipTotals({ 'mining-laser__basic-laser': 3 })
    expect(active.raw.powerUsage).toBe(300)

    const inactive = computeShipTotals({ 'mining-laser__basic-laser': 3 }, {}, {}, { 'mining-laser__basic-laser': false })
    expect(inactive.raw.powerUsage).toBeUndefined()
    expect(inactive.raw.systemRequirements).toBe(150) // 50 * 3, still always-on
  })

  it('an activeOverrides entry for a part without hasActiveSkill is simply ignored -- full stats still count', () => {
    // engine__cart-pusher has no hasActiveSkill flag at all; a stray activeOverrides
    // entry for it (e.g. stale/corrupt persisted data) must not silently zero it out.
    const totals = computeShipTotals({ 'engine__cart-pusher': 1 }, {}, {}, { 'engine__cart-pusher': false })
    expect(totals.raw.force).toBe(300)
    expect(totals.raw.thrust).toBe(50)
  })
})

describe('multi-engine stacking end-to-end', () => {
  it('attenuates a second identical engine to 80% of rated thrust when computing Speed', () => {
    const oneEngine = computeShipTotals({ 'steel-4x3x1': 1, 'engine__cart-pusher': 1 })
    const twoEngines = computeShipTotals({ 'steel-4x3x1': 1, 'engine__cart-pusher': 2 })
    // raw.thrust sums linearly (100 vs 50) but Speed must NOT double 1:1 because of attenuation
    expect(twoEngines.raw.thrust).toBe(100)
    expect(twoEngines.maxSpeed).toBeGreaterThan(oneEngine.maxSpeed)
    expect(twoEngines.maxSpeed).toBeLessThan(oneEngine.maxSpeed * 2)
  })
})

describe('engine slots and the minimum-integrity rule', () => {
  it('counts Boosters alongside Engines, since the rule is "every thruster bolts to the hull"', () => {
    const totals = computeShipTotals({ 'engine__ion-thruster': 2, 'booster__mini-booster': 3, 'mining-laser__basic-laser': 1 })
    expect(totals.engineSlotsUsed).toBe(5) // 2 engines + 3 boosters; the laser is neither
  })

  it('sizes engine capacity off hull pieces, the same supply module slots use', () => {
    const totals = computeShipTotals({ 'steel-4x3x1': 4, 'engine__ion-thruster': 1 })
    expect(totals.engineSlotCapacity).toBe(totals.moduleSlotCapacity)
    expect(totals.engineSlotCapacity).toBe(4)
    // Engines do not eat module slots -- they must not compete with Batteries
    // and FTL drives for the slots the game really does ration.
    expect(totals.moduleSlotsUsed).toBe(0)
  })

  it("flags a build under the game's 20% integrity floor as unbuildable", () => {
    // Steel 4x3x1 is weight 20 / frame 40, so integrity falls as pieces are
    // added: 2 - 0.0028*(20n)^2/(40n) = 2 - 0.028n. That crosses under 20% at
    // n = 65 (64 still reads 20.8%).
    const fine = computeShipTotals({ 'steel-4x3x1': 10 })
    expect(fine.integrityPercent).toBeGreaterThan(20)
    expect(fine.validityIssues.map((i) => i.id)).not.toContain('min-integrity')

    const tooHeavy = computeShipTotals({ 'steel-4x3x1': 65 })
    expect(tooHeavy.integrityPercent).toBeLessThan(20)
    expect(tooHeavy.validityIssues.map((i) => i.id)).toContain('min-integrity')
  })

  it('says nothing about integrity for a build with no Frame at all', () => {
    // 0 frame reads as 0% integrity, but "this ship has no hull" is better
    // described by the slot and power rules than by an integrity complaint.
    const frameless = computeShipTotals({ 'mining-laser__basic-laser': 1 })
    expect(frameless.integrityPercent).toBe(0)
    expect(frameless.validityIssues.map((i) => i.id)).not.toContain('min-integrity')
  })
})
