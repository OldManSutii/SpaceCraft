import { describe, expect, it } from 'vitest'
import { patchSlotsForKey, compatiblePatchesForKey, dedupePatchFamilies, familyMateOf, withPatchAssigned } from '../patchLogic'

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

  it('excludes Weapon patches, which are for combat the game has not shipped', () => {
    // These were previously included: they have real RAW_INFO cost data, so
    // the "no cost data" gate didn't catch them. They are now classified
    // 'unimplemented' (no items.json entry at all) and dropped, since there
    // is nothing for the player to decide about them yet. See patchSource().
    const patches = compatiblePatchesForKey('weapon__small-gun-turret')
    expect(patches.some((p) => p.family === 'Weapon')).toBe(false)
  })

  it('still offers Shield Patch: Tough, which is craftable, on a shield', () => {
    // Guards against the exclusion being drawn by family name rather than by
    // "has no crafting entry" -- Tough is a Shield patch with real recipes.
    const patches = compatiblePatchesForKey('shield__reactive-shield')
    expect(patches.some((p) => p.itemName.startsWith('Shield Patch: Tough'))).toBe(true)
    expect(patches.some((p) => p.itemName.startsWith('Shield Patch: Fast'))).toBe(false)
  })

  it('sorts each family by name then tier — a family with several distinct patch names (Laser) keeps each name\'s own tiers together rather than interleaving by tier alone', () => {
    const patches = compatiblePatchesForKey('mining-laser__simple-mining-laser').filter((p) => p.family === 'Laser')
    const names = patches.map((p) => p.itemName.replace(/ I{1,3}$/, ''))
    expect(names).toEqual([...new Set(names)].flatMap((n) => names.filter((x) => x === n)))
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

const SYS_I = 'system__module-patch-system-i'
const SYS_II = 'system__module-patch-system-ii'
const SYS_III = 'system__module-patch-system-iii'
const BAT_I = 'battery__battery-patch-overload-i'
const BAT_II = 'battery__battery-patch-overload-ii'

describe('withPatchAssigned -- one patch per family, however many slots', () => {
  it('replaces a family-mate rather than stacking with it', () => {
    // The reported rule: equipping System III means no other System patch.
    // Previously all three could be ticked on a 3-slot module for triple the
    // effect, which the game cannot produce.
    expect(withPatchAssigned([SYS_I], SYS_III, 3)).toEqual([SYS_III])
    expect(withPatchAssigned([SYS_I, SYS_II], SYS_III, 3)).toEqual([SYS_III])
  })

  it('keeps other families untouched while swapping within one', () => {
    expect(withPatchAssigned([BAT_I, SYS_I], SYS_III, 3)).toEqual([BAT_I, SYS_III])
  })

  it('adds a new family when there is a free slot', () => {
    expect(withPatchAssigned([SYS_III], BAT_I, 3)).toEqual([SYS_III, BAT_I])
  })

  it('refuses a new family once slots are full', () => {
    const full = [SYS_III, BAT_I]
    expect(withPatchAssigned(full, 'laser__laser-patch-mining-power-i', 2)).toEqual(full)
  })

  it('still allows a same-family swap at full slots, since it is size-neutral', () => {
    expect(withPatchAssigned([SYS_I, BAT_I], SYS_III, 2)).toEqual([BAT_I, SYS_III])
  })

  it('ignores an unknown patch key rather than corrupting the loadout', () => {
    expect(withPatchAssigned([SYS_I], 'no-such-patch', 3)).toEqual([SYS_I])
  })
})

describe('familyMateOf', () => {
  it('names the patch a selection would replace', () => {
    expect(familyMateOf([SYS_I, BAT_I], SYS_III)).toBe(SYS_I)
  })
  it('is undefined when the family is free, or when the patch is the one already fitted', () => {
    expect(familyMateOf([BAT_I], SYS_III)).toBeUndefined()
    expect(familyMateOf([SYS_III], SYS_III)).toBeUndefined()
  })
  it('does not treat a second patch of another family as a mate', () => {
    expect(familyMateOf([BAT_I, BAT_II], SYS_III)).toBeUndefined()
  })
})

describe('dedupePatchFamilies -- repairing builds saved before the rule existed', () => {
  it('keeps one patch per family, first occurrence wins', () => {
    expect(dedupePatchFamilies([SYS_I, SYS_II, SYS_III])).toEqual([SYS_I])
    expect(dedupePatchFamilies([SYS_III, BAT_I, SYS_I])).toEqual([SYS_III, BAT_I])
  })
  it('leaves an already-legal loadout untouched', () => {
    expect(dedupePatchFamilies([SYS_III, BAT_I])).toEqual([SYS_III, BAT_I])
    expect(dedupePatchFamilies([])).toEqual([])
  })
  it('keeps a key the catalog does not know, rather than destroying it', () => {
    // Importing a build saved against a newer catalog must not silently lose
    // its patches. An unknown key has no family to collide on and contributes
    // no stats, so keeping it costs nothing.
    expect(dedupePatchFamilies([SYS_III, 'patch-from-a-newer-catalog'])).toEqual([SYS_III, 'patch-from-a-newer-catalog'])
  })
})
