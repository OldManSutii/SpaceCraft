import permitsJson from './data/permits.json'
import { ITEMS } from './data'
import { recipeKey } from './dataAccess'

/**
 * Permits — the character-level unlocks that grant whole groups of recipes at
 * once, as distinct from Blueprints, which are individual items granting one
 * recipe each. See docs/V2-ROADMAP.md for the full CDB derivation.
 *
 * The distinction matters because it was previously possible to mark one
 * Levinium hull piece unowned while leaving its siblings owned — impossible in
 * game, where a single "Very Light Alloys" permit grants all of them.
 */
export interface PermitDef {
  id: string
  /**
   * Display name, or null for a *derived* permit. The two are perfectly
   * correlated in the game data and the correlation is asserted at generation
   * time: every nameless permit carries an item requirement, and no named one
   * does.
   */
  name: string | null
  /**
   * Purchase price in **credits**, not experience — the game shows it against
   * its own credits icon. A cost of 0 does not mean free: those permits are
   * earned rather than bought (by experience, by holding several other
   * permits, by gathering a resource), so no price is displayed for them.
   */
  cost: number
  /**
   * True for permits the game auto-grants rather than showing in its tech
   * tree — they trigger on possessing an item (`P_Iron` on an Iron Nugget)
   * and never appear to the player as permits. Resolved automatically here
   * rather than being user-togglable, which is why the Permit Manager lists
   * only the named ones.
   */
  derived: boolean
  requiresPermits: string[]
  /**
   * Materials that trigger a derived permit. Recorded for display only:
   * resolution treats them as always satisfiable, since a planner can't know
   * what you've encountered and any of them can simply be gone and gathered.
   */
  requiresItems: string[]
  /**
   * Character attribute thresholds, e.g. "Exploration 6" — display only.
   * The four faction "Experimental Sponsorship" permits are earned by rank
   * rather than bought from the tree, which the game marks by pairing the
   * attribute with a sentinel `Locked` permit; that sentinel is stripped at
   * generation time, since treating it as a real prerequisite would make
   * those four permanently unsatisfiable.
   */
  requiresAttributes: string[]
  /**
   * The game labels this permit itself `[NOT IMPL]`. Kept in the tree so
   * prerequisite chains stay complete, but never offered to the user — a
   * permit that doesn't exist yet isn't one you can have earned.
   */
  notImplemented: boolean
  recipeKeys: string[]
}

/**
 * Includes a handful of permits that grant no recipe we model but sit
 * between two that do (P_Technology1) — the tree has to be complete or
 * prerequisite resolution silently fails at the holes.
 */
export const PERMITS = (permitsJson as { permits: PermitDef[] }).permits
export const PERMITS_BY_ID: Record<string, PermitDef> = Object.fromEntries(PERMITS.map((p) => [p.id, p]))

/** The 45 permits a player actually earns and can toggle — everything else resolves from these. */
export const SELECTABLE_PERMITS = PERMITS.filter((p) => !p.derived && !p.notImplemented)

/** recipeKey -> ids of every permit granting it (a recipe can have more than one route). */
export const PERMITS_BY_RECIPE_KEY: Record<string, string[]> = (() => {
  const out: Record<string, string[]> = {}
  for (const p of PERMITS) for (const rk of p.recipeKeys) (out[rk] ??= []).push(p.id)
  return out
})()

/**
 * Whether a permit is held, given the set of selectable permits the user has.
 *
 * A derived permit is satisfied when its permit prerequisites are — owning
 * "Ship of Steel" is what makes Thermal Steel hull pieces craftable, without
 * `P_ThermalPlating` ever being shown. Item prerequisites are ignored (see
 * PermitDef.requiresItems). `seen` guards against a cycle in the data rather
 * than assuming the tree is well-formed.
 */
export function isPermitSatisfied(id: string, ownedPermits: ReadonlySet<string>, seen: Set<string> = new Set()): boolean {
  if (ownedPermits.has(id)) return true
  const permit = PERMITS_BY_ID[id]
  if (!permit || !permit.derived || seen.has(id)) return false
  seen.add(id)
  // Requires *all* prerequisites, and a derived permit with none (no permit
  // requirement, only an item one) is satisfied outright — that's the
  // "discover the ore" case, which a planner can't gate on.
  return permit.requiresPermits.every((req) => isPermitSatisfied(req, ownedPermits, seen))
}

/**
 * Every permit implied by owning `id`, itself included — used to keep the
 * tree consistent, since the game makes you buy the whole chain. Owning
 * "Better Titanium" without "Ship of Steel" underneath it is not a reachable
 * state, so the Permit Manager never lets you express it.
 */
export function permitWithPrerequisites(id: string, acc: Set<string> = new Set()): Set<string> {
  if (acc.has(id)) return acc
  acc.add(id)
  for (const req of PERMITS_BY_ID[id]?.requiresPermits ?? []) permitWithPrerequisites(req, acc)
  return acc
}

/** Every selectable permit that depends on `id`, transitively — dropped alongside it when it's unowned. */
export function permitDependents(id: string): Set<string> {
  const out = new Set<string>()
  let changed = true
  while (changed) {
    changed = false
    for (const p of PERMITS) {
      if (out.has(p.id) || p.id === id) continue
      if (p.requiresPermits.some((req) => req === id || out.has(req))) {
        out.add(p.id)
        changed = true
      }
    }
  }
  return out
}

/**
 * Resolves the flat "which recipes can I make" set every consumer already
 * reads, from the two things the user actually controls.
 *
 * Keeping this shape means the ~20 existing call sites (auto-selection,
 * Ship Planner catalog filtering, ownership badges) need no change at all —
 * the split is entirely below them.
 */
export function resolveOwnedRecipeKeys(ownedPermits: ReadonlySet<string>, ownedBlueprints: ReadonlySet<string>): Set<string> {
  const owned = new Set<string>()
  for (const [name, item] of Object.entries(ITEMS)) {
    item.recipes.forEach((recipe, i) => {
      const key = recipeKey(name, i)
      switch (recipe.unlockSource) {
        case 'blueprint':
          if (ownedBlueprints.has(key)) owned.add(key)
          break
        case 'permit':
          if ((PERMITS_BY_RECIPE_KEY[key] ?? []).some((pid) => isPermitSatisfied(pid, ownedPermits))) owned.add(key)
          break
        default:
          // 'default' is available from the start; 'cannotUnlock' and
          // 'noKnownSource' are gated by Recipe.tier and the "Show
          // unobtainable items" toggle instead, so ownership shouldn't
          // double-gate them into looking un-craftable as well.
          owned.add(key)
      }
    })
  }
  return owned
}

/** Every blueprint-sourced recipe key — the Blueprint Manager's whole scope now. */
export function allBlueprintRecipeKeys(): string[] {
  const keys: string[] = []
  for (const [name, item] of Object.entries(ITEMS)) {
    item.recipes.forEach((recipe, i) => {
      if (recipe.unlockSource === 'blueprint') keys.push(recipeKey(name, i))
    })
  }
  return keys
}
