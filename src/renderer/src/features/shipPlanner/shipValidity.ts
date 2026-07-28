/**
 * Ship-validity checks, reverse-engineered from the game's own ship-editor
 * validation catalog (CDB `skill` sheet, `StationEditShip`'s `texts` array —
 * the "Low*" message kinds specifically, each of which blocks saving the
 * ship in-game, as distinct from the non-blocking "Warn*" kinds handled in
 * shipFormulas.ts) plus the `itemTag` sheet's `InstallOnce` flag (bit 0 of
 * `flags`, confirmed via the sheet's own column schema: `"10:InstallOnce"`).
 * Every check here maps 1:1 to a real, confirmed hard-blocking rule, not an
 * invented convenience limit — see docs/V2-ROADMAP.md for full provenance.
 *
 * Deliberately NOT modeled here (see docs/V2-ROADMAP.md): `HanglingPieces`/
 * `CollidingPieces` (spatial connectivity/collision — this planner has no
 * spatial layout model, by original design), `TooManyItemTag` beyond FTL
 * Engine/Shield (no other itemTag in the source data carries the
 * InstallOnce flag), `InvalidName`/`MissingItems`/`MaximumShipsReached*`
 * (don't apply to a standalone cost/stats planner with no ship name,
 * inventory, or ownership concept).
 */

export interface ShipValidityIssue {
  id: string
  message: string
}

/**
 * `CockpitConsistency`: "A ship must have exactly ::count:: cockpit." The CDB
 * text is a template — `::count::` isn't resolved to a literal number
 * anywhere in the export — so the "exactly 1" here is the confirmed
 * in-game value from direct play, not something read off the raw data.
 */
export function checkCockpitCount(cockpitCount: number): ShipValidityIssue | null {
  if (cockpitCount === 1) return null
  return {
    id: 'cockpit-count',
    message:
      cockpitCount === 0
        ? 'No Cockpit added — a ship must have exactly 1.'
        : `${cockpitCount} Cockpit parts added — a ship must have exactly 1, not more.`
  }
}

/** `TooManyItemTag`, gated on the itemTag sheet's InstallOnce flag — grouped by ShipPartDef.installOnceTag ("FTL Engine" or "Shield"). */
export function checkInstallOnceCounts(countsByTag: Record<string, number>): ShipValidityIssue[] {
  const issues: ShipValidityIssue[] = []
  for (const [tag, count] of Object.entries(countsByTag)) {
    if (count > 1) issues.push({ id: `install-once-${tag}`, message: `${count} ${tag} parts added — a ship can't have more than 1.` })
  }
  return issues
}

/** `LowPowerProduction`: "A ship must have Power Production to operate. Add solar panels or a generator module." */
export function checkPowerProduction(totalPowerGeneration: number): ShipValidityIssue | null {
  if (totalPowerGeneration > 0) return null
  return { id: 'power-production', message: 'No power production — a ship needs a Solar Panel or Generator module to operate.' }
}

/** `LowPowerStorage`: "A ship must have Power Storage to operate. Add a battery module." */
export function checkPowerStorage(powerStorage: number): ShipValidityIssue | null {
  if (powerStorage > 0) return null
  return { id: 'power-storage', message: 'No power storage — a ship needs a Battery module to operate.' }
}

/**
 * The ship-part categories whose items are **internal modules**, and so each
 * occupy one hull module slot (see checkModuleSlots).
 *
 * Derived from the CDB `itemType` tree rather than judged by name: the type
 * `ShipModule` is literally named *"Internal Module"* and `ShipTool`
 * *"External Module"*, both sitting under `ShipElement` alongside
 * `ShipPart` (hull/cockpit/engine/wing/deco). Every one of our 114 catalog
 * parts resolves by name to exactly one of those branches, and every
 * category falls entirely within a single branch — no category is mixed —
 * so this list is a faithful restatement of the game's own classification,
 * not a hand-drawn line.
 *
 * For the record, the other branches: **external** (`ShipTool`) is Booster,
 * Heat Tools, Light, Mining Laser, Power Tools, Radar, Tool Special and
 * Weapon; **ShipPart** is Cockpit, Engine, Wing and Ship Decorative; and
 * Ammunition sits outside `ShipElement` entirely (under `AnyResource`).
 * None of those consume a module slot.
 */
export const INTERNAL_MODULE_CATEGORIES: ReadonlySet<string> = new Set([
  'Battery',
  'Control Module',
  'FTL Module',
  'Heat Module',
  'Inventory Module',
  'Module',
  'Power Generator',
  'Shield'
])

/**
 * Internal modules must each be installed in a hull module slot, and **every
 * hull piece provides exactly one, regardless of its size — except those
 * with no System Support, which provide none**.
 *
 * Player-confirmed in game, and deliberately scoped to hull pieces only: a
 * Cockpit or Wing can carry `SystemSupport > 0` and still provides no slot,
 * so the rule is "hull part with SystemSupport > 0", not "any part with
 * SystemSupport > 0". In the current data that predicate separates exactly
 * the 6 Solid frames (`sp: 0`, and confirmed slotless) from the other 44,
 * with no per-row tagging needed — the CDB simply omits `SystemSupport`
 * from `ShipHull_Platinum` rows.
 *
 * Unlike System Support itself this is a plain integer count, so satisfying
 * SP does not satisfy it: ten weightless Batteries cost 10 slots however
 * much SP headroom the hull has. That makes it the bound that finally caps
 * accumulation of weightless parts in Auto-Fill — another Battery needs
 * another hull piece, which has weight, which the Optimal FTL Engine cap
 * then bounds (see docs/V2-ROADMAP.md #22).
 *
 * Not sourced from a `Low*` message like the checks above — the CDB has no
 * slot attribute at all (its `ModuleSlot` id is only a UI background icon)
 * — so it's grouped with them as a hard rule on the player's direct
 * confirmation that the game blocks it.
 */
export function checkModuleSlots(slotsUsed: number, slotCapacity: number): ShipValidityIssue | null {
  if (slotsUsed <= slotCapacity) return null
  return {
    id: 'module-slots',
    message: `${slotsUsed} internal modules installed but only ${slotCapacity} module slot${slotCapacity === 1 ? '' : 's'} available — each hull piece with System Support provides 1.`
  }
}

/**
 * `MaxDecorativePointsExceeded`. Ship Decorative items spend `DecoPointsCost`
 * (normalized as `decorationPointsCost`) against the Hull's own
 * `ShipDecoSupport` capacity (`decorationCapacity`) — a real, previously
 * mislabeled distinction: Decorative items used to share the exact
 * `decorationCapacity` key with Hull, so their cost was silently added to
 * the capacity pool instead of consumed from it. See docs/V2-ROADMAP.md.
 */
export function checkDecorationCap(pointsUsed: number, capacity: number): ShipValidityIssue | null {
  if (pointsUsed <= capacity) return null
  return { id: 'decoration-cap', message: `${pointsUsed} Decoration Points used, exceeding this hull's ${capacity} DP capacity.` }
}
