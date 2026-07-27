import { describe, expect, it } from 'vitest'
import { patchSlotsForKey, compatiblePatchesForKey } from '../patchLogic'

// Exercises the real data files directly (shipParts.json/patches.json), unlike
// shipLogic.test.ts's synthetic fixtures — this module's whole job is to read
// the real, baked patchFamilies/patchSlots tags correctly, so a fixture would
// just be re-testing the fixture instead of the real catalog.
describe('patchSlotsForKey', () => {
  it('reads the real PatchSlots stat for a known patch-slotted part', () => {
    expect(patchSlotsForKey('battery__bess-module')).toBe(3)
  })
  it('is 0 for a part with no PatchSlots stat at all', () => {
    expect(patchSlotsForKey('cockpit__anvil-cockpit')).toBe(0)
  })
  it('is 0 for an unknown key', () => {
    expect(patchSlotsForKey('nonexistent-key')).toBe(0)
  })
})

describe('compatiblePatchesForKey', () => {
  it('returns only patches from families the part is tagged with', () => {
    const patches = compatiblePatchesForKey('battery__bess-module') // families: System, Battery
    expect(patches.length).toBeGreaterThan(0)
    for (const p of patches) expect(['System', 'Battery']).toContain(p.family)
  })

  it('includes the FTLEngine family for a real FTL Engine', () => {
    const patches = compatiblePatchesForKey('ftl-module__ftl-engine-eco')
    expect(patches.some((p) => p.family === 'FTLEngine')).toBe(true)
  })

  it('is empty for a part with no patchFamilies at all', () => {
    expect(compatiblePatchesForKey('cockpit__anvil-cockpit')).toEqual([])
  })

  it('is empty for an unknown key', () => {
    expect(compatiblePatchesForKey('nonexistent-key')).toEqual([])
  })

  it('excludes Weapon patches, which currently have no crafting-cost data', () => {
    const patches = compatiblePatchesForKey('weapon__small-gun-turret')
    expect(patches.some((p) => p.family === 'Weapon')).toBe(false)
  })

  it('sorts each family in tier order', () => {
    const patches = compatiblePatchesForKey('power-generator__isotopic-generator').filter((p) => p.family === 'Generator')
    expect(patches.map((p) => p.tier)).toEqual([...patches.map((p) => p.tier)].sort((a, b) => a - b))
  })

  it('includes the Laser family for a real Mining Laser', () => {
    const patches = compatiblePatchesForKey('mining-laser__simple-mining-laser')
    expect(patches.some((p) => p.family === 'Laser')).toBe(true)
  })

  it('is empty for a Mining Laser with no PatchSlots at all (Crude Mining Laser)', () => {
    expect(compatiblePatchesForKey('mining-laser__crude-mining-laser')).toEqual([])
  })

  it('includes PowerEfficiency for a dual-mode Missile Launcher, gated on the powerUsage stat carried in its modes rather than its top-level stats', () => {
    const patches = compatiblePatchesForKey('weapon__8-tube-missile-launcher')
    expect(patches.some((p) => p.family === 'PowerEfficiency')).toBe(true)
  })
})
