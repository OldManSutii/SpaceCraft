import { describe, expect, it } from 'vitest'
import { patchSlotsForKey, compatiblePatchesForKey, dedupePatchGroups, conflictingPatchFor, withPatchAssigned } from '../patchLogic'
import { computeShipTotals } from '../shipLogic'
import { PATCHES } from '../data'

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

  // The CDB's own compatibility rule for Heat Absorber patches (checked
  // directly against the game's data.cdb.json) is "carries BoosterHeatGeneration,
  // OR carries ActiveHeatGeneration under any skill" -- every Power Generator
  // and Mining Laser in this catalog satisfies the second clause, but
  // patchFamilies never had "HeatAbsorber" tagged on any of them (only
  // LR "Speedster" Booster, via the first clause). Fixed by adding it to
  // every part that qualifies and has real PatchSlots (Anvil Cockpit and
  // several Engines also carry ActiveHeatGeneration/BoosterHeatGeneration but
  // have 0 PatchSlots in the CDB, so they're correctly left untagged --
  // there's nowhere to fit the patch regardless of family). The Cooling
  // Laser is the one Mining Laser exception: it already reduces heat rather
  // than generating it, and the game itself rejects Heat Absorber there --
  // player-confirmed, not derivable from the CDB rule above.
  it('includes HeatAbsorber for every Power Generator that has real heat output', () => {
    for (const key of ['power-generator__small-fuel-generator', 'power-generator__large-fuel-generator', 'power-generator__lr-nitrogenerator']) {
      const patches = compatiblePatchesForKey(key)
      expect(patches.some((p) => p.family === 'HeatAbsorber')).toBe(true)
    }
  })

  it('includes HeatAbsorber for every Mining Laser except the Cooling Laser', () => {
    for (const key of [
      'mining-laser__simple-mining-laser',
      'mining-laser__overclocked-mining-laser',
      'mining-laser__hi-pi-laser',
      'mining-laser__overclocked-hi-pi-laser',
      'mining-laser__giant-laser',
      'mining-laser__overclocked-giant-laser'
    ]) {
      const patches = compatiblePatchesForKey(key)
      expect(patches.some((p) => p.family === 'HeatAbsorber')).toBe(true)
    }
  })

  it('excludes HeatAbsorber for the Cooling Laser, which already cools instead of heating', () => {
    const patches = compatiblePatchesForKey('mining-laser__cooling-laser')
    expect(patches.some((p) => p.family === 'HeatAbsorber')).toBe(false)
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

// Real keys from two families that hold several *distinct* patches each --
// the case the family/group conflation got wrong.
const CHARTED_III = 'ftlengine__ftl-patch-charted-skies-iii'
const EDGE_II = 'ftlengine__ftl-patch-edge-explorer-ii'
const OUTPUT_III = 'laser__laser-patch-increased-output-iii'
const MINING_TIER_II = 'laser__laser-patch-mining-tier-ii'
const LAST_YIELD_I = 'laser__laser-patch-last-yield-i'

describe('patch exclusivity is per named patch, not per compatibility family', () => {
  it('lets different FTL patches coexist -- the reported bug', () => {
    // Charted Skies III used to make every other FTL patch show "replaces",
    // and selecting one wiped it, because FTLEngine is one family holding 4
    // distinct patches.
    expect(conflictingPatchFor([CHARTED_III], EDGE_II)).toBeUndefined()
    expect(withPatchAssigned([CHARTED_III], EDGE_II, 3)).toEqual([CHARTED_III, EDGE_II])
  })

  it('lets Increased Output III and Mining Tier II share a Hi-Pi Laser -- the reported example', () => {
    expect(conflictingPatchFor([OUTPUT_III], MINING_TIER_II)).toBeUndefined()
    expect(withPatchAssigned([OUTPUT_III], MINING_TIER_II, 3)).toEqual([OUTPUT_III, MINING_TIER_II])
  })

  it('still excludes another tier of the same named patch', () => {
    const charted_i = PATCHES.find((p) => p.itemName === 'FTL Patch: Charted Skies I')
    expect(charted_i).toBeDefined()
    expect(conflictingPatchFor([CHARTED_III], charted_i!.key)).toBe(CHARTED_III)
    expect(withPatchAssigned([CHARTED_III], charted_i!.key, 3)).toEqual([charted_i!.key])
  })

  it('fills a 3-slot laser with three distinct patches', () => {
    let keys: string[] = []
    for (const k of [OUTPUT_III, MINING_TIER_II, LAST_YIELD_I]) keys = withPatchAssigned(keys, k, 3)
    expect(keys).toEqual([OUTPUT_III, MINING_TIER_II, LAST_YIELD_I])
  })

  it('has more groups than families, which is the whole distinction', () => {
    expect(new Set(PATCHES.map((p) => p.group)).size).toBe(22)
    expect(new Set(PATCHES.map((p) => p.family)).size).toBe(11)
  })
})

describe('withPatchAssigned -- one tier per named patch, however many slots', () => {
  it('replaces a family-mate rather than stacking with it', () => {
    // The reported rule: equipping System III means no other System patch.
    // Previously all three could be ticked on a 3-slot module for triple the
    // effect, which the game cannot produce.
    expect(withPatchAssigned([SYS_I], SYS_III, 3)).toEqual([SYS_III])
    expect(withPatchAssigned([SYS_I, SYS_II], SYS_III, 3)).toEqual([SYS_III])
  })

  it('keeps other groups untouched while swapping within one', () => {
    expect(withPatchAssigned([BAT_I, SYS_I], SYS_III, 3)).toEqual([BAT_I, SYS_III])
  })

  it('adds a new group when there is a free slot', () => {
    expect(withPatchAssigned([SYS_III], BAT_I, 3)).toEqual([SYS_III, BAT_I])
  })

  it('refuses a new group once slots are full', () => {
    const full = [SYS_III, BAT_I]
    expect(withPatchAssigned(full, 'laser__laser-patch-mining-power-i', 2)).toEqual(full)
  })

  it('still allows a same-group swap at full slots, since it is size-neutral', () => {
    expect(withPatchAssigned([SYS_I, BAT_I], SYS_III, 2)).toEqual([BAT_I, SYS_III])
  })

  it('ignores an unknown patch key rather than corrupting the loadout', () => {
    expect(withPatchAssigned([SYS_I], 'no-such-patch', 3)).toEqual([SYS_I])
  })
})

describe('conflictingPatchFor', () => {
  it('names the patch a selection would replace', () => {
    expect(conflictingPatchFor([SYS_I, BAT_I], SYS_III)).toBe(SYS_I)
  })
  it('is undefined when the family is free, or when the patch is the one already fitted', () => {
    expect(conflictingPatchFor([BAT_I], SYS_III)).toBeUndefined()
    expect(conflictingPatchFor([SYS_III], SYS_III)).toBeUndefined()
  })
  it('does not treat a second patch of another family as a mate', () => {
    expect(conflictingPatchFor([BAT_I, BAT_II], SYS_III)).toBeUndefined()
  })
})

describe('dedupePatchGroups -- repairing builds saved before the rule existed', () => {
  it('keeps one patch per group, first occurrence wins', () => {
    expect(dedupePatchGroups([SYS_I, SYS_II, SYS_III])).toEqual([SYS_I])
    expect(dedupePatchGroups([SYS_III, BAT_I, SYS_I])).toEqual([SYS_III, BAT_I])
  })
  it('leaves an already-legal loadout untouched', () => {
    expect(dedupePatchGroups([SYS_III, BAT_I])).toEqual([SYS_III, BAT_I])
    expect(dedupePatchGroups([])).toEqual([])
  })
  it('keeps a key the catalog does not know, rather than destroying it', () => {
    // Importing a build saved against a newer catalog must not silently lose
    // its patches. An unknown key has no family to collide on and contributes
    // no stats, so keeping it costs nothing.
    expect(dedupePatchGroups([SYS_III, 'patch-from-a-newer-catalog'])).toEqual([SYS_III, 'patch-from-a-newer-catalog'])
  })
})

describe('Heat Absorber actually reduces heat, not just System Efficiency-adjacent stats', () => {
  // Regression test for a real bug: patches.json's three Heat Absorber tiers
  // had a `statKey: null` effect where `activeHeatGeneration` belonged --
  // the game's own data.cdb.json shows three real effects (a display-only
  // "FakeAll..." mirror plus the two that actually apply: BoosterHeatGeneration
  // and ActiveHeatGeneration under any skill), but this catalog only ever
  // mapped BoosterHeatGeneration, so the panel reported "-60%" while nothing
  // in the sim moved. Exercises the real catalog end to end, not a synthetic
  // fixture, since the whole point is confirming the shipped data is right.
  it('Heat Absorber III cuts a Small Fuel Generator\'s activeHeatGeneration by 60%', () => {
    const bare = computeShipTotals({ 'power-generator__small-fuel-generator': 1 })
    const patched = computeShipTotals(
      { 'power-generator__small-fuel-generator': 1 },
      { 'power-generator__small-fuel-generator': [{ qty: 1, patchKeys: ['heatabsorber__module-patch-heat-absorber-iii'] }] }
    )
    expect(bare.raw.activeHeatGeneration).toBe(1200)
    expect(patched.raw.activeHeatGeneration).toBe(480) // 1200 * (1 - 0.6)
  })

  it('is offered on every Power Generator/Mining Laser it applies to, tiers I-III all reducing activeHeatGeneration', () => {
    for (const [key, tier, factor] of [
      ['heatabsorber__module-patch-heat-absorber-i', 'I', 0.85],
      ['heatabsorber__module-patch-heat-absorber-ii', 'II', 0.7],
      ['heatabsorber__module-patch-heat-absorber-iii', 'III', 0.4]
    ] as const) {
      const totals = computeShipTotals(
        { 'mining-laser__simple-mining-laser': 1 },
        { 'mining-laser__simple-mining-laser': [{ qty: 1, patchKeys: [key] }] }
      )
      expect(totals.raw.activeHeatGeneration, `tier ${tier}`).toBeCloseTo(900 * factor, 6)
    }
  })
})
