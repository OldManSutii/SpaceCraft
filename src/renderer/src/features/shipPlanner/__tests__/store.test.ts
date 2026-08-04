import { beforeEach, describe, expect, it } from 'vitest'
import { useShipPlannerStore, clampAllocations, freshState, reconcileBuildOrder } from '../store'
import { DEFAULT_DUAL_MODE } from '../shipLogic'
import { shipEnvironmentPresetTempC } from '../shipFormulas'

describe('clampAllocations', () => {
  it('passes allocations through unchanged when their total fits', () => {
    const allocations = [{ qty: 3, patchKeys: ['a'] }, { qty: 4, patchKeys: ['b'] }]
    expect(clampAllocations(allocations, 10)).toEqual(allocations)
  })

  it('truncates from the end when the total exceeds the cap', () => {
    const allocations = [{ qty: 3, patchKeys: ['a'] }, { qty: 4, patchKeys: ['b'] }, { qty: 5, patchKeys: ['c'] }]
    // cap 6: first two fit fully (3+4=7 already over, so second is trimmed to 3), third dropped
    expect(clampAllocations(allocations, 6)).toEqual([{ qty: 3, patchKeys: ['a'] }, { qty: 3, patchKeys: ['b'] }])
  })

  it('drops every allocation when the cap is 0', () => {
    expect(clampAllocations([{ qty: 3, patchKeys: ['a'] }], 0)).toEqual([])
  })

  it('is a no-op on an empty allocation list', () => {
    expect(clampAllocations([], 10)).toEqual([])
  })
})

describe('useShipPlannerStore patch allocations', () => {
  function activePartKey(): string {
    return 'test-part-key'
  }

  it('setPartPatchAllocations replaces the allocation list wholesale for a part key', () => {
    const store = useShipPlannerStore.getState()
    const key = activePartKey()
    store.setPartQty(key, 10)
    store.setPartPatchAllocations(key, [{ qty: 4, patchKeys: ['patch-a'] }])
    expect(useShipPlannerStore.getState().activeBuild().patches?.[key]).toEqual([{ qty: 4, patchKeys: ['patch-a'] }])

    useShipPlannerStore.getState().setPartPatchAllocations(key, [{ qty: 2, patchKeys: ['patch-b'] }, { qty: 3, patchKeys: [] }])
    expect(useShipPlannerStore.getState().activeBuild().patches?.[key]).toEqual([
      { qty: 2, patchKeys: ['patch-b'] },
      { qty: 3, patchKeys: [] }
    ])

    useShipPlannerStore.getState().setPartQty(key, 0) // cleanup
  })

  it('setPartPatchAllocations with an empty array clears the entry entirely', () => {
    const store = useShipPlannerStore.getState()
    const key = activePartKey()
    store.setPartQty(key, 5)
    store.setPartPatchAllocations(key, [{ qty: 5, patchKeys: ['patch-a'] }])
    useShipPlannerStore.getState().setPartPatchAllocations(key, [])
    expect(useShipPlannerStore.getState().activeBuild().patches?.[key]).toBeUndefined()

    useShipPlannerStore.getState().setPartQty(key, 0) // cleanup
  })

  it('shrinking a part\'s qty clamps its allocations to fit the new total', () => {
    const store = useShipPlannerStore.getState()
    const key = activePartKey()
    store.setPartQty(key, 10)
    store.setPartPatchAllocations(key, [{ qty: 6, patchKeys: ['patch-a'] }, { qty: 4, patchKeys: ['patch-b'] }])

    useShipPlannerStore.getState().setPartQty(key, 7) // shrink below the allocated total (10)
    expect(useShipPlannerStore.getState().activeBuild().patches?.[key]).toEqual([
      { qty: 6, patchKeys: ['patch-a'] },
      { qty: 1, patchKeys: ['patch-b'] }
    ])

    useShipPlannerStore.getState().setPartQty(key, 0) // cleanup
  })

  it('zeroing a part\'s qty removes its allocations entirely, not just clamps to 0', () => {
    const store = useShipPlannerStore.getState()
    const key = activePartKey()
    store.setPartQty(key, 5)
    store.setPartPatchAllocations(key, [{ qty: 5, patchKeys: ['patch-a'] }])

    useShipPlannerStore.getState().setPartQty(key, 0)
    expect(useShipPlannerStore.getState().activeBuild().patches?.[key]).toBeUndefined()
  })

  it('growing a part\'s qty leaves existing allocations untouched (more unallocated headroom, not auto-assigned)', () => {
    const store = useShipPlannerStore.getState()
    const key = activePartKey()
    store.setPartQty(key, 5)
    store.setPartPatchAllocations(key, [{ qty: 3, patchKeys: ['patch-a'] }])

    useShipPlannerStore.getState().setPartQty(key, 10)
    expect(useShipPlannerStore.getState().activeBuild().patches?.[key]).toEqual([{ qty: 3, patchKeys: ['patch-a'] }])

    useShipPlannerStore.getState().setPartQty(key, 0) // cleanup
  })
})

