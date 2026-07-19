import { useMemo } from 'react'
import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import { createElectronStorage } from '../../store/persist'
import { REQUESTS, LOCATIONS } from './data'
import { RESET_HOUR, RESET_MINUTE, RESET_TZ, RESET_WEEKDAY, nextWeeklyDeadline } from './deadline'
import { findDuplicate } from './importParsing'
import type { CorpRequestDef, CorpRequestsState } from './types'

function freshState(): CorpRequestsState {
  return {
    deadline: nextWeeklyDeadline(Date.now(), RESET_WEEKDAY, RESET_HOUR, RESET_MINUTE, RESET_TZ),
    delivered: {},
    active: {},
    location: {},
    uiCollapsed: {},
    customRequests: []
  }
}

export type RequestStatus = 'full' | 'partial' | 'open'

export interface ImportRequestsResult {
  /** Genuinely new requests, added as their own row. */
  added: CorpRequestDef[]
  /** Matched an existing request but in a location it wasn't active in yet — merged into that request's locations instead of creating a duplicate row. */
  merged: { req: CorpRequestDef; location: string }[]
  /** Matched an existing request already active in the given location — no changes made. */
  skipped: CorpRequestDef[]
}

interface CorpRequestsStore {
  state: CorpRequestsState
  hydrated: boolean
  /** Transient, not persisted — the small toast shown near the top actions. */
  flashMessage: string
  flash: (msg: string) => void

  allRequests: () => CorpRequestDef[]
  getDelivered: (itemId: string, needed: number) => number
  isActive: (reqId: string) => boolean
  getLocations: (reqId: string) => string[]
  requestStatus: (req: CorpRequestDef) => RequestStatus
  isCustomRequest: (reqId: string) => boolean

  setDelivered: (itemId: string, value: number) => void
  toggleActive: (reqId: string) => void
  toggleLocation: (reqId: string, locationId: string) => boolean
  toggleUiCollapsed: (locationId: string) => void
  resetWeek: () => void
  rolloverIfNeeded: () => void
  /**
   * Imports requests parsed from screenshots (see importParsing.ts). Each draft is checked
   * against every known request (bundled + previously-imported) via a content signature —
   * title + repeatable + level + item name/qty set, ignoring location/color/id. A signature
   * match already active in the draft's location is skipped entirely; a match NOT yet active
   * there gets that location merged in rather than creating a duplicate row (mirroring how
   * hand-curated REQUESTS entries that reappear in a new location were always handled).
   */
  importRequests: (drafts: CorpRequestDef[], locationId: string) => ImportRequestsResult
  removeCustomRequest: (reqId: string) => void
}

// Ensures every known request has active/location entries in state,
// filling in each request's default the first time it's seen (e.g. after
// this app is updated with new requests, or a request was just imported).
// Also migrates the legacy single-string location format into arrays,
// mirroring the original tool.
function normalize(state: CorpRequestsState): CorpRequestsState {
  const active = { ...state.active }
  const location = { ...state.location }
  const customRequests = state.customRequests || []
  ;[...REQUESTS, ...customRequests].forEach((r) => {
    if (typeof active[r.id] !== 'boolean') active[r.id] = !!r.active
    const val = location[r.id] as unknown
    if (typeof val === 'string') {
      location[r.id] = [val]
    } else if (!Array.isArray(val) || val.length === 0) {
      location[r.id] = r.locations && r.locations.length ? [...r.locations] : [LOCATIONS[0].id]
    }
  })
  return { ...state, active, location, customRequests }
}

export const useCorpRequestsStore = create<CorpRequestsStore>()(
  persist(
    (set, get) => ({
      state: freshState(),
      hydrated: false,
      flashMessage: '',
      flash: (msg) => set({ flashMessage: msg }),

      allRequests: () => [...REQUESTS, ...get().state.customRequests],

      getDelivered: (itemId, needed) => {
        const v = get().state.delivered[itemId]
        if (typeof v !== 'number' || Number.isNaN(v)) return 0
        return Math.max(0, Math.min(needed, Math.floor(v)))
      },

      isActive: (reqId) => !!get().state.active[reqId],

      getLocations: (reqId) => {
        const val = get().state.location[reqId]
        if (Array.isArray(val) && val.length) return val
        const req = get().allRequests().find((r) => r.id === reqId)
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

      isCustomRequest: (reqId) => get().state.customRequests.some((r) => r.id === reqId),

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
      },

      importRequests: (drafts, locationId) => {
        const result: ImportRequestsResult = { added: [], merged: [], skipped: [] }
        const { toggleLocation, getLocations } = get()

        drafts.forEach((draft) => {
          const existing = get().allRequests()
          const dup = findDuplicate(existing, draft)
          if (!dup) {
            set((s) => ({ state: { ...s.state, customRequests: [...s.state.customRequests, draft] } }))
            set((s) => ({
              state: {
                ...s.state,
                active: { ...s.state.active, [draft.id]: true },
                location: { ...s.state.location, [draft.id]: [locationId] }
              }
            }))
            result.added.push(draft)
            return
          }
          if (getLocations(dup.id).includes(locationId)) {
            result.skipped.push(dup)
            return
          }
          toggleLocation(dup.id, locationId)
          result.merged.push({ req: dup, location: locationId })
        })

        return result
      },

      removeCustomRequest: (reqId) =>
        set((s) => ({
          state: { ...s.state, customRequests: s.state.customRequests.filter((r) => r.id !== reqId) }
        }))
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

/**
 * Reactive equivalent of `store.allRequests()` for use in render — that method allocates a new
 * array on every call, which breaks zustand v5's useSyncExternalStore-based snapshot stability
 * (every re-render sees a "new" reference even when nothing changed, causing an infinite update
 * loop) if used directly as a selector. This memoizes on `customRequests`' own reference, which
 * only actually changes when requests are imported/removed, so the combined array stays stable
 * across unrelated store updates (e.g. delivered-quantity edits).
 */
export function useAllRequests(): CorpRequestDef[] {
  const customRequests = useCorpRequestsStore((s) => s.state.customRequests)
  return useMemo(() => [...REQUESTS, ...customRequests], [customRequests])
}
