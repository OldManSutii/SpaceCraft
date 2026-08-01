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

import { isIntegrityCritical, MIN_INTEGRITY_PERCENT } from './shipFormulas'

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
 * `'The engine force is insufficient. Increase the engine's Force or decrease
 * Weight.'` — the game's own ship-editor message, sitting in the blocking
 * group of that catalog alongside the cockpit and power rules, not in the
 * `<warn>`-markup group with the three advisory ones.
 *
 * `shipFormulas.isUnderpowered()` has computed this since the first Ship
 * Planner round, but only ever to *colour* the Engine Force stat — it never
 * entered `validityIssues`, so Auto-Fill's repair phase could not see it and
 * had no reason to fit an engine at all. A player asking why a default
 * Auto-Fill run came back with zero power draw is what surfaced that: the
 * answer was an engineless ship, which the game would refuse to build.
 *
 * Effectively "a ship needs at least one engine", since any ship with weight
 * needs force to match it — but stated as the game states it, against
 * weight rather than as a part count, because that is the rule that actually
 * has to hold.
 */
/**
 * `LowIntegrity`: "Your ship's structural integrity is insufficient. Increase
 * Frame or decrease Weight." — the game's own ship-editor message, sitting in
 * the **blocking** group of that catalog (CDB `skill` sheet, id
 * `StationEditShip`) alongside `LowForce`, `LowPowerProduction` and
 * `LowPowerStorage`, all of which this file already enforces.
 *
 * This one was missed. `shipFormulas.isIntegrityCritical()` has computed the
 * same threshold since the first Ship Planner round, but only ever to
 * *colour* the Integrity stat red — it never entered `validityIssues`, so the
 * panel never said the build was unbuildable and, worse, Auto-Fill's repair
 * phase could not see it. A player reported a search result that met every
 * constraint they set and still couldn't be saved in game, needing one hull
 * piece removed; that is exactly this gap. Same class of bug, and same fix,
 * as `checkEngineForce` above.
 *
 * The floor is `ShipStatMinIntegrity` (0.2 → 20%), read through
 * `isIntegrityCritical` so the rule and the stat's own colouring can never
 * drift apart.
 */
export function checkMinIntegrity(integrityPercent: number, frame: number): ShipValidityIssue | null {
  // Frame 0 reads as 0% integrity, but that is a ship with no hull at all —
  // the module-slot and power rules already describe what's wrong with it far
  // more usefully than "integrity too low" would.
  if (frame <= 0 || !isIntegrityCritical(integrityPercent)) return null
  return {
    id: 'min-integrity',
    message: `Integrity ${integrityPercent.toFixed(1)}% is below the game's ${MIN_INTEGRITY_PERCENT}% floor — the ship can't be saved. Add Frame or cut Weight.`
  }
}

export function checkEngineForce(shipWeight: number, engineForce: number): ShipValidityIssue | null {
  if (shipWeight <= 0 || engineForce >= shipWeight) return null
  return {
    id: 'engine-force',
    message: `Engine Force ${Math.round(engineForce).toLocaleString()} t is below the ship's ${Math.round(shipWeight).toLocaleString()} t weight — the ship can't move. Add engine Force or cut weight.`
  }
}

/**
 * Total Power Storage must cover total Power Usage, because the game routes
 * *all* draw through the batteries — generation only refills them, it never
 * feeds a module directly. So generation exceeding usage is not sufficient,
 * and generation *below* usage is survivable: what matters is whether the
 * bank is deep enough to cover a draw at the instant it is demanded.
 *
 * Player's worked example: a ship drawing 510 to fly and a further 900 to
 * boost, with 2 Flywheel Batteries (1000 storage) and 2400 generation, flies
 * fine but cannot boost at all — the 1410 demand exceeds the 1000 bank and
 * fails immediately, generation notwithstanding.
 *
 * Compared against `ShipTotals.powerUsage`, which is the true total
 * (engines + boost + shield regen + mining + every other module), so the
 * check covers the worst case of everything drawing at once — matching the
 * example, where it is specifically the boost demand on top of the flight
 * demand that has to fit.
 *
 * Not from a `Low*` message: the CDB's `LowPowerStorage` only asserts
 * storage > 0 (checkPowerStorage above). This stricter rule is on the
 * player's direct confirmation of in-game behaviour.
 */
export function checkPowerStorageCoversUsage(powerStorage: number, powerUsage: number): ShipValidityIssue | null {
  if (powerUsage <= 0 || powerStorage >= powerUsage) return null
  return {
    id: 'power-storage-capacity',
    message: `Power Storage ${Math.round(powerStorage).toLocaleString()} is below total Power Usage ${Math.round(powerUsage).toLocaleString()} — all draw routes through the batteries, so the bank must cover it regardless of generation.`
  }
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