describe('useShipPlannerStore setPartMode', () => {
  function activePartKey(): string {
    return 'test-part-key'
  }

  it('sets an override for a non-default mode', () => {
    const store = useShipPlannerStore.getState()
    const key = activePartKey()
    store.setPartQty(key, 1)
    store.setPartMode(key, 'attack')
    expect(useShipPlannerStore.getState().activeBuild().modeOverrides?.[key]).toBe('attack')

    useShipPlannerStore.getState().setPartQty(key, 0) // cleanup
  })

  it('setting the default mode removes the override entirely, matching the absent-key-means-default convention', () => {
    const store = useShipPlannerStore.getState()
    const key = activePartKey()
    store.setPartQty(key, 1)
    store.setPartMode(key, 'attack')
    useShipPlannerStore.getState().setPartMode(key, DEFAULT_DUAL_MODE)
    expect(useShipPlannerStore.getState().activeBuild().modeOverrides?.[key]).toBeUndefined()

    useShipPlannerStore.getState().setPartQty(key, 0) // cleanup
  })

  it('zeroing a part\'s qty removes its mode override entirely', () => {
    const store = useShipPlannerStore.getState()
    const key = activePartKey()
    store.setPartQty(key, 1)
    store.setPartMode(key, 'attack')
    useShipPlannerStore.getState().setPartQty(key, 0)
    expect(useShipPlannerStore.getState().activeBuild().modeOverrides?.[key]).toBeUndefined()
  })

  it('clearBuild resets modeOverrides along with parts/patches', () => {
    const store = useShipPlannerStore.getState()
    const key = activePartKey()
    store.setPartQty(key, 1)
    store.setPartMode(key, 'attack')
    useShipPlannerStore.getState().clearBuild()
    expect(useShipPlannerStore.getState().activeBuild().modeOverrides).toEqual({})

    useShipPlannerStore.getState().setPartQty(key, 0) // cleanup, in case clearBuild's shape ever changes
  })
})

describe('useShipPlannerStore setPartActive', () => {
  function activePartKey(): string {
    return 'test-part-key'
  }

  it('sets an override for inactive (false)', () => {
    const store = useShipPlannerStore.getState()
    const key = activePartKey()
    store.setPartQty(key, 1)
    store.setPartActive(key, false)
    expect(useShipPlannerStore.getState().activeBuild().activeOverrides?.[key]).toBe(false)

    useShipPlannerStore.getState().setPartQty(key, 0) // cleanup
  })

  it('setting active (true, the default) removes the override entirely, matching the absent-key-means-default convention', () => {
    const store = useShipPlannerStore.getState()
    const key = activePartKey()
    store.setPartQty(key, 1)
    store.setPartActive(key, false)
    useShipPlannerStore.getState().setPartActive(key, true)
    expect(useShipPlannerStore.getState().activeBuild().activeOverrides?.[key]).toBeUndefined()

    useShipPlannerStore.getState().setPartQty(key, 0) // cleanup
  })

  it('zeroing a part\'s qty removes its active override entirely', () => {
    const store = useShipPlannerStore.getState()
    const key = activePartKey()
    store.setPartQty(key, 1)
    store.setPartActive(key, false)
    useShipPlannerStore.getState().setPartQty(key, 0)
    expect(useShipPlannerStore.getState().activeBuild().activeOverrides?.[key]).toBeUndefined()
  })

  it('clearBuild resets activeOverrides along with parts/patches/modeOverrides', () => {
    const store = useShipPlannerStore.getState()
    const key = activePartKey()
    store.setPartQty(key, 1)
    store.setPartActive(key, false)
    useShipPlannerStore.getState().clearBuild()
    expect(useShipPlannerStore.getState().activeBuild().activeOverrides).toEqual({})

    useShipPlannerStore.getState().setPartQty(key, 0) // cleanup, in case clearBuild's shape ever changes
  })
})

