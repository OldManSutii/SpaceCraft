import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import { createElectronStorage } from '../../store/persist'
import { insertAfter, moveInOrder, reconcileOrder } from '../../lib/registryOrder'
import { DEFAULT_DUAL_MODE } from './shipLogic'
import { dedupePatchGroups, defaultAllocationsFor } from './patchLogic'
import { usePatchLoadoutStore } from './patchLoadoutStore'
import { shipEnvironmentPresetTempC } from './shipFormulas'
import type { ShipEnvironmentId } from './shipFormulas'
import type { PatchAllocation, ShipBuild, ShipParts, ShipPlannerState } from './types'

function blankBuild(name: string): ShipBuild {
  return { id: makeBuildId(), name, parts: {}, patches: {}, modeOverrides: {}, activeOverrides: {}, lockedParts: {} }
}

function makeBuildId(): string {
  return 'build-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8)
}

export function freshState(): ShipPlannerState {
  const build = blankBuild('Ship Loadout 1')
  return { activeBuildId: build.id, builds: { [build.id]: build }, buildOrder: [build.id] }
}

/** Every build id exactly once, in `saved` order, with unknown ids dropped and any build missing from it appended. See `reconcileOrder` — the same rules govern base layouts and crafting plans. */
export function reconcileBuildOrder(saved: string[] | undefined, builds: Record<string, ShipBuild>): string[] {
  return reconcileOrder(saved, builds)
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
 * Phase 5 added `lockedParts` (see ShipBuild's own doc comment) — same
 * stale-entry hygiene as `modeOverrides`/`activeOverrides` below. Phase 6
 * added `environment` — a plain scalar field (not a per-key record), so it
 * just carries through as-is, no stale-entry cleanup needed. Phase 7 added
 * `environmentTempC` alongside it, same plain-scalar treatment.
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
    const clamped = clampAllocations(allocations, parts[partKey] ?? 0).map((a) => ({ ...a, patchKeys: dedupePatchGroups(a.patchKeys) }))
    if (clamped.length > 0) patches[partKey] = clamped
  }
  // Drop a stale override for a part key no longer placed at all -- same
  // hygiene as patches above, though modeOverrides has no shape migration
  // of its own (added directly as Record<string, string>, no prior format).
  const rawModeOverrides = build.modeOverrides ?? {}
  const modeOverrides: Record<string, string> = {}
  for (const [partKey, mode] of Object.entries(rawModeOverrides)) {
    if ((parts[partKey] ?? 0) > 0) modeOverrides[partKey] = mode
  }
  // Same hygiene again for activeOverrides.
  const rawActiveOverrides = build.activeOverrides ?? {}
  const activeOverrides: Record<string, boolean> = {}
  for (const [partKey, active] of Object.entries(rawActiveOverrides)) {
    if ((parts[partKey] ?? 0) > 0) activeOverrides[partKey] = active
  }
  // Same hygiene again for lockedParts.
  const rawLockedParts = build.lockedParts ?? {}
  const lockedParts: Record<string, boolean> = {}
  for (const [partKey, locked] of Object.entries(rawLockedParts)) {
    if ((parts[partKey] ?? 0) > 0) lockedParts[partKey] = locked
  }
  return { id: build.id, name: build.name, parts, patches, modeOverrides, activeOverrides, lockedParts, environment: build.environment, environmentTempC: build.environmentTempC, inMotion: build.inMotion, boosting: build.boosting }
}

interface ShipPlannerStore extends ShipPlannerState {
  hydrated: boolean

  activeBuild: () => ShipBuild

  /** Copies the active build under a new name, inserted straight after it in the order, and switches to it. */
  duplicateBuild: (name: string) => void
  /** Reorders the build picker — `from`/`to` index into `buildOrder`. */
  moveBuildOrder: (from: number, to: number) => void

