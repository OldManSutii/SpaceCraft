import { describe, expect, it } from 'vitest'
import { dropOnlyPatches, patchSource } from '../patchAvailability'
import { PATCHES, PATCHES_BY_KEY } from '../data'

// Reads the real catalog, same convention as patchLogic.test.ts: the whole
// job of this module is to classify the real data correctly.
describe('patchSource', () => {
  it('splits the catalog into exactly the two expected groups', () => {
    const drop = PATCHES.filter((p) => patchSource(p) === 'drop')
    const blueprint = PATCHES.filter((p) => patchSource(p) === 'blueprint')
    expect(blueprint.length + drop.length).toBe(PATCHES.length)
    expect(blueprint.length).toBe(37)
    expect(drop.length).toBe(25)
  })

  it('treats a patch with no items.json entry as a drop', () => {
    // Every Weapon and Shield patch: non-craftable, present only in
    // rawInfo.json, each carrying a CDB lootLevel.
    const precision = PATCHES.find((p) => p.itemName === 'Weapon Patch: Precision III')
    expect(precision).toBeDefined()
    expect(patchSource(precision!)).toBe('drop')
  })

  it('treats a patch whose every recipe is flagged unobtainable as a drop', () => {
    // Module Patch: System III is unlockType 1 (refinements #28) -- it has a
    // recipe row, but no route to it, and it is one of the two confirmed in
    // the legendary survival-lair loot table.
    expect(patchSource(PATCHES_BY_KEY['system__module-patch-system-iii'])).toBe('drop')
  })

  it('treats an ordinary craftable patch as blueprint-gated', () => {
    expect(patchSource(PATCHES_BY_KEY['system__module-patch-system-i'])).toBe('blueprint')
  })
})

describe('dropOnlyPatches()', () => {
  it('lists every drop patch and nothing else', () => {
    expect(dropOnlyPatches().length).toBe(25)
    expect(dropOnlyPatches().every((p) => patchSource(p) === 'drop')).toBe(true)
  })
  it('has no duplicate keys', () => {
    expect(new Set(dropOnlyPatches().map((p) => p.key)).size).toBe(dropOnlyPatches().length)
  })
})