describe('useShipPlannerStore setPartLocked', () => {
  function activePartKey(): string {
    return 'test-part-key'
  }

  it('sets a locked override (true)', () => {
    const store = useShipPlannerStore.getState()
    const key = activePartKey()
    store.setPartQty(key, 1)
    store.setPartLocked(key, true)
    expect(useShipPlannerStore.getState().activeBuild().lockedParts?.[key]).toBe(true)

    useShipPlannerStore.getState().setPartQty(key, 0) // cleanup
  })

  it('setting unlocked (false, the default) removes the override entirely, matching the absent-key-means-default convention', () => {
    const store = useShipPlannerStore.getState()
    const key = activePartKey()
    store.setPartQty(key, 1)
    store.setPartLocked(key, true)
    useShipPlannerStore.getState().setPartLocked(key, false)
    expect(useShipPlannerStore.getState().activeBuild().lockedParts?.[key]).toBeUndefined()

    useShipPlannerStore.getState().setPartQty(key, 0) // cleanup
  })

  it('zeroing a part\'s qty removes its lock override entirely', () => {
    const store = useShipPlannerStore.getState()
    const key = activePartKey()
    store.setPartQty(key, 1)
    store.setPartLocked(key, true)
    useShipPlannerStore.getState().setPartQty(key, 0)
    expect(useShipPlannerStore.getState().activeBuild().lockedParts?.[key]).toBeUndefined()
  })

  it('clearBuild resets lockedParts along with parts/patches/modeOverrides/activeOverrides', () => {
    const store = useShipPlannerStore.getState()
    const key = activePartKey()
    store.setPartQty(key, 1)
    store.setPartLocked(key, true)
    useShipPlannerStore.getState().clearBuild()
    expect(useShipPlannerStore.getState().activeBuild().lockedParts).toEqual({})

    useShipPlannerStore.getState().setPartQty(key, 0) // cleanup, in case clearBuild's shape ever changes
  })
})

describe('useShipPlannerStore setEnvironment', () => {
  it('sets the active build\'s environment', () => {
    useShipPlannerStore.getState().setEnvironment('hot')
    expect(useShipPlannerStore.getState().activeBuild().environment).toBe('hot')

    useShipPlannerStore.getState().setEnvironment('temperate') // cleanup back to default
  })

  it('importBuildData carries an imported environment through', () => {
    useShipPlannerStore.getState().importBuildData({ parts: { 'test-part-key': 1 }, environment: 'veryHot' })
    expect(useShipPlannerStore.getState().activeBuild().environment).toBe('veryHot')

    useShipPlannerStore.getState().setPartQty('test-part-key', 0) // cleanup
    useShipPlannerStore.getState().setEnvironment('temperate')
  })

  it('picking an environment is a preset: it jumps the temperature to that band\'s worst case, and Space clears it', () => {
    useShipPlannerStore.getState().setEnvironment('veryHot')
    expect(useShipPlannerStore.getState().activeBuild().environmentTempC).toBe(shipEnvironmentPresetTempC('veryHot'))

    // Typing an exact reading over the preset sticks -- the preset is a
    // starting point, not a lock.
    useShipPlannerStore.getState().setEnvironmentTempC(351)
    expect(useShipPlannerStore.getState().activeBuild().environmentTempC).toBe(351)

    // Space has no external temperature at all, so there is nothing to keep.
    useShipPlannerStore.getState().setEnvironment('space')
    expect(useShipPlannerStore.getState().activeBuild().environmentTempC).toBeUndefined()

    useShipPlannerStore.getState().setEnvironment('temperate') // cleanup back to default
    useShipPlannerStore.getState().setEnvironmentTempC(undefined)
  })
})