  setPartQty: (partKey: string, qty: number) => void
  setPartPatchAllocations: (partKey: string, allocations: PatchAllocation[]) => void
  /** Sets a dual-mode part key's fire mode override — see ShipBuild.modeOverrides and shipLogic.ts's DEFAULT_DUAL_MODE. Passing the default mode removes the override entirely, matching this store's existing "absent key means default" convention. */
  setPartMode: (partKey: string, mode: string) => void
  /** Sets a hasActiveSkill part key's active/inactive override — see ShipBuild.activeOverrides. Passing `true` (the default) removes the override entirely, same "absent key means default" convention as setPartMode. */
  setPartActive: (partKey: string, active: boolean) => void
  /** Bulk form of setPartActive, for the Power section's whole-system group toggles (see shipLogic.SHIP_SYSTEM_GROUPS) — one store write for the whole group rather than one per part. */
  setPartsActive: (partKeys: string[], active: boolean) => void
  /** Sets a part key's Auto-Fill lock — see ShipBuild.lockedParts. Passing `false` (the default) removes the override entirely, same "absent key means default" convention as setPartMode/setPartActive. */
  setPartLocked: (partKey: string, locked: boolean) => void
  /** Sets the build's heat-simulation environment — see ShipBuild.environment. */
  setEnvironment: (environment: ShipEnvironmentId) => void
  /** Exact external temperature in display °C (see ShipBuild.environmentTempC). undefined clears the override, falling back to the environment band's midpoint. */
  setEnvironmentTempC: (environmentTempC: number | undefined) => void
  /** Whether the engines are running — see ShipBuild.inMotion. Switching them off also stops the boosters. */
  setInMotion: (inMotion: boolean) => void
  /** Whether the boosters are firing — see ShipBuild.boosting. Switching them on also starts the engines. */
  setBoosting: (boosting: boolean) => void
  /** Bulk-replaces the active build's `parts` with an Auto-Fill search result (see shipOptimizer.ts's runAutoFill) — implemented as one setPartQty call per key that actually changed, so every existing per-key cleanup (patch-allocation shrink-clamp, stale mode/active/lock override removal) applies for free, exactly as if the player had edited each quantity by hand. */
  applyAutoFillParts: (parts: ShipParts) => void
  clearBuild: () => void

