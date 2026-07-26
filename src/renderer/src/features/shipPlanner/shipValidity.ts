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