describe('useShipPlannerStore setInMotion', () => {
  it('stores only the non-default in-motion case, matching the absent-means-default convention', () => {
    expect(useShipPlannerStore.getState().activeBuild().inMotion).toBeUndefined()

    useShipPlannerStore.getState().setInMotion(true)
    expect(useShipPlannerStore.getState().activeBuild().inMotion).toBe(true)

    useShipPlannerStore.getState().setInMotion(false)
    expect(useShipPlannerStore.getState().activeBuild()).not.toHaveProperty('inMotion')
  })

  it('boosters need the engines: switching them on starts the engines, and stopping the engines stops them', () => {
    const store = (): ReturnType<typeof useShipPlannerStore.getState> => useShipPlannerStore.getState()

    store().setBoosting(true)
    expect(store().activeBuild().boosting).toBe(true)
    expect(store().activeBuild().inMotion).toBe(true) // pulled on by the dependency

    store().setInMotion(false)
    expect(store().activeBuild()).not.toHaveProperty('inMotion')
    expect(store().activeBuild()).not.toHaveProperty('boosting') // can't fire with the engines off

    // The dependency is one-directional -- engines run fine on their own.
    store().setInMotion(true)
    expect(store().activeBuild().inMotion).toBe(true)
    expect(store().activeBuild()).not.toHaveProperty('boosting')

    store().setInMotion(false) // cleanup
  })

  it('importBuildData carries an imported temperature override and in-motion flag through', () => {
    useShipPlannerStore.getState().importBuildData({ parts: { 'test-part-key': 1 }, environment: 'veryHot', environmentTempC: 351, inMotion: true })
    const build = useShipPlannerStore.getState().activeBuild()
    expect(build.environmentTempC).toBe(351)
    expect(build.inMotion).toBe(true)

    useShipPlannerStore.getState().setPartQty('test-part-key', 0) // cleanup
    useShipPlannerStore.getState().setEnvironment('temperate')
    useShipPlannerStore.getState().setEnvironmentTempC(undefined)
    useShipPlannerStore.getState().setInMotion(false)
  })
})

describe('useShipPlannerStore applyAutoFillParts', () => {
  it('adds, changes, and removes only the keys that actually differ, reusing setPartQty\'s own cleanup', () => {
    const store = useShipPlannerStore.getState()
    store.setPartQty('key-a', 3)
    store.setPartQty('key-b', 5)
    store.setPartPatchAllocations('key-b', [{ qty: 5, patchKeys: ['patch-a'] }])

    useShipPlannerStore.getState().applyAutoFillParts({ 'key-a': 3, 'key-b': 2, 'key-c': 4 })

    const build = useShipPlannerStore.getState().activeBuild()
    expect(build.parts).toEqual({ 'key-a': 3, 'key-b': 2, 'key-c': 4 })
    // key-b's qty shrank from 5 to 2 -- its over-committed patch allocation should have
    // been clamped down by the same setPartQty path a manual edit would go through.
    expect(build.patches?.['key-b']).toEqual([{ qty: 2, patchKeys: ['patch-a'] }])

    useShipPlannerStore.getState().applyAutoFillParts({}) // cleanup: drop everything back to 0
  })

  it('is a no-op for keys whose quantity is unchanged', () => {
    const store = useShipPlannerStore.getState()
    store.setPartQty('key-a', 3)
    store.setPartLocked('key-a', true)

    useShipPlannerStore.getState().applyAutoFillParts({ 'key-a': 3 })

    // Locked override survives -- applyAutoFillParts never called setPartQty for this
    // key at all since before/after quantities matched.
    expect(useShipPlannerStore.getState().activeBuild().lockedParts?.['key-a']).toBe(true)

    useShipPlannerStore.getState().setPartLocked('key-a', false)
    useShipPlannerStore.getState().applyAutoFillParts({}) // cleanup
  })
})

