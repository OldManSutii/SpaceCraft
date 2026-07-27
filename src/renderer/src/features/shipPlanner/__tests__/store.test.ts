import { describe, expect, it } from 'vitest'
import { useShipPlannerStore, clampAllocations } from '../store'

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
