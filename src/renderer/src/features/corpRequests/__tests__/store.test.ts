import { beforeEach, describe, expect, it } from 'vitest'
import { useCorpRequestsStore } from '../store'
import { REQUESTS } from '../data'

// The store's persist middleware auto-hydrates once, asynchronously, the
// moment this module is first imported (racing against this file's own
// setup). Awaiting persist.rehydrate() here forces a fresh hydration cycle
// and waits for it, which zustand guarantees supersedes any older in-flight
// one — so by the time we override state below, there's no pending
// hydration left that could clobber our fixture.
beforeEach(async () => {
  await useCorpRequestsStore.persist.rehydrate()
  useCorpRequestsStore.setState({
    state: {
      deadline: Date.now() + 1000,
      delivered: {},
      active: {},
      location: {},
      uiCollapsed: {},
      customRequests: [],
      removedRequests: [],
      requestOverrides: {}
    },
    hydrated: true,
    flashMessage: ''
  })
})

describe('getDelivered', () => {
  it('clamps to [0, needed] and floors fractional values', () => {
    useCorpRequestsStore.getState().setDelivered('x', 150)
    expect(useCorpRequestsStore.getState().getDelivered('x', 100)).toBe(100)

    useCorpRequestsStore.getState().setDelivered('y', -5)
    expect(useCorpRequestsStore.getState().getDelivered('y', 100)).toBe(0)

    useCorpRequestsStore.getState().setDelivered('z', 12.9)
    expect(useCorpRequestsStore.getState().getDelivered('z', 100)).toBe(12)
  })

  it('defaults to 0 for an item with no recorded delivery', () => {
    expect(useCorpRequestsStore.getState().getDelivered('never-touched', 100)).toBe(0)
  })
})

describe('requestStatus', () => {
  const req = {
    id: 'test-req',
    title: 'Test',
    color: 'red',
    active: true,
    locations: ['helicon'],
    items: [
      { id: 'a', name: 'A', needed: 10 },
      { id: 'b', name: 'B', needed: 10 }
    ]
  }

  it('is "open" when nothing has been delivered', () => {
    expect(useCorpRequestsStore.getState().requestStatus(req)).toBe('open')
  })

  it('is "partial" once any item has partial progress', () => {
    useCorpRequestsStore.getState().setDelivered('a', 5)
    expect(useCorpRequestsStore.getState().requestStatus(req)).toBe('partial')
  })

  it('is "full" only once every item meets its quota', () => {
    useCorpRequestsStore.getState().setDelivered('a', 10)
    useCorpRequestsStore.getState().setDelivered('b', 9)
    expect(useCorpRequestsStore.getState().requestStatus(req)).toBe('partial')

    useCorpRequestsStore.getState().setDelivered('b', 10)
    expect(useCorpRequestsStore.getState().requestStatus(req)).toBe('full')
  })
})

describe('importRequests', () => {
  const brandNewReq = {
    id: 'imp-brand-new',
    title: 'Brand New Request',
    color: 'var(--teal)',
    active: true,
    locations: ['helicon'],
    items: [{ id: 'imp-brand-new-item', name: 'Some Widget', needed: 42 }]
  }

  it('adds a genuinely new request, active in the chosen location', () => {
    const result = useCorpRequestsStore.getState().importRequests([brandNewReq], 'helicon')
    expect(result.added.map((r) => r.id)).toEqual(['imp-brand-new'])
    expect(result.merged).toEqual([])
    expect(result.skipped).toEqual([])

    const s = useCorpRequestsStore.getState()
    expect(s.state.customRequests.some((r) => r.id === 'imp-brand-new')).toBe(true)
    expect(s.isActive('imp-brand-new')).toBe(true)
    expect(s.getLocations('imp-brand-new')).toEqual(['helicon'])
  })

  it('skips a request that already matches a bundled request already active in that location', () => {
    // Mirrors the real 'mechbatteries' bundled request exactly (repeatable/level/items) —
    // signature-matches it regardless of title/id/color, per requestSignature's contract.
    const draft = {
      id: 'whatever-id',
      title: 'Some Other Title For The Same Thing',
      color: 'red',
      active: true,
      locations: ['helicon'],
      level: 2,
      rewards: { currency: 14657, tokens: 60, xp: 26 },
      items: [
        { id: 'x1', name: 'Flywheel Battery', needed: 50 },
        { id: 'x2', name: 'Motor', needed: 300 },
        { id: 'x3', name: 'Concrete', needed: 1000 }
      ]
    }
    const result = useCorpRequestsStore.getState().importRequests([draft], 'helicon')
    expect(result.added).toEqual([])
    expect(result.merged).toEqual([])
    expect(result.skipped.map((r) => r.id)).toEqual(['mechbatteries'])
    expect(useCorpRequestsStore.getState().state.customRequests).toEqual([])
  })

  it('merges into an existing request\'s locations instead of creating a duplicate row, when the match is for a new location', () => {
    const draft = {
      id: 'whatever-id-2',
      title: 'Mechanical Batteries But Elsewhere',
      color: 'red',
      active: true,
      locations: ['nemea'],
      level: 2,
      rewards: { currency: 14657, tokens: 60, xp: 26 },
      items: [
        { id: 'y1', name: 'Flywheel Battery', needed: 50 },
        { id: 'y2', name: 'Motor', needed: 300 },
        { id: 'y3', name: 'Concrete', needed: 1000 }
      ]
    }
    const result = useCorpRequestsStore.getState().importRequests([draft], 'nemea')
    expect(result.added).toEqual([])
    expect(result.merged).toEqual([{ req: expect.objectContaining({ id: 'mechbatteries' }), location: 'nemea' }])
    expect(result.skipped).toEqual([])
    expect(useCorpRequestsStore.getState().state.customRequests).toEqual([])
    expect(useCorpRequestsStore.getState().getLocations('mechbatteries')).toEqual(
      expect.arrayContaining(['helicon', 'nemea'])
    )
  })

  it('recognizes a previously-imported custom request as a duplicate on a later import', () => {
    useCorpRequestsStore.getState().importRequests([brandNewReq], 'helicon')
    const secondResult = useCorpRequestsStore.getState().importRequests([{ ...brandNewReq, id: 'a-different-id' }], 'helicon')
    expect(secondResult.added).toEqual([])
    expect(secondResult.skipped.map((r) => r.id)).toEqual(['imp-brand-new'])
  })
})

