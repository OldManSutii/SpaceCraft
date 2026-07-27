import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import { createElectronStorage } from './persist'

/**
 * App-wide preferences, cross-cutting (not owned by any one feature). Today
 * this just gates visibility of items/recipes the game's own data tags
 * unlockType 3 (Cannot_Unlock) -- debug-only content and unimplemented
 * placeholder ship modules that no player can currently obtain. See
 * ItemDef.hidden / Recipe.tier in craftingCalculator/types.ts and
 * dataAccess.ts's isItemVisible()/isRecipeAvailable(). Off by default so
 * this content doesn't clutter search/browsing for everyone until someone
 * opts in (e.g. to reference stats on debug/future content).
 */
export interface SettingsState {
  hydrated: boolean
  showUnobtainable: boolean
  setShowUnobtainable: (value: boolean) => void
  /**
   * Whether unowned recipes/items are hidden outright instead of just
   * flagged (see components/useOwnedRecipes.ts's isRecipeVisible()) —
   * shared, global, and persisted across every consumer (Crafting
   * Calculator, Base Planner, Ship Planner's part catalog) so there's one
   * "only show what I actually own" preference, not a per-tool one. Off by
   * default, matching the app's default "flag, don't gate" convention.
   */
  hideUnownedRecipes: boolean
  setHideUnownedRecipes: (value: boolean) => void
}

function freshState(): { showUnobtainable: boolean; hideUnownedRecipes: boolean } {
  return { showUnobtainable: false, hideUnownedRecipes: false }
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      hydrated: false,
      ...freshState(),
      setShowUnobtainable: (value) => set({ showUnobtainable: value }),
      setHideUnownedRecipes: (value) => set({ hideUnownedRecipes: value })
    }),
    {
      name: 'settings',
      storage: createJSONStorage(createElectronStorage),
      partialize: (s) => ({ showUnobtainable: s.showUnobtainable, hideUnownedRecipes: s.hideUnownedRecipes }),
      merge: (persisted, current) => {
        const incoming = persisted as Partial<SettingsState> | undefined
        return { ...current, ...freshState(), ...incoming, hydrated: true }
      }
    }
  )
)
