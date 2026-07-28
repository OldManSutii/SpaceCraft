import { describe, expect, it } from 'vitest'
import { dropOnlyPatches, patchSource } from '../patchAvailability'
import { PATCHES, PATCHES_BY_KEY } from '../data'

// Reads the real catalog, same convention as patchLogic.test.ts: the whole
// job of this module is to classify the real data correctly.
describe('patchSource', () => {
  it('splits the catalog into exactly the three expected groups', () => {
    const counts = { blueprint: 0, drop: 0, unimplemented: 0 }
    for (const p of PATCHES) counts[patchSource(p)]++
    expect(counts).toEqual({ blueprint: 37, drop: 10, unimplemented: 15 })
  })

  it('treats a patch with no items.json entry as unimplemented, not a drop', () => {
    // The 15 Weapon/Shield patches are for combat, which the game has not
    // shipped, and the player has never seen one drop.
    const precision = PATCHES.find((p) => p.itemName === 'Weapon Patch: Precision III')
    expect(precision).toBeDefined()
    expect(patchSource(precision!)).toBe('unimplemented')
  })

  it('keeps Shield Patch: Tough craftable -- "no crafting entry" isolates the 15 without name matching', () => {
    // Tough is a Shield patch too, but it has real recipes, so the split
    // catches it correctly rather than sweeping the whole family.
    const tough = PATCHES.find((p) => p.itemName === 'Shield Patch: Tough II')
    expect(tough).toBeDefined()
    expect(patchSource(tough!)).toBe('blueprint')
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
  it('lists the 10 drop patches and excludes the unimplemented combat ones', () => {
    expect(dropOnlyPatches().length).toBe(10)
    expect(dropOnlyPatches().every((p) => patchSource(p) === 'drop')).toBe(true)
  })
  it('has no duplicate keys', () => {
    expect(new Set(dropOnlyPatches().map((p) => p.key)).size).toBe(dropOnlyPatches().length)
  })
})
