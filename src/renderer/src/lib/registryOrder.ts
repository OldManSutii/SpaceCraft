/**
 * Display-order helpers for the three "registry" stores — base layouts, ship
 * builds and crafting plans. Each keeps its items in a `Record<id, T>`, whose
 * key order is insertion order and can't be rearranged, so the order the user
 * sees lives beside it as an array of ids.
 *
 * Shared rather than reimplemented per feature: the reconcile rules below are
 * the whole reason adding an order array to an already-persisted store is
 * safe, and three subtly different versions of them would defeat that.
 */

/**
 * The saved order, made consistent with the items that actually exist.
 *
 * Forgiving in three specific ways, each load-bearing:
 * - ids no longer present are dropped (an item was deleted elsewhere)
 * - repeated ids are deduped (a repeat renders the same item twice and makes
 *   React warn on the duplicate key)
 * - items the saved order never mentioned are appended
 *
 * That last clause is what lets an order array be introduced to a store that
 * has already been persisted without one: `undefined` reconciles to every
 * known id, in `Record` key order, which is exactly what was shown before.
 */
export function reconcileOrder(saved: string[] | undefined, items: Record<string, unknown>): string[] {
  const known = new Set(Object.keys(items))
  const seen = new Set<string>()
  const out: string[] = []
  for (const id of saved ?? []) {
    if (!known.has(id) || seen.has(id)) continue
    seen.add(id)
    out.push(id)
  }
  for (const id of Object.keys(items)) if (!seen.has(id)) out.push(id)
  return out
}

/**
 * The next free `"<label> N"` name for a registry — "Base Layout 3",
 * "Crafting Plan 2", "Ship Loadout 1".
 *
 * Scans for the lowest unused number rather than using `items.length + 1`,
 * which collides the moment anything has been deleted: with "Plan 1" and
 * "Plan 3" present, length+1 offers "Plan 3" again. Names aren't unique keys
 * (ids are), so a collision isn't corrupting — just confusing, and avoidable.
 */
export function nextRegistryName(label: string, existingNames: string[]): string {
  const taken = new Set(existingNames.map((n) => n.trim().toLowerCase()))
  let n = 1
  while (taken.has(`${label} ${n}`.toLowerCase())) n += 1
  return `${label} ${n}`
}

/** Moves one id from `from` to `to`, returning the original array unchanged if either index is out of range. */
export function moveInOrder(order: string[], from: number, to: number): string[] {
  if (from < 0 || from >= order.length || to < 0 || to >= order.length || from === to) return order
  const next = order.slice()
  const [id] = next.splice(from, 1)
  next.splice(to, 0, id)
  return next
}

/**
 * Inserts `id` directly after `afterId` rather than at the end — the placement
 * a duplicate wants, since a copy is a variant of the thing it came from and
 * the picker should read that way without the user reordering it. Appends when
 * `afterId` isn't in the order.
 */
export function insertAfter(order: string[], id: string, afterId: string): string[] {
  const next = order.slice()
  const at = next.indexOf(afterId)
  next.splice(at < 0 ? next.length : at + 1, 0, id)
  return next
}
