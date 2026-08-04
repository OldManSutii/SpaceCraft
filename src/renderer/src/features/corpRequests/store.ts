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
    customRequests: [],
    removedRequests: [],
    requestOverrides: {}
  }
}

export type RequestStatus = 'full' | 'partial' | 'open'

// Pure helpers operating on already-obtained data (a map, a request list) rather than reaching
// into the store themselves — reused by both the store's own imperative methods below (for
// one-off reads inside actions/event handlers, where React reactivity doesn't matter) and by the
// reactive hooks further down (for use during render, where it does). See useAllRequests's comment
// for why calling store methods like `s.isActive(id)` directly *inside* a zustand selector is
// broken: the selector always returns the same stable function reference regardless of what
// changed, so a component subscribed that way never re-renders when the underlying data does.
export function clampDelivered(deliveredMap: Record<string, number>, itemId: string, needed: number): number {
  const v = deliveredMap[itemId]
  if (typeof v !== 'number' || Number.isNaN(v)) return 0
  return Math.max(0, Math.min(needed, Math.floor(v)))
}

export function resolveLocations(
  locationMap: Record<string, string[]>,
  requests: CorpRequestDef[],
  reqId: string
): string[] {
  const val = locationMap[reqId]
  if (Array.isArray(val) && val.length) return val
  const req = requests.find((r) => r.id === reqId)
  if (req && req.locations.length) return req.locations
  return [LOCATIONS[0].id]
}

/**
 * The visible request list: bundled definitions minus the ones the user removed, each swapped for
 * its override where one exists, followed by the user's own imported requests.
 *
 * Bundled requests live in `data.ts` as source code, so "remove" and "edit" can't work the way they
 * do for custom ones. Both are therefore recorded beside the list rather than in it, and applied
 * here — the single place every consumer goes through, so neither the imperative `allRequests()`
 * nor the reactive `useAllRequests()` can drift from the other.
 */
export function resolveRequests(
  customRequests: CorpRequestDef[],
  removedRequests: string[] | undefined,
  requestOverrides: Record<string, CorpRequestDef> | undefined
): CorpRequestDef[] {
  const removed = new Set(removedRequests ?? [])
  const overrides = requestOverrides ?? {}
  const bundled = REQUESTS.filter((r) => !removed.has(r.id)).map((r) => overrides[r.id] ?? r)
  return [...bundled, ...customRequests]
}

function computeStatus(req: CorpRequestDef, deliveredMap: Record<string, number>): RequestStatus {
  let doneCount = 0
  let anyProgress = false
  req.items.forEach((i) => {
    const d = clampDelivered(deliveredMap, i.id, i.needed)
    if (d > 0) anyProgress = true
    if (d >= i.needed) doneCount++
  })
  if (doneCount === req.items.length) return 'full'
  if (anyProgress) return 'partial'
  return 'open'
}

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
  /**
   * Removes any request, bundled or imported. An imported one is dropped from `customRequests`;
   * a bundled one is recorded in `removedRequests` and filtered out by `resolveRequests`, since
   * it can't be deleted from a source-code array.
   */
  removeRequest: (reqId: string) => void
  /**
   * Replaces a request's definition wholesale. An imported request is edited in place; a bundled
   * one gets an entry in `requestOverrides` and is never mutated. `id` is taken from the existing
   * request either way — an edit that changed it would orphan the active/location/delivered state
   * keyed to it.
   */
  updateRequest: (reqId: string, next: CorpRequestDef) => void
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
  const removedRequests = state.removedRequests ?? []
  const requestOverrides = state.requestOverrides ?? {}
  // Seeding runs over the *resolved* list, so a removed bundled request doesn't get its
  // active/location defaults handed back to it on every load.
  resolveRequests(customRequests, removedRequests, requestOverrides).forEach((r) => {
    if (typeof active[r.id] !== 'boolean') active[r.id] = !!r.active
    const val = location[r.id] as unknown
    if (typeof val === 'string') {
      location[r.id] = [val]
    } else if (!Array.isArray(val) || val.length === 0) {
      location[r.id] = r.locations && r.locations.length ? [...r.locations] : [LOCATIONS[0].id]
    }
  })
  return { ...state, active, location, customRequests, removedRequests, requestOverrides }
}

