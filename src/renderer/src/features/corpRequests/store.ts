import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import { createElectronStorage } from '../../store/persist'
import { REQUESTS, LOCATIONS } from './data'
import { RESET_HOUR, RESET_MINUTE, RESET_TZ, RESET_WEEKDAY, nextWeeklyDeadline } from './deadline'
import type { CorpRequestDef, CorpRequestsState } from './types'

function freshState(): CorpRequestsState {
  return {
    deadline: nextWeeklyDeadline(Date.now(), RESET_WEEKDAY, RESET_HOUR, RESET_MINUTE, RESET_TZ),
    delivered: {},
    active: {},
    location: {},
    uiCollapsed: {}
  }
}

export type RequestStatus = 'full' | 'partial' | 'open'

interface CorpRequestsStore {
  state: CorpRequestsState
  hydrated: boolean
  /** Transient, not persisted — the small toast shown near the top actions. */
  flashMessage: string
  flash: (msg: string) => void

  getDelivered: (itemId: string, needed: number) => number
  isActive: (reqId: string) => boolean
  getLocations: (reqId: string) => string[]
  requestStatus: (req: CorpRequestDef) => RequestStatus

  setDelivered: (itemId: string, value: number) => void
  toggleActive: (reqId: string) => void
  toggleLocation: (reqId: string, locationId: string) => boolean
  toggleUiCollapsed: (locationId: string) => void
  resetWeek: () => void
  rolloverIfNeeded: () => void
}

// Ensures every known request has active/location entries in state,
// filling in each request's default the first time it's seen (e.g. after
// this app is updated with new requests). Also migrates the legacy
// single-string location format into arrays, mirroring the original tool.
function normalize(state: CorpRequestsState): CorpRequestsState {
  const active = { ...state.active }
  const location = { ...state.location }
  REQUESTS.forEach((r) => {
    if (typeof active[r.id] !== 'boolean') active[r.id] = !!r.active
    const val = location[r.id] as unknown
    if (typeof val === 'string') {
      location[r.id] = [val]
    } else if (!Array.isArray(val) || val.length === 0) {
      location[r.id] = r.locations && r.locations.length ? [...r.locations] : [LOCATIONS[0].id]
    }
  })
  return { ...state, active, location }
}

export const useCorpRequestsStore = create<CorpRequestsStore>()(
  persist(
    (set, get) => ({
      state: freshState(),
      hydrated: false,
      flashMessage: '',
      flash: (msg) => set({ flashMessage: msg }),

      getDelivered: (itemId, needed) => {
        const v = get().state.delivered[itemId]
        if (typeof v !== 'number' || Number.isNaN(v)) return 0
        return Math.max(0, Math.min(needed, Math.floor(v)))
      },

      isActive: (reqId) => !!get().state.active[reqId],

      getLocations: (reqId) => {
        const val = get().state.location[reqId]
        if (Array.isArray(val) && val.length) return val
        const req = REQUESTS.find((r) => r.id === reqId)
        if (req && req.locations.length) return req.locations
        return [LOCATIONS[0].id]
      },

      requestStatus: (req) => {
        const { getDelivered } = get()
        let doneCount = 0
        let anyProgress = false
        req.items.forEach((i) => {
          const d = getDelivered(i.id, i.needed)
          if (d > 0) anyProgress = true
          if (d >= i.needed) doneCount++
        })
        if (doneCount === req.items.length) return 'full'
        if (anyProgress) return 'partial'
        return 'open'
      },

      setDelivered: (itemId, value) =>
        set((s) => ({ state: { ...s.state, delivered: { ...s.state.delivered, [itemId]: value } } })),

      toggleActive: (reqId) =>
        set((s) => ({
          state: {
            ...s.state,
            active: { ...s.state.active, [reqId]: !s.state.active[reqId] }
          }
        })),

      // Returns false (and leaves state unchanged) if this would remove the
      // request's last remaining location — a request must stay active in
      // at least one location.
      toggleLocation: (reqId, locationId) => {
        const current = get().getLocations(reqId).slice()
        const idx = current.indexOf(locationId)
        if (idx >= 0) {
          if (current.length === 1) return false
          current.splice(idx, 1)
        } else {
          current.push(locationId)
        }
        set((s) => ({ state: { ...s.state, location: { ...s.state.location, [reqId]: current } } }))
        return true
      },

      toggleUiCollapsed: (locationId) =>
        set((s) => ({
          state: {
            ...s.state,
            uiCollapsed: { ...s.state.uiCollapsed, [locationId]: !s.state.uiCollapsed[locationId] }
          }
        })),

      resetWeek: () =>
        set((s) => ({
          state: {
            ...s.state,
            deadline: nextWeeklyDeadline(Date.now(), RESET_WEEKDAY, RESET_HOUR, RESET_MINUTE, RESET_TZ),
            delivered: {}
          }
        })),

      rolloverIfNeeded: () => {
        const s = get()
        if (Date.now() < s.state.deadline) return
        set({
          state: {
            ...s.state,
            deadline: nextWeeklyDeadline(Date.now(), RESET_WEEKDAY, RESET_HOUR, RESET_MINUTE, RESET_TZ),
            delivered: {}
          }
        })
      }
    }),
    {
      name: 'corpRequests',
      storage: createJSONStorage(createElectronStorage),
      partialize: (s) => ({ state: s.state }),
      merge: (persisted, current) => {
        const incoming = (persisted as Partial<CorpRequestsStore>)?.state
        return { ...current, state: normalize(incoming ?? freshState()), hydrated: true }
      }
    }
  )
)
