import { useBlueprintOwnershipStore } from '../features/craftingCalculator/blueprintStore'
import { useSettingsStore } from '../store/settings'

/**
 * Whether a recipe should be shown given its ownership state and the
 * current "hide unowned" preference. Pure so it's testable without a React
 * renderer — the hook below is a thin wrapper around this plus the two
 * Zustand stores it reads from.
 */
export function isRecipeVisible(owned: boolean, hideUnowned: boolean): boolean {
  return owned || !hideUnowned
}

/**
 * Reusable recipe-ownership display primitive (roadmap foundational task
 * #6). Every consumer that needs to flag/hide unowned content -- Crafting
 * Calculator's ItemCard/RecipeBlock, Base Planner's recipe pickers, and
 * Ship Planner's part catalog -- imports this instead of each rolling its
 * own flagging UI. `hideUnowned` is a single, global, persisted preference
 * (Settings dialog, see store/settings.ts's hideUnownedRecipes) so toggling
 * it in one tool applies consistently everywhere, not per-feature.
 */
export function useOwnedRecipes(): {
  isOwned: (key: string) => boolean
  isVisible: (key: string) => boolean
  hideUnowned: boolean
  toggleHideUnowned: () => void
} {
  const ownedRecipeKeys = useBlueprintOwnershipStore((s) => s.ownedRecipeKeys)
  const hideUnowned = useSettingsStore((s) => s.hideUnownedRecipes)
  const setHideUnownedRecipes = useSettingsStore((s) => s.setHideUnownedRecipes)

  return {
    isOwned: (key) => ownedRecipeKeys.has(key),
    isVisible: (key) => isRecipeVisible(ownedRecipeKeys.has(key), hideUnowned),
    hideUnowned,
    toggleHideUnowned: () => setHideUnownedRecipes(!hideUnowned)
  }
}