export const useCorpRequestsStore = create<CorpRequestsStore>()(
  persist(
    (set, get) => ({
      state: freshState(),
      hydrated: false,
      flashMessage: '',
      flash: (msg) => set({ flashMessage: msg }),

      allRequests: () => {
        const s = get().state
        return resolveRequests(s.customRequests, s.removedRequests, s.requestOverrides)
      },

      getDelivered: (itemId, needed) => clampDelivered(get().state.delivered, itemId, needed),

      isActive: (reqId) => !!get().state.active[reqId],

      getLocations: (reqId) => resolveLocations(get().state.location, get().allRequests(), reqId),

      requestStatus: (req) => computeStatus(req, get().state.delivered),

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

      removeRequest: (reqId) =>
        set((s) => {
          const isCustom = s.state.customRequests.some((r) => r.id === reqId)
          const active = { ...s.state.active }
          const location = { ...s.state.location }
          delete active[reqId]
          delete location[reqId]
          const overrides = { ...(s.state.requestOverrides ?? {}) }
          delete overrides[reqId]
          const removed = s.state.removedRequests ?? []
          return {
            state: {
              ...s.state,
              active,
              location,
              requestOverrides: overrides,
              customRequests: isCustom
                ? s.state.customRequests.filter((r) => r.id !== reqId)
                : s.state.customRequests,
              // A bundled request comes back from data.ts on every load, so its removal has to be
              // remembered; an imported one is simply gone and needs no tombstone.
              removedRequests: isCustom || removed.includes(reqId) ? removed : [...removed, reqId]
            }
          }
        }),

      updateRequest: (reqId, next) =>
        set((s) => {
          const settled = { ...next, id: reqId }
          const isCustom = s.state.customRequests.some((r) => r.id === reqId)
          if (isCustom) {
            return {
              state: {
                ...s.state,
                customRequests: s.state.customRequests.map((r) => (r.id === reqId ? settled : r))
              }
            }
          }
          return {
            state: {
              ...s.state,
              requestOverrides: { ...(s.state.requestOverrides ?? {}), [reqId]: settled }
            }
          }
        })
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
  const removedRequests = useCorpRequestsStore((s) => s.state.removedRequests)
  const requestOverrides = useCorpRequestsStore((s) => s.state.requestOverrides)
  return useMemo(
    () => resolveRequests(customRequests, removedRequests, requestOverrides),
    [customRequests, removedRequests, requestOverrides]
  )
}

/**
 * Reactive replacements for isActive/getLocations/getDelivered/requestStatus — same bug class as
 * useAllRequests above, but this one caused an actually-visible symptom rather than a crash:
 * selecting the store METHOD (`useCorpRequestsStore(s => s.isActive)`) and calling it during
 * render reads live data, but the selector's return value (the function reference) never changes,
 * so the component is never told to re-render when state.active/location/delivered actually do.
 * The card would only catch up on the next render triggered by something else entirely (switching
 * tabs remounts the view; opening/closing the Manage modal re-renders its CorpRequestsView parent)
 * — exactly the "deactivate does nothing until I look away" bug this fixes. Selecting the raw map
 * itself, as these do, gives zustand a value that's stable when unrelated things change and
 * genuinely different when the relevant thing does.
 */
export function useIsActive(reqId: string): boolean {
  return useCorpRequestsStore((s) => !!s.state.active[reqId])
}

export function useLocationsFor(reqId: string): string[] {
  const raw = useCorpRequestsStore((s) => s.state.location[reqId])
  const requests = useAllRequests()
  return useMemo(() => resolveLocations(raw ? { [reqId]: raw } : {}, requests, reqId), [raw, requests, reqId])
}

export function useDeliveredFor(itemId: string, needed: number): number {
  return useCorpRequestsStore((s) => clampDelivered(s.state.delivered, itemId, needed))
}

export function useRequestStatus(req: CorpRequestDef): RequestStatus {
  const delivered = useCorpRequestsStore((s) => s.state.delivered)
  return computeStatus(req, delivered)
}
