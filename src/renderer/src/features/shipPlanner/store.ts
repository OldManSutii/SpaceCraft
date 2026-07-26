import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import { createElectronStorage } from '../../store/persist'
import type { ShipBuild, ShipPlannerState } from './types'

function blankBuild(name: string): ShipBuild {
  return { id: makeBuildId(), name, parts: {}, patches: {} }
}

function makeBuildId(): string {
  return 'build-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8)
}

function freshState(): ShipPlannerState {
  const build = blankBuild('My Ship')
  return { activeBuildId: build.id, builds: { [build.id]: build } }
}

/** Phase 1 persisted builds under `pieces` (Hull-only); Phase 2 renamed that to `parts` (any category). Old data still loads, just under the new field name. Phase 3 added `patches` — defaults to `{}` for builds persisted before it existed. */
function migrateBuild(build: ShipBuild & { pieces?: Record<string, number> }): ShipBuild {
  if (build.parts) return { ...build, patches: build.patches ?? {} }
  return { id: build.id, name: build.name, parts: build.pieces ?? {}, patches: {} }
}

interface ShipPlannerStore extends ShipPlannerState {
  hydrated: boolean

  activeBuild: () => ShipBuild

  setPartQty: (partKey: string, qty: number) => void
  setPartPatches: (partKey: string, patchKeys: string[]) => void
  clearBuild: () => void

  createBuild: (name: string) => void
  switchBuild: (id: string) => void
  renameBuild: (name: string) => void
  deleteBuild: () => void
}

export const useShipPlannerStore = create<ShipPlannerStore>()(
  persist(
    (set, get) => ({
      ...freshState(),
      hydrated: false,

      activeBuild: () => {
        const { builds, activeBuildId } = get()
        return builds[activeBuildId]
      },

      setPartQty: (partKey, qty) =>
        set((st) => {
          const build = st.builds[st.activeBuildId]
          if (!build) return st
          const parts = { ...build.parts }
          if (qty > 0) {
            parts[partKey] = qty
            return { builds: { ...st.builds, [st.activeBuildId]: { ...build, parts } } }
          }
          delete parts[partKey]
          // Removing the part entirely also drops any patches assigned to it — a
          // patch with no host part left to attach to is meaningless.
          const patches = { ...(build.patches ?? {}) }
          delete patches[partKey]
          return { builds: { ...st.builds, [st.activeBuildId]: { ...build, parts, patches } } }
        }),

      setPartPatches: (partKey, patchKeys) =>
        set((st) => {
          const build = st.builds[st.activeBuildId]
          if (!build) return st
          const patches = { ...(build.patches ?? {}) }
          if (patchKeys.length > 0) patches[partKey] = patchKeys
          else delete patches[partKey]
          return { builds: { ...st.builds, [st.activeBuildId]: { ...build, patches } } }
        }),

      clearBuild: () =>
        set((st) => {
          const build = st.builds[st.activeBuildId]
          if (!build) return st
          return { builds: { ...st.builds, [st.activeBuildId]: { ...build, parts: {}, patches: {} } } }
        }),

      createBuild: (name) => {
        const build = blankBuild(name)
        set((st) => ({ builds: { ...st.builds, [build.id]: build } }))
        get().switchBuild(build.id)
      },

      switchBuild: (id) =>
        set((st) => {
          if (!st.builds[id] || id === st.activeBuildId) return st
          return { activeBuildId: id }
        }),

      renameBuild: (name) =>
        set((st) => {
          const build = st.builds[st.activeBuildId]
          if (!build) return st
          return { builds: { ...st.builds, [st.activeBuildId]: { ...build, name } } }
        }),

      deleteBuild: () =>
        set((st) => {
          const remaining = { ...st.builds }
          delete remaining[st.activeBuildId]
          let nextId = Object.keys(remaining)[0]
          if (!nextId) {
            const fresh = blankBuild('My Ship')
            nextId = fresh.id
            remaining[nextId] = fresh
          }
          return { activeBuildId: nextId, builds: remaining }
        })
    }),
    {
      name: 'shipPlanner',
      storage: createJSONStorage(createElectronStorage),
      partialize: (s) => ({ activeBuildId: s.activeBuildId, builds: s.builds }),
      merge: (persisted, current) => {
        const incoming = persisted as Partial<ShipPlannerState> | undefined
        if (incoming?.builds && incoming.activeBuildId) {
          const builds = Object.fromEntries(Object.entries(incoming.builds).map(([id, build]) => [id, migrateBuild(build)]))
          return { ...current, activeBuildId: incoming.activeBuildId, builds, hydrated: true }
        }
        return { ...current, ...freshState(), hydrated: true }
      }
    }
  )
)
