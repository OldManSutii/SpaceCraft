import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import { createElectronStorage } from '../../store/persist'
import { ITEMS } from './data'
import { recipeKey, isRecipeAvailable, isRecipeSelfReferential, recipeGain, bestRecipeIndex } from './dataAccess'

/** Every recipe key that currently exists across all items, in items.json order. */
export function allRecipeKeys(): string[] {
  const keys: string[] = []
  for (const itemName of Object.keys(ITEMS)) {
    ITEMS[itemName].recipes.forEach((_, i) => keys.push(recipeKey(itemName, i)))
  }
  return keys
}

interface BlueprintOwnershipStore {
  ownedRecipeKeys: Set<string>
  hydrated: boolean

  isOwned: (key: string) => boolean
  setOwned: (key: string, owned: boolean) => void
  toggleOwned: (key: string) => void
  markAllOwned: () => void
  markAllUnowned: () => void
}

export const useBlueprintOwnershipStore = create<BlueprintOwnershipStore>()(
  persist(
    (set, get) => ({
      ownedRecipeKeys: new Set(allRecipeKeys()),
      hydrated: false,

      isOwned: (key) => get().ownedRecipeKeys.has(key),

      setOwned: (key, owned) =>
        set((st) => {
          const next = new Set(st.ownedRecipeKeys)
          if (owned) next.add(key)
          else next.delete(key)
          return { ownedRecipeKeys: next }
        }),

      toggleOwned: (key) => get().setOwned(key, !get().isOwned(key)),

      markAllOwned: () => set({ ownedRecipeKeys: new Set(allRecipeKeys()) }),
      markAllUnowned: () => set({ ownedRecipeKeys: new Set() })
    }),
    {
      name: 'blueprintOwnership',
      storage: createJSONStorage(createElectronStorage),
      partialize: (s) => ({ ownedRecipeKeys: Array.from(s.ownedRecipeKeys) }),
      merge: (persisted, current) => {
        const incoming = (persisted as { ownedRecipeKeys?: string[] } | undefined)?.ownedRecipeKeys
        // No persisted file yet (fresh install, or a user upgrading from a
        // version that predates blueprint ownership) -> default to every
        // current recipe owned, so nothing anyone was already relying on
        // suddenly looks unowned. A persisted-but-empty array (the user
        // explicitly ran markAllUnowned) is respected as-is, not treated as
        // "missing".
        const ownedRecipeKeys = incoming ? new Set(incoming) : new Set(allRecipeKeys())
        return { ...current, ownedRecipeKeys, hydrated: true }
      }
    }
  )
)

/**
 * Ownership-aware recipe selection for auto-selection/auto-plans (roadmap
 * Item 4): prefers the highest-gain recipe among owned, currently-available
 * ones. Falls back to the plain cost-based bestRecipeIndex() (ignoring
 * ownership) if the item has no owned recipe at all, so auto-selection never
 * silently produces nothing to show — the UI flags that fallback case via
 * OwnershipBadge on whichever recipe ends up selected, per "flag, don't
 * gate" rather than blocking here.
 *
 * Lives here rather than in dataAccess.ts to avoid a circular import: this
 * module already depends on dataAccess.ts, and dataAccess.ts's own
 * bestRecipeIndex() has no ownership concept and must stay ownership-agnostic
 * for that reason.
 */
/**
 * Whether the player owns *any* recipe for this item at all — unlike
 * bestOwnedRecipeIndex() below, this never falls back to "ignore ownership"
 * when none are owned; it's meant for callers that need to genuinely
 * exclude an item (e.g. Ship Planner's Auto-Fill, opt-in "only use parts I
 * own the recipe for"), not just flag it while still offering it.
 */
export function isItemOwned(name: string): boolean {
  const item = ITEMS[name]
  if (!item) return false
  const owned = useBlueprintOwnershipStore.getState().ownedRecipeKeys
  return item.recipes.some((_, i) => owned.has(recipeKey(name, i)))
}

export function bestOwnedRecipeIndex(name: string): number {
  const item = ITEMS[name]
  const owned = useBlueprintOwnershipStore.getState().ownedRecipeKeys
  let bestIdx = -1
  let bestGain = -Infinity
  item.recipes.forEach((r, i) => {
    // Same self-reference exclusion bestRecipeIndex applies (see
    // dataAccess.isRecipeSelfReferential) -- owning an unbottling blueprint
    // shouldn't make it the auto-picked production route either. If every
    // owned recipe is self-referential the ownership filter yields nothing
    // and this falls through to bestRecipeIndex below, as it already does
    // when nothing is owned.
    if (!isRecipeAvailable(r) || isRecipeSelfReferential(name, i) || !owned.has(recipeKey(name, i))) return
    const g = recipeGain(item, r)
    if (g > bestGain) {
      bestGain = g
      bestIdx = i
    }
  })
  return bestIdx === -1 ? bestRecipeIndex(name) : bestIdx
}
