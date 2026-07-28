import { beforeEach, describe, expect, it } from 'vitest'
import { usePatchLoadoutStore } from '../patchLoadoutStore'
import { defaultAllocationsFor } from '../patchLogic'
import { useBlueprintOwnershipStore } from '../../craftingCalculator/blueprintStore'

// BESS Module has 3 patch slots; Battery Module has 1. Both accept the
// System and Battery families, so they exercise the slot cap and the
// one-per-family rule against the real catalog.
const BESS = 'battery__bess-module'
const BATTERY_MODULE = 'battery__battery-module'
const SYS_I = 'system__module-patch-system-i'
const SYS_III = 'system__module-patch-system-iii'
const BAT_I = 'battery__battery-patch-overload-i'

describe('usePatchLoadoutStore', () => {
  beforeEach(() => usePatchLoadoutStore.setState({ loadout: {} }))

  it('records a default and reads it back', () => {
    usePatchLoadoutStore.getState().setPatch(BESS, SYS_III, true)
    expect(usePatchLoadoutStore.getState().patchesFor(BESS)).toEqual([SYS_III])
  })

  it('applies the one-per-family rule, same as the manual panel', () => {
    const { setPatch } = usePatchLoadoutStore.getState()
    setPatch(BESS, SYS_I, true)
    setPatch(BESS, SYS_III, true)
    expect(usePatchLoadoutStore.getState().patchesFor(BESS)).toEqual([SYS_III])
  })

  it('respects the part\'s own slot count', () => {
    // Battery Module has exactly 1 slot, so a second family cannot fit.
    const { setPatch } = usePatchLoadoutStore.getState()
    setPatch(BATTERY_MODULE, SYS_III, true)
    setPatch(BATTERY_MODULE, BAT_I, true)
    expect(usePatchLoadoutStore.getState().patchesFor(BATTERY_MODULE)).toEqual([SYS_III])
  })

  it('drops the key entirely when the last patch is removed, rather than keeping an empty array', () => {
    const { setPatch } = usePatchLoadoutStore.getState()
    setPatch(BESS, SYS_III, true)
    setPatch(BESS, SYS_III, false)
    expect(usePatchLoadoutStore.getState().loadout).toEqual({})
  })

  it('clears one part without touching the others', () => {
    const { setPatch, clearPart } = usePatchLoadoutStore.getState()
    setPatch(BESS, SYS_III, true)
    setPatch(BATTERY_MODULE, BAT_I, true)
    clearPart(BESS)
    expect(usePatchLoadoutStore.getState().loadout).toEqual({ [BATTERY_MODULE]: [BAT_I] })
  })

  it('has no defaults at all until the player sets one', () => {
    expect(usePatchLoadoutStore.getState().loadout).toEqual({})
    expect(usePatchLoadoutStore.getState().patchesFor(BESS)).toEqual([])
  })
})

describe('defaultAllocationsFor -- applying a loadout to a manually equipped part', () => {
  const DEFAULTS = [SYS_III]

  it('fits the default patches when a part is first placed', () => {
    expect(defaultAllocationsFor(3, 0, DEFAULTS, undefined)).toEqual([{ qty: 3, patchKeys: [SYS_III] }])
  })

  it('extends an untouched default when the quantity grows', () => {
    const existing = [{ qty: 2, patchKeys: [SYS_III] }]
    expect(defaultAllocationsFor(5, 2, DEFAULTS, existing)).toEqual([{ qty: 5, patchKeys: [SYS_III] }])
  })

  it('never overwrites a hand-edited loadout', () => {
    // The player swapped to a different patch: growing the part must not
    // silently put the default back.
    expect(defaultAllocationsFor(5, 2, DEFAULTS, [{ qty: 2, patchKeys: [SYS_I] }])).toBeNull()
  })

  it('leaves a part the player deliberately unpatched alone', () => {
    expect(defaultAllocationsFor(5, 2, DEFAULTS, [{ qty: 2, patchKeys: [] }])).toBeNull()
  })

  it('leaves a custom split alone', () => {
    const split = [{ qty: 1, patchKeys: [SYS_III] }, { qty: 1, patchKeys: [SYS_I] }]
    expect(defaultAllocationsFor(4, 2, DEFAULTS, split)).toBeNull()
  })

  it('does nothing when the quantity shrinks, leaving the existing clamp to handle it', () => {
    expect(defaultAllocationsFor(1, 5, DEFAULTS, [{ qty: 5, patchKeys: [SYS_III] }])).toBeNull()
  })

  it('does nothing when no default is set for the part', () => {
    expect(defaultAllocationsFor(3, 0, [], undefined)).toBeNull()
  })

  it('drops a default patch the player no longer has available', () => {
    // A loadout is a standing preference, so it can outlive the ownership
    // that made it selectable -- filtered at apply time, not just pick time.
    useBlueprintOwnershipStore.getState().setDropPatchOwned(SYS_III, false)
    expect(defaultAllocationsFor(3, 0, DEFAULTS, undefined)).toBeNull()
    useBlueprintOwnershipStore.getState().setDropPatchOwned(SYS_III, true)
    expect(defaultAllocationsFor(3, 0, DEFAULTS, undefined)).toEqual([{ qty: 3, patchKeys: [SYS_III] }])
  })
})
