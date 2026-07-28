import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import { createElectronStorage } from '../../store/persist'
import { dedupePatchFamilies, patchSlotsForKey, withPatchAssigned } from './patchLogic'

/**
 * The player's preferred default patches per ship part — "whenever I fit a
 * Large Solar Panel, put a Generator Patch: Power III on it".
 *
 * A cross-build *preference*, not part of any one build, so it lives in its
 * own persisted store rather than in ShipBuild: the point is that it applies
 * to every build, including ones Auto-Fill has not created yet. A build's own
 * `patches` allocations still win wherever they exist — this only supplies a
 * default for parts that have none.
 */
interface PatchLoadoutStore {
  /** Part key -> the patch keys to fit by default. Absent or empty means "no patches". */
  loadout: Record<string, string[]>
  hydrated: boolean

  patchesFor: (partKey: string) => string[]
  /** Toggles one patch, applying the same slot-cap and one-per-family rules the manual panel uses. */
  setPatch: (partKey: string, patchKey: string, on: boolean) => void
  clearPart: (partKey: string) => void
  clearAll: () => void
}

export const usePatchLoadoutStore = create<PatchLoadoutStore>()(
  persist(
    (set, get) => ({
      loadout: {},
      hydrated: false,

      patchesFor: (partKey) => get().loadout[partKey] ?? [],

      setPatch: (partKey, patchKey, on) =>
        set((st) => {
          const current = st.loadout[partKey] ?? []
          const next = on
            ? withPatchAssigned(current, patchKey, patchSlotsForKey(partKey))
            : current.filter((k) => k !== patchKey)
          const loadout = { ...st.loadout }
          // Don't keep an empty array around: "no default" and "a default of
          // nothing" are the same thing, and an absent key keeps the
          // persisted file to only what the player actually set.
          if (next.length === 0) delete loadout[partKey]
          else loadout[partKey] = next
          return { loadout }
        }),

      clearPart: (partKey) =>
        set((st) => {
          const loadout = { ...st.loadout }
          delete loadout[partKey]
          return { loadout }
        }),

      clearAll: () => set({ loadout: {} })
    }),
    {
      name: 'patchLoadout',
      storage: createJSONStorage(createElectronStorage),
      partialize: (s) => ({ loadout: s.loadout }),
      merge: (persisted, current) => {
        const saved = (persisted as { loadout?: Record<string, string[]> } | undefined)?.loadout ?? {}
        // Re-apply both invariants on load rather than trusting the file: a
        // loadout saved before a catalog change could exceed a part's slots
        // or hold two patches of one family, and every consumer downstream
        // assumes neither is possible.
        const loadout: Record<string, string[]> = {}
        for (const [partKey, keys] of Object.entries(saved)) {
          const legal = dedupePatchFamilies(keys).slice(0, patchSlotsForKey(partKey))
          if (legal.length > 0) loadout[partKey] = legal
        }
        return { ...current, loadout, hydrated: true }
      }
    }
  )
)
