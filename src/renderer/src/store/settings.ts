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
  /**
   * Ship Planner: show the unrounded computed value for every stat that has
   * a confirmed game display transform (smartRound()/constFmt()/the floored
   * Heat Interface) instead of the game's own rounded/truncated text --
   * e.g. Maneuverability 37.9549 instead of the in-game "38.0". Exists
   * because those two rules were reverse-engineered from readings that
   * initially looked contradictory (see docs/V2-ROADMAP.md); seeing the raw
   * figure next to a real in-game reading is how a future mismatch gets
   * caught early instead of looking like a silent regression. Off by
   * default -- "what the game shows" is what a player actually wants day to
   * day, matching this app's normal display everywhere else.
   */
  showRawStats: boolean
  setShowRawStats: (value: boolean) => void
}

function freshState(): { showUnobtainable: boolean; hideUnownedRecipes: boolean; showRawStats: boolean } {
  return { showUnobtainable: false, hideUnownedRecipes: false, showRawStats: false }
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      hydrated: false,
      ...freshState(),
      setShowUnobtainable: (value) => set({ showUnobtainable: value }),
      setHideUnownedRecipes: (value) => set({ hideUnownedRecipes: value }),
      setShowRawStats: (value) => set({ showRawStats: value })
    }),
    {
      name: 'settings',
      storage: createJSONStorage(createElectronStorage),
      partialize: (s) => ({ showUnobtainable: s.showUnobtainable, hideUnownedRecipes: s.hideUnownedRecipes, showRawStats: s.showRawStats }),
      merge: (persisted, current) => {
        const incoming = persisted as Partial<SettingsState> | undefined
        return { ...current, ...freshState(), ...incoming, hydrated: true }
      }
    }
  )
)