describe('removeRequest', () => {
  const custom = {
    id: 'imp-removable',
    title: 'Removable',
    color: 'var(--teal)',
    active: true,
    locations: ['helicon'],
    items: [{ id: 'imp-removable-1', name: 'Some Widget', needed: 42 }]
  }

  it('drops an imported request from customRequests without leaving a tombstone', () => {
    useCorpRequestsStore.getState().importRequests([custom], 'helicon')
    useCorpRequestsStore.getState().removeRequest('imp-removable')

    const s = useCorpRequestsStore.getState()
    expect(s.state.customRequests).toEqual([])
    expect(s.state.removedRequests).toEqual([])
    expect(s.allRequests().some((r) => r.id === 'imp-removable')).toBe(false)
  })

  it('records a bundled request as removed, since data.ts hands it back on every load', () => {
    const bundledId = REQUESTS[0].id
    useCorpRequestsStore.getState().removeRequest(bundledId)

    const s = useCorpRequestsStore.getState()
    expect(s.state.removedRequests).toEqual([bundledId])
    expect(s.allRequests().some((r) => r.id === bundledId)).toBe(false)
    // active/location entries go with it, so re-normalizing can't resurrect a dangling row.
    expect(s.state.active[bundledId]).toBeUndefined()
    expect(s.state.location[bundledId]).toBeUndefined()
  })

  it('does not record the same bundled id twice', () => {
    const bundledId = REQUESTS[0].id
    useCorpRequestsStore.getState().removeRequest(bundledId)
    useCorpRequestsStore.getState().removeRequest(bundledId)
    expect(useCorpRequestsStore.getState().state.removedRequests).toEqual([bundledId])
  })

  it('discards a bundled request\'s override too, so re-adding it can never revive stale edits', () => {
    const bundled = REQUESTS[0]
    useCorpRequestsStore.getState().updateRequest(bundled.id, { ...bundled, title: 'Edited' })
    useCorpRequestsStore.getState().removeRequest(bundled.id)
    expect(useCorpRequestsStore.getState().state.requestOverrides?.[bundled.id]).toBeUndefined()
  })
})

describe('updateRequest', () => {
  it('edits an imported request in place rather than creating an override', () => {
    const custom = {
      id: 'imp-editable',
      title: 'Editable',
      color: 'var(--teal)',
      active: true,
      locations: ['helicon'],
      items: [{ id: 'imp-editable-1', name: 'Some Widget', needed: 42 }]
    }
    useCorpRequestsStore.getState().importRequests([custom], 'helicon')
    useCorpRequestsStore.getState().updateRequest('imp-editable', { ...custom, title: 'Renamed' })

    const s = useCorpRequestsStore.getState()
    expect(s.state.customRequests[0].title).toBe('Renamed')
    expect(s.state.requestOverrides).toEqual({})
  })

  it('overrides a bundled request without touching data.ts, and allRequests serves the override', () => {
    const bundled = REQUESTS[0]
    useCorpRequestsStore.getState().updateRequest(bundled.id, {
      ...bundled,
      title: 'My Version',
      items: [{ id: bundled.items[0].id, name: 'Renamed Item', needed: 5 }]
    })

    const served = useCorpRequestsStore.getState().allRequests().find((r) => r.id === bundled.id)
    expect(served?.title).toBe('My Version')
    expect(served?.items).toEqual([{ id: bundled.items[0].id, name: 'Renamed Item', needed: 5 }])
    // The source definition is untouched — the override is a layer, not a mutation.
    expect(REQUESTS[0].title).toBe(bundled.title)
  })

  it('keeps the original id even when the caller supplies a different one', () => {
    const bundled = REQUESTS[0]
    useCorpRequestsStore.getState().updateRequest(bundled.id, { ...bundled, id: 'something-else' })
    const s = useCorpRequestsStore.getState()
    expect(s.state.requestOverrides?.[bundled.id]?.id).toBe(bundled.id)
    expect(s.allRequests().some((r) => r.id === 'something-else')).toBe(false)
  })
})

describe('toggleLocation', () => {
  it('refuses to remove the last remaining location for a request', () => {
    useCorpRequestsStore.setState((s) => ({ state: { ...s.state, location: { solo: ['helicon'] } } }))
    const ok = useCorpRequestsStore.getState().toggleLocation('solo', 'helicon')
    expect(ok).toBe(false)
    expect(useCorpRequestsStore.getState().getLocations('solo')).toEqual(['helicon'])
  })

  it('allows removing a location when more than one remains', () => {
    useCorpRequestsStore.setState((s) => ({ state: { ...s.state, location: { multi: ['helicon', 'ur'] } } }))
    const ok = useCorpRequestsStore.getState().toggleLocation('multi', 'helicon')
    expect(ok).toBe(true)
    expect(useCorpRequestsStore.getState().getLocations('multi')).toEqual(['ur'])
  })
})