describe('useShipPlannerStore importBuildData', () => {
  it('overwrites name/parts/patches on the active build, keeping its own id', () => {
    const before = useShipPlannerStore.getState().activeBuild()
    useShipPlannerStore.getState().importBuildData({
      name: 'Imported Ship',
      parts: { 'hull__steel-4x3x1': 1 },
      patches: { 'hull__steel-4x3x1': [{ qty: 1, patchKeys: ['patch-a'] }] }
    })
    const after = useShipPlannerStore.getState().activeBuild()
    expect(after.id).toBe(before.id)
    expect(after.name).toBe('Imported Ship')
    expect(after.parts).toEqual({ 'hull__steel-4x3x1': 1 })
    expect(after.patches).toEqual({ 'hull__steel-4x3x1': [{ qty: 1, patchKeys: ['patch-a'] }] })

    useShipPlannerStore.getState().clearBuild() // cleanup
    useShipPlannerStore.getState().renameBuild(before.name)
  })

  it('keeps the current name when the imported data omits one', () => {
    const before = useShipPlannerStore.getState().activeBuild()
    useShipPlannerStore.getState().importBuildData({ parts: { 'test-part-key': 2 } })
    expect(useShipPlannerStore.getState().activeBuild().name).toBe(before.name)

    useShipPlannerStore.getState().setPartQty('test-part-key', 0) // cleanup
  })

  it('normalizes an old-shape (flat string[]) patches entry the same way a persisted build would migrate', () => {
    useShipPlannerStore.getState().importBuildData({
      parts: { 'test-part-key': 4 },
      patches: { 'test-part-key': ['patch-a', 'patch-b'] } as never
    })
    expect(useShipPlannerStore.getState().activeBuild().patches).toEqual({
      'test-part-key': [{ qty: 4, patchKeys: ['patch-a', 'patch-b'] }]
    })

    useShipPlannerStore.getState().setPartQty('test-part-key', 0) // cleanup
  })

  it('clamps an imported allocation total that exceeds its own part qty', () => {
    useShipPlannerStore.getState().importBuildData({
      parts: { 'test-part-key': 2 },
      patches: { 'test-part-key': [{ qty: 5, patchKeys: ['patch-a'] }] }
    })
    expect(useShipPlannerStore.getState().activeBuild().patches?.['test-part-key']).toEqual([
      { qty: 2, patchKeys: ['patch-a'] }
    ])

    useShipPlannerStore.getState().setPartQty('test-part-key', 0) // cleanup
  })

  it('restores modeOverrides for a part key that is actually placed', () => {
    useShipPlannerStore.getState().importBuildData({
      parts: { 'test-part-key': 1 },
      modeOverrides: { 'test-part-key': 'attack' }
    })
    expect(useShipPlannerStore.getState().activeBuild().modeOverrides).toEqual({ 'test-part-key': 'attack' })

    useShipPlannerStore.getState().setPartQty('test-part-key', 0) // cleanup
  })

  it('drops a modeOverrides entry for a part key not actually placed, same hygiene as patches', () => {
    useShipPlannerStore.getState().importBuildData({
      parts: { 'test-part-key': 1 },
      modeOverrides: { 'test-part-key': 'attack', 'some-other-key': 'attack' }
    })
    expect(useShipPlannerStore.getState().activeBuild().modeOverrides).toEqual({ 'test-part-key': 'attack' })

    useShipPlannerStore.getState().setPartQty('test-part-key', 0) // cleanup
  })

  it('restores activeOverrides for a part key that is actually placed', () => {
    useShipPlannerStore.getState().importBuildData({
      parts: { 'test-part-key': 1 },
      activeOverrides: { 'test-part-key': false }
    })
    expect(useShipPlannerStore.getState().activeBuild().activeOverrides).toEqual({ 'test-part-key': false })

    useShipPlannerStore.getState().setPartQty('test-part-key', 0) // cleanup
  })

  it('drops an activeOverrides entry for a part key not actually placed, same hygiene as modeOverrides', () => {
    useShipPlannerStore.getState().importBuildData({
      parts: { 'test-part-key': 1 },
      activeOverrides: { 'test-part-key': false, 'some-other-key': false }
    })
    expect(useShipPlannerStore.getState().activeBuild().activeOverrides).toEqual({ 'test-part-key': false })

    useShipPlannerStore.getState().setPartQty('test-part-key', 0) // cleanup
  })
})

