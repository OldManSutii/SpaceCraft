import { create } from 'zustand'
import { useBlueprintOwnershipStore } from '../features/craftingCalculator/blueprintStore'

/**
 * Whether a recipe should be shown given its ownership state and the
 * current "hide unowned" preference. Pure so it's testable without a React
 * renderer — the hook below is a thin wrapper around this plus the two
 * Zustand stores it reads from.
 */
export function isRecipeVisible(owned: boolean, hideUnowned: boolean): boolean {
  return owned || !hideUnowned
}

interface HideUnownedState {
  hideUnowned: boolean
  toggleHideUnowned: () => void
}

/**
 * Shared, session-only "hide unowned recipes" preference — deliberately not
 * persisted, and shared (not per-feature) across both Crafting Calculator
 * and Base Planner, since it's the same underlying "only show recipes I can
 * actually use" intent in either tool.
 */
export const useHideUnownedStore = create<HideUnownedState>((set) => ({
  hideUnowned: false,
  toggleHideUnowned: () => set((s) => ({ hideUnowned: !s.hideUnowned }))
}))

/**
 * Reusable recipe-ownership display primitive (roadmap foundational task
 * #6). Both Crafting Calculator's ItemCard/RecipeBlock and Base Planner's
 * per-building recipe picker should import this instead of each rolling
 * their own flagging UI — it deliberately flags unowned recipes rather than
 * gating on them, with an opt-in hide toggle, per the "flag, don't gate"
 * requirement.
 */
export function useOwnedRecipes(): {
  isOwned: (key: string) => boolean
  isVisible: (key: string) => boolean
  hideUnowned: boolean
  toggleHideUnowned: () => void
} {
  const ownedRecipeKeys = useBlueprintOwnershipStore((s) => s.ownedRecipeKeys)
  const hideUnowned = useHideUnownedStore((s) => s.hideUnowned)
  const toggleHideUnowned = useHideUnownedStore((s) => s.toggleHideUnowned)

  return {
    isOwned: (key) => ownedRecipeKeys.has(key),
    isVisible: (key) => isRecipeVisible(ownedRecipeKeys.has(key), hideUnowned),
    hideUnowned,
    toggleHideUnowned
  }
}