  createBuild: (name: string) => void
  switchBuild: (id: string) => void
  renameBuild: (name: string) => void
  deleteBuild: () => void
  /** Overwrites the active build's name/parts/patches/modeOverrides/activeOverrides/lockedParts/environment (plus its temperature override and in-motion flag) from an imported file — see BuildSelectorBar.tsx. Keeps the active build's own id; runs the same migration an old-shape persisted build would get. */
  importBuildData: (data: Partial<Pick<ShipBuild, 'name' | 'parts' | 'patches' | 'modeOverrides' | 'activeOverrides' | 'lockedParts' | 'environment' | 'environmentTempC' | 'inMotion' | 'boosting'>>) => void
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
            const previousQty = build.parts[partKey] ?? 0
            parts[partKey] = qty
            const existing = build.patches?.[partKey]
            // A part the player equips should arrive already carrying their
            // preferred patches -- the same loadout Auto-Fill applies. Only
            // ever fills in where they haven't decided themselves; see
            // defaultAllocationsFor for exactly when it declines.
            const defaults = defaultAllocationsFor(
              qty,
              previousQty,
              usePatchLoadoutStore.getState().patchesFor(partKey),
              existing
            )
            if (defaults) {
              const patches = { ...(build.patches ?? {}), [partKey]: defaults }
              return { builds: { ...st.builds, [st.activeBuildId]: { ...build, parts, patches } } }
            }
            // Shrinking (not zeroing) a part's qty can leave its allocations
            // over-committed -- trim them to fit rather than let the sum of
            // allocation quantities exceed the part's own new total.
            if (!existing) return { builds: { ...st.builds, [st.activeBuildId]: { ...build, parts } } }
            const clamped = clampAllocations(existing, qty)
            const patches = { ...(build.patches ?? {}) }
            if (clamped.length > 0) patches[partKey] = clamped
            else delete patches[partKey]
            return { builds: { ...st.builds, [st.activeBuildId]: { ...build, parts, patches } } }
          }
          delete parts[partKey]
          // Removing the part entirely also drops any patches/mode/active/lock
          // override assigned to it — none of them mean anything with no
          // host part left.
          const patches = { ...(build.patches ?? {}) }
          delete patches[partKey]
          const modeOverrides = { ...(build.modeOverrides ?? {}) }
          delete modeOverrides[partKey]
          const activeOverrides = { ...(build.activeOverrides ?? {}) }
          delete activeOverrides[partKey]
          const lockedParts = { ...(build.lockedParts ?? {}) }
          delete lockedParts[partKey]
          return { builds: { ...st.builds, [st.activeBuildId]: { ...build, parts, patches, modeOverrides, activeOverrides, lockedParts } } }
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

      setPartMode: (partKey, mode) =>
        set((st) => {
          const build = st.builds[st.activeBuildId]
          if (!build) return st
          const modeOverrides = { ...(build.modeOverrides ?? {}) }
          if (mode === DEFAULT_DUAL_MODE) delete modeOverrides[partKey]
          else modeOverrides[partKey] = mode
          return { builds: { ...st.builds, [st.activeBuildId]: { ...build, modeOverrides } } }
        }),

      setPartActive: (partKey, active) =>
        set((st) => {
          const build = st.builds[st.activeBuildId]
          if (!build) return st
          const activeOverrides = { ...(build.activeOverrides ?? {}) }
          if (active) delete activeOverrides[partKey]
          else activeOverrides[partKey] = false
          return { builds: { ...st.builds, [st.activeBuildId]: { ...build, activeOverrides } } }
        }),

      setPartsActive: (partKeys, active) =>
        set((st) => {
          const build = st.builds[st.activeBuildId]
          if (!build) return st
          const activeOverrides = { ...(build.activeOverrides ?? {}) }
          for (const partKey of partKeys) {
            if (active) delete activeOverrides[partKey]
            else activeOverrides[partKey] = false
          }
          return { builds: { ...st.builds, [st.activeBuildId]: { ...build, activeOverrides } } }
        }),

      setPartLocked: (partKey, locked) =>
        set((st) => {
          const build = st.builds[st.activeBuildId]
          if (!build) return st
          const lockedParts = { ...(build.lockedParts ?? {}) }
          if (!locked) delete lockedParts[partKey]
          else lockedParts[partKey] = true
          return { builds: { ...st.builds, [st.activeBuildId]: { ...build, lockedParts } } }
        }),

      // Picking an environment is a *preset*: it sets the bucket AND jumps the
      // temperature to that environment's worst case, which is the number a
      // player most often wants to plan against (see
      // shipEnvironmentPresetTempC). Space has no external temperature, so its
      // override is cleared rather than set.
      setEnvironment: (environment) =>
        set((st) => {
          const build = st.builds[st.activeBuildId]
          if (!build) return st
          const presetTempC = shipEnvironmentPresetTempC(environment)
          const next = { ...build, environment }
          if (presetTempC === null) delete next.environmentTempC
          else next.environmentTempC = presetTempC
          return { builds: { ...st.builds, [st.activeBuildId]: next } }
        }),

      setInMotion: (inMotion) =>
        set((st) => {
          const build = st.builds[st.activeBuildId]
          if (!build) return st
          const next = { ...build }
          // Stationary is the default, so store only the non-default case --
          // same "absent means default" convention as every other override.
          if (inMotion) next.inMotion = true
          else {
            delete next.inMotion
            delete next.boosting // boosters can't fire with the engines off
          }
          return { builds: { ...st.builds, [st.activeBuildId]: next } }
        }),

      setBoosting: (boosting) =>
        set((st) => {
          const build = st.builds[st.activeBuildId]
          if (!build) return st
          const next = { ...build }
          if (boosting) {
            next.boosting = true
            next.inMotion = true // boosting implies the engines are running
          } else {
            delete next.boosting
          }
          return { builds: { ...st.builds, [st.activeBuildId]: next } }
        }),

      setEnvironmentTempC: (environmentTempC) =>
        set((st) => {
          const build = st.builds[st.activeBuildId]
          if (!build) return st
          const next = { ...build }
          if (environmentTempC === undefined || !Number.isFinite(environmentTempC)) delete next.environmentTempC
          else next.environmentTempC = environmentTempC
          return { builds: { ...st.builds, [st.activeBuildId]: next } }
        }),

      applyAutoFillParts: (parts) => {
        const build = get().builds[get().activeBuildId]
        if (!build) return
        const keys = new Set([...Object.keys(build.parts), ...Object.keys(parts)])
        for (const key of keys) {
          const before = build.parts[key] ?? 0
          const after = parts[key] ?? 0
          if (before !== after) get().setPartQty(key, after)
        }
      },

      clearBuild: () =>
        set((st) => {
          const build = st.builds[st.activeBuildId]
          if (!build) return st
          return { builds: { ...st.builds, [st.activeBuildId]: { ...build, parts: {}, patches: {}, modeOverrides: {}, activeOverrides: {}, lockedParts: {} } } }
        }),

      createBuild: (name) => {
        const build = blankBuild(name)
        set((st) => ({ builds: { ...st.builds, [build.id]: build }, buildOrder: [...st.buildOrder, build.id] }))
        get().switchBuild(build.id)
      },

      duplicateBuild: (name) => {
        const source = get().builds[get().activeBuildId]
        if (!source) return
        const copy: ShipBuild = {
          ...structuredClone(source),
          id: makeBuildId(),
          name
        }
        set((st) => ({
          builds: { ...st.builds, [copy.id]: copy },
          buildOrder: insertAfter(st.buildOrder, copy.id, st.activeBuildId)
        }))
        get().switchBuild(copy.id)
      },

      moveBuildOrder: (from, to) => set((st) => ({ buildOrder: moveInOrder(st.buildOrder, from, to) })),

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
            const fresh = blankBuild('Ship Loadout 1')
            nextId = fresh.id
            remaining[nextId] = fresh
          }
          return { activeBuildId: nextId, builds: remaining, buildOrder: reconcileBuildOrder(st.buildOrder, remaining) }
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
            patches: data.patches ?? {},
            modeOverrides: data.modeOverrides ?? {},
            activeOverrides: data.activeOverrides ?? {},
            lockedParts: data.lockedParts ?? {},
            environment: data.environment,
            environmentTempC: data.environmentTempC,
            inMotion: data.inMotion,
            boosting: data.boosting
          })
          return { builds: { ...st.builds, [st.activeBuildId]: migrated } }
        })
    }),
    {
      name: 'shipPlanner',
      storage: createJSONStorage(createElectronStorage),
      partialize: (s) => ({ activeBuildId: s.activeBuildId, builds: s.builds, buildOrder: s.buildOrder }),
      merge: (persisted, current) => {
        const incoming = persisted as Partial<ShipPlannerState> | undefined
        if (incoming?.builds && incoming.activeBuildId) {
          const builds = Object.fromEntries(Object.entries(incoming.builds).map(([id, build]) => [id, migrateBuild(build)]))
          // buildOrder is absent in every file saved before reordering
          // existed; reconciling rather than trusting it also covers a build
          // added or removed by a hand-edited/older-version file.
          return { ...current, activeBuildId: incoming.activeBuildId, builds, buildOrder: reconcileBuildOrder(incoming.buildOrder, builds), hydrated: true }
        }
        return { ...current, ...freshState(), hydrated: true }
      }
    }
  )
)
