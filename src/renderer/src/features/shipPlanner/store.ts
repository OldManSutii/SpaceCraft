import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import { createElectronStorage } from '../../store/persist'
import type { ShipBuild, ShipPlannerState } from './types'

function blankBuild(name: string): ShipBuild {
  return { id: makeBuildId(), name, pieces: {} }
}

function makeBuildId(): string {
  return 'build-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8)
}

function freshState(): ShipPlannerState {
  const build = blankBuild('My Ship')
  return { activeBuildId: build.id, builds: { [build.id]: build } }
}

interface ShipPlannerStore extends ShipPlannerState {
  hydrated: boolean

  activeBuild: () => ShipBuild

  setPieceQty: (hullFrameKey: string, qty: number) => void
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

      setPieceQty: (hullFrameKey, qty) =>
        set((st) => {
          const build = st.builds[st.activeBuildId]
          if (!build) return st
          const pieces = { ...build.pieces }
          if (qty > 0) pieces[hullFrameKey] = qty
          else delete pieces[hullFrameKey]
          return { builds: { ...st.builds, [st.activeBuildId]: { ...build, pieces } } }
        }),

      clearBuild: () =>
        set((st) => {
          const build = st.builds[st.activeBuildId]
          if (!build) return st
          return { builds: { ...st.builds, [st.activeBuildId]: { ...build, pieces: {} } } }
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
          return { ...current, activeBuildId: incoming.activeBuildId, builds: incoming.builds, hydrated: true }
        }
        return { ...current, ...freshState(), hydrated: true }
      }
    }
  )
)
