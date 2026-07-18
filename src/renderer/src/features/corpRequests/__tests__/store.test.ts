import { beforeEach, describe, expect, it } from 'vitest'
import { useCorpRequestsStore } from '../store'

// The store's persist middleware auto-hydrates once, asynchronously, the
// moment this module is first imported (racing against this file's own
// setup). Awaiting persist.rehydrate() here forces a fresh hydration cycle
// and waits for it, which zustand guarantees supersedes any older in-flight
// one — so by the time we override state below, there's no pending
// hydration left that could clobber our fixture.
beforeEach(async () => {
  await useCorpRequestsStore.persist.rehydrate()
  useCorpRequestsStore.setState({
    state: { deadline: Date.now() + 1000, delivered: {}, active: {}, location: {}, uiCollapsed: {} },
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
