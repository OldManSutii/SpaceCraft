import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import { createElectronStorage } from '../../store/persist'
import { ITEMS } from './data'
import { recipeKey, isRecipeAvailable, isRecipeSelfReferential, recipeGain, bestRecipeIndex } from './dataAccess'
import {
  SELECTABLE_PERMITS,
  allBlueprintRecipeKeys,
  permitDependents,
  permitWithPrerequisites,
  resolveOwnedRecipeKeys
} from './permits'
import { dropOnlyPatches } from '../shipPlanner/patchAvailability'

/** Every recipe key that currently exists across all items, in items.json order. */
export function allRecipeKeys(): string[] {
  const keys: string[] = []
  for (const itemName of Object.keys(ITEMS)) {
    ITEMS[itemName].recipes.forEach((_, i) => keys.push(recipeKey(itemName, i)))
  }
  return keys
}

/**
 * Recipe availability, split by how the game actually grants it (see
 * permits.ts). The user controls two things — which Permits their character
 * has, and which Blueprint items they hold — and `ownedRecipeKeys` is derived
 * from both.
 *
 * Derived rather than stored so the invariant is structural: a Permit grants
 * all of its recipes or none, so "Levinium 4x3x2 unowned while 6x3x2 is
 * owned" can't be represented at all, let alone reached through the UI. That
 * inconsistency was expressible before, and is what prompted the split.
 *
 * `ownedRecipeKeys` keeps its old shape and name deliberately: ~20 call sites
 * across auto-selection, the Ship Planner catalog and the ownership badges
 * read it, and none of them need to care about the split.
 */
interface BlueprintOwnershipStore {
  ownedPermits: Set<string>
  ownedBlueprints: Set<string>
  /**
   * Patch keys for patches with no craftable route — every Weapon/Shield
   * patch plus the tier-III ones — which the player obtains as drops. Held
   * here rather than in a store of their own so patch ownership sits beside
   * every other kind and rides along with backup/restore for free. Kept
   * separate from `ownedBlueprints` because these key on a patch, not a
   * recipe: there is no recipe to key on. See patchLogic.patchSource.
   */
  ownedDropPatches: Set<string>
  /**
   * Corporation licence ids (see basePlanner/corpLicenses.ts). Held here
   * alongside every other kind of ownership so they ride along with
   * backup/restore for free, but kept out of `derive()` — a licence grants a
   * numeric effect, not recipes, so it never touches `ownedRecipeKeys`.
   *
   * Defaults to **empty**, unlike permits and blueprints: those default to
   * "all owned" so a fresh install shows the full catalog, whereas a corp
   * licence changes a base's footprint budget, and silently handing out
   * capacity nobody has bought would quietly make invalid layouts look valid.
   */
  ownedCorpLicenses: Set<string>
  /** Derived from the two above on every mutation — never written directly. */
  ownedRecipeKeys: Set<string>
  hydrated: boolean

  isOwned: (key: string) => boolean
  isPermitOwned: (permitId: string) => boolean
  /** Sets a permit, keeping the tech tree consistent: owning one owns its prerequisites, disowning one disowns everything that depends on it. */
  setPermitOwned: (permitId: string, owned: boolean) => void
  setOwned: (key: string, owned: boolean) => void
  toggleOwned: (key: string) => void
  markAllOwned: () => void
  markAllUnowned: () => void
  markAllPermitsOwned: () => void
  markAllPermitsUnowned: () => void
  isCorpLicenseOwned: (licenseId: string) => boolean
  setCorpLicenseOwned: (licenseId: string, owned: boolean) => void
  isDropPatchOwned: (patchKey: string) => boolean
  setDropPatchOwned: (patchKey: string, owned: boolean) => void
  markAllDropPatchesOwned: () => void
  markAllDropPatchesUnowned: () => void
}

const allPermitIds = (): string[] => SELECTABLE_PERMITS.map((p) => p.id)
/** Imported lazily inside the function to avoid a cycle: patchLogic reads this store. */
const allDropPatchKeys = (): string[] => dropOnlyPatches().map((p) => p.key)

function derive(ownedPermits: Set<string>, ownedBlueprints: Set<string>): Pick<BlueprintOwnershipStore, 'ownedPermits' | 'ownedBlueprints' | 'ownedRecipeKeys'> {
  return { ownedPermits, ownedBlueprints, ownedRecipeKeys: resolveOwnedRecipeKeys(ownedPermits, ownedBlueprints) }
}