describe('build ordering, duplication and reorder', () => {
  beforeEach(() => useShipPlannerStore.setState(freshState()))

  it('starts with the one build in the order', () => {
    const st = useShipPlannerStore.getState()
    expect(st.buildOrder).toEqual([st.activeBuildId])
  })

  it('appends a new build to the end of the order', () => {
    const first = useShipPlannerStore.getState().activeBuildId
    useShipPlannerStore.getState().createBuild('Second')
    const st = useShipPlannerStore.getState()
    expect(st.buildOrder).toEqual([first, st.activeBuildId])
  })

  it('copies the active build, deeply, under a new name', () => {
    useShipPlannerStore.getState().setPartQty('hull__steel-4x3x1', 3)
    const sourceId = useShipPlannerStore.getState().activeBuildId
    useShipPlannerStore.getState().duplicateBuild('Copy')

    const st = useShipPlannerStore.getState()
    const copy = st.builds[st.activeBuildId]
    expect(st.activeBuildId).not.toBe(sourceId)
    expect(copy.name).toBe('Copy')
    expect(copy.parts).toEqual({ 'hull__steel-4x3x1': 3 })

    // Deep, not shared: editing the copy must not touch the original.
    useShipPlannerStore.getState().setPartQty('hull__steel-4x3x1', 9)
    expect(useShipPlannerStore.getState().builds[sourceId].parts['hull__steel-4x3x1']).toBe(3)
  })

  it('inserts the duplicate straight after its source, not at the end', () => {
    const first = useShipPlannerStore.getState().activeBuildId
    useShipPlannerStore.getState().createBuild('Last')
    const last = useShipPlannerStore.getState().activeBuildId
    useShipPlannerStore.getState().switchBuild(first)
    useShipPlannerStore.getState().duplicateBuild('Copy of first')

    const st = useShipPlannerStore.getState()
    expect(st.buildOrder).toEqual([first, st.activeBuildId, last])
  })

  it('reorders, and ignores an out-of-range or no-op move', () => {
    const first = useShipPlannerStore.getState().activeBuildId
    useShipPlannerStore.getState().createBuild('Second')
    const second = useShipPlannerStore.getState().activeBuildId

    useShipPlannerStore.getState().moveBuildOrder(1, 0)
    expect(useShipPlannerStore.getState().buildOrder).toEqual([second, first])

    for (const [from, to] of [[0, 0], [-1, 0], [0, 5]]) {
      useShipPlannerStore.getState().moveBuildOrder(from, to)
      expect(useShipPlannerStore.getState().buildOrder).toEqual([second, first])
    }
  })

  it('drops a deleted build from the order', () => {
    const first = useShipPlannerStore.getState().activeBuildId
    useShipPlannerStore.getState().createBuild('Second')
    useShipPlannerStore.getState().deleteBuild()
    expect(useShipPlannerStore.getState().buildOrder).toEqual([first])
  })
})

describe('reconcileBuildOrder', () => {
  const builds = { a: {}, b: {}, c: {} } as never

  it('keeps the saved order', () => {
    expect(reconcileBuildOrder(['c', 'a', 'b'], builds)).toEqual(['c', 'a', 'b'])
  })
  it('appends builds the saved order never mentioned -- the pre-ordering migration', () => {
    expect(reconcileBuildOrder(undefined, builds)).toEqual(['a', 'b', 'c'])
    expect(reconcileBuildOrder(['c'], builds)).toEqual(['c', 'a', 'b'])
  })
  it('drops ids for builds that no longer exist', () => {
    expect(reconcileBuildOrder(['a', 'gone', 'b', 'c'], builds)).toEqual(['a', 'b', 'c'])
  })
  it('never repeats an id, even if the saved order did', () => {
    expect(reconcileBuildOrder(['a', 'a', 'b'], builds)).toEqual(['a', 'b', 'c'])
  })
})
