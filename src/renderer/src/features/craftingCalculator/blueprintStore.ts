import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import { createElectronStorage } from '../../store/persist'
import { ITEMS } from './data'
import { recipeKey } from './dataAccess'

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
