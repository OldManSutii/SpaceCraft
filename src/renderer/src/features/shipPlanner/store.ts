import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import { createElectronStorage } from '../../store/persist'
import type { PatchAllocation, ShipBuild, ShipPlannerState } from './types'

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

/**
 * Trims a part key's allocations so their total qty never exceeds the
 * part's own current placed quantity — used both on migration (see
 * migrateBuild) and whenever a part's qty shrinks (see setPartQty).
 * Truncates from the end of the list rather than scaling every allocation
 * down proportionally: simpler, and there's no meaningful "fair" way to
 * split an arbitrary reduction across groups the player built up in a
 * specific order.
 */
export function clampAllocations(allocations: PatchAllocation[], maxTotal: number): PatchAllocation[] {
  const out: PatchAllocation[] = []
  let used = 0
  for (const a of allocations) {
    if (used >= maxTotal) break
    const qty = Math.min(a.qty, maxTotal - used)
    if (qty <= 0) continue
    out.push({ qty, patchKeys: a.patchKeys })
    used += qty
  }
  return out
}

/**
 * Phase 1 persisted builds under `pieces` (Hull-only); Phase 2 renamed that
 * to `parts` (any category). Phase 3 added `patches` as `Record<string,
 * string[]>` (one patch loadout applied to every unit of a part key).
 * Phase 4 changed `patches` to `Record<string, PatchAllocation[]>` so
 * different quantities of the same part key can carry different loadouts —
 * a build persisted under the old flat-array shape has every part key's
 * patch list converted into a single allocation covering that key's full
 * current quantity (the only quantity the old shape could ever have meant).
 */
function migrateBuild(build: ShipBuild & { pieces?: Record<string, number>; patches?: Record<string, string[] | PatchAllocation[]> }): ShipBuild {
  const parts = build.parts ?? build.pieces ?? {}
  const rawPatches = build.patches ?? {}
  const patches: Record<string, PatchAllocation[]> = {}
  for (const [partKey, value] of Object.entries(rawPatches)) {
    if (value.length === 0) continue
    const isOldShape = typeof value[0] === 'string'
    const allocations: PatchAllocation[] = isOldShape
      ? [{ qty: parts[partKey] ?? 0, patchKeys: value as string[] }]
      : (value as PatchAllocation[])
    const clamped = clampAllocations(allocations, parts[partKey] ?? 0)
    if (clamped.length > 0) patches[partKey] = clamped
  }
  return { id: build.id, name: build.name, parts, patches }
}

interface ShipPlannerStore extends ShipPlannerState {
  hydrated: boolean

  activeBuild: () => ShipBuild

  setPartQty: (partKey: string, qty: number) => void
  setPartPatchAllocations: (partKey: string, allocations: PatchAllocation[]) => void
  clearBuild: () => void

  createBuild: (name: string) => void
  switchBuild: (id: string) => void
  renameBuild: (name: string) => void
  deleteBuild: () => void
  /** Overwrites the active build's name/parts/patches from an imported file — see BuildSelectorBar.tsx. Keeps the active build's own id; runs the same migration an old-shape persisted build would get. */
  importBuildData: (data: Partial<Pick<ShipBuild, 'name' | 'parts' | 'patches'>>) => void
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
            // Shrinking (not zeroing) a part's qty can leave its allocations
            // over-committed -- trim them to fit rather than let the sum of
            // allocation quantities exceed the part's own new total.
            const existing = build.patches?.[partKey]
            if (!existing) return { builds: { ...st.builds, [st.activeBuildId]: { ...build, parts } } }
            const clamped = clampAllocations(existing, qty)
            const patches = { ...(build.patches ?? {}) }
            if (clamped.length > 0) patches[partKey] = clamped
            else delete patches[partKey]
            return { builds: { ...st.builds, [st.activeBuildId]: { ...build, parts, patches } } }
          }
          delete parts[partKey]
          // Removing the part entirely also drops any patches assigned to it — a
          // patch with no host part left to attach to is meaningless.
          const patches = { ...(build.patches ?? {}) }
          delete patches[partKey]
          return { builds: { ...st.builds, [st.activeBuildId]: { ...build, parts, patches } } }
        }),

      setPartPatchAllocations: (partKey, allocations) =>
        set((st) => {
          const build = st.builds[st.activeBuildId]
          if (!build) return st
          const patches = { ...(build.patches ?? {}) }
          if (allocations.length > 0) patches[partKey] = allocations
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
        }),

      importBuildData: (data) =>
        set((st) => {
          const build = st.builds[st.activeBuildId]
          if (!build) return st
          // Routed through migrateBuild so an imported file from an older app
          // version (e.g. flat-array patches) normalizes the same way a
          // persisted-then-loaded build would, rather than needing its own
          // parallel validation path.
          const migrated = migrateBuild({
            id: build.id,
            name: data.name ?? build.name,
            parts: data.parts ?? {},
            patches: data.patches ?? {}
          })
          return { builds: { ...st.builds, [st.activeBuildId]: migrated } }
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