export const useBlueprintOwnershipStore = create<BlueprintOwnershipStore>()(
  persist(
    (set, get) => ({
      ...derive(new Set(allPermitIds()), new Set(allBlueprintRecipeKeys())),
      ownedDropPatches: new Set(allDropPatchKeys()),
      ownedCorpLicenses: new Set(),
      hydrated: false,

      isOwned: (key) => get().ownedRecipeKeys.has(key),
      isPermitOwned: (permitId) => get().ownedPermits.has(permitId),
      isCorpLicenseOwned: (licenseId) => get().ownedCorpLicenses.has(licenseId),
      setCorpLicenseOwned: (licenseId, owned) =>
        set((st) => {
          const next = new Set(st.ownedCorpLicenses)
          if (owned) next.add(licenseId)
          else next.delete(licenseId)
          return { ownedCorpLicenses: next }
        }),
      isDropPatchOwned: (patchKey) => get().ownedDropPatches.has(patchKey),
      setDropPatchOwned: (patchKey, owned) =>
        set((st) => {
          const next = new Set(st.ownedDropPatches)
          if (owned) next.add(patchKey)
          else next.delete(patchKey)
          return { ownedDropPatches: next }
        }),
      markAllDropPatchesOwned: () => set({ ownedDropPatches: new Set(allDropPatchKeys()) }),
      markAllDropPatchesUnowned: () => set({ ownedDropPatches: new Set() }),

      setPermitOwned: (permitId, owned) =>
        set((st) => {
          const next = new Set(st.ownedPermits)
          if (owned) {
            // The game makes you buy the whole chain, so owning a permit
            // without its prerequisites is not a reachable state.
            for (const id of permitWithPrerequisites(permitId)) next.add(id)
          } else {
            next.delete(permitId)
            for (const dep of permitDependents(permitId)) next.delete(dep)
          }
          // Derived permits are resolved, never stored.
          const selectable = new Set(allPermitIds())
          for (const id of [...next]) if (!selectable.has(id)) next.delete(id)
          return derive(next, st.ownedBlueprints)
        }),

      // Only blueprint-sourced recipes are individually ownable now; a permit
      // recipe passed here would be ignored by resolveOwnedRecipeKeys anyway,
      // so it's dropped explicitly rather than stored and silently lost.
      setOwned: (key, owned) =>
        set((st) => {
          const next = new Set(st.ownedBlueprints)
          if (owned) next.add(key)
          else next.delete(key)
          return derive(st.ownedPermits, next)
        }),

      toggleOwned: (key) => get().setOwned(key, !get().isOwned(key)),

      markAllOwned: () => set((st) => derive(st.ownedPermits, new Set(allBlueprintRecipeKeys()))),
      markAllUnowned: () => set((st) => derive(st.ownedPermits, new Set())),
      markAllPermitsOwned: () => set((st) => derive(new Set(allPermitIds()), st.ownedBlueprints)),
      markAllPermitsUnowned: () => set((st) => derive(new Set(), st.ownedBlueprints))
    }),
    {
      name: 'blueprintOwnership',
      storage: createJSONStorage(createElectronStorage),
      partialize: (s) => ({
        ownedPermits: Array.from(s.ownedPermits),
        ownedBlueprints: Array.from(s.ownedBlueprints),
        ownedDropPatches: Array.from(s.ownedDropPatches),
        ownedCorpLicenses: Array.from(s.ownedCorpLicenses)
      }),
      merge: (persisted, current) => {
        const saved = persisted as
          | { ownedPermits?: string[]; ownedBlueprints?: string[]; ownedRecipeKeys?: string[]; ownedDropPatches?: string[]; ownedCorpLicenses?: string[] }
          | undefined
        // Absent in every format before drop patches existed. Defaulting to
        // "all owned" matches this store's own fresh-install default and
        // keeps an upgrade from silently emptying a player's patch options.
        const ownedDropPatches = new Set(saved?.ownedDropPatches ?? allDropPatchKeys())
        // Empty on every older format, and on a fresh install — see
        // ownedCorpLicenses' own doc comment for why this one doesn't
        // default to "all owned" the way the others do.
        const ownedCorpLicenses = new Set(saved?.ownedCorpLicenses ?? [])

        if (saved?.ownedPermits || saved?.ownedBlueprints) {
          return { ...current, ...derive(new Set(saved.ownedPermits ?? []), new Set(saved.ownedBlueprints ?? [])), ownedDropPatches, ownedCorpLicenses, hydrated: true }
        }

        if (saved?.ownedRecipeKeys) {
          // Migrating the pre-Permit format, which stored one flat set of
          // recipe keys. Blueprint recipes carry across directly. A permit
          // is taken as owned only if *every* recipe it granted was marked
          // owned: anything less means the old data expressed a state the
          // permit model can't (some Levinium hulls but not others), and
          // assuming "owned" there would silently hand back recipes the user
          // had deliberately un-marked.
          const old = new Set(saved.ownedRecipeKeys)
          const ownedBlueprints = new Set(allBlueprintRecipeKeys().filter((k) => old.has(k)))
          const ownedPermits = new Set(
            SELECTABLE_PERMITS.filter((p) => p.recipeKeys.length > 0 && p.recipeKeys.every((k) => old.has(k))).map((p) => p.id)
          )
          return { ...current, ...derive(ownedPermits, ownedBlueprints), ownedDropPatches, ownedCorpLicenses, hydrated: true }
        }

        // No persisted file at all (fresh install) -> everything owned, the
        // same default this store has always had.
        return { ...current, ...derive(new Set(allPermitIds()), new Set(allBlueprintRecipeKeys())), ownedDropPatches, ownedCorpLicenses, hydrated: true }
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
