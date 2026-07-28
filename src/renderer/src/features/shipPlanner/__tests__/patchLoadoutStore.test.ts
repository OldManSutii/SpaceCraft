import { beforeEach, describe, expect, it } from 'vitest'
import { usePatchLoadoutStore } from '../patchLoadoutStore'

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
