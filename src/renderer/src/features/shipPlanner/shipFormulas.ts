/**
 * Ship-level rollup formulas, reverse-engineered from an external reference
 * tool's own client-side JS bundle and independently confirmed against a
 * direct export of the game's own data files (constant-for-constant match) — see
 * docs/V2-ROADMAP.md Item 1 for full provenance. These are not guesses —
 * every formula here was hand-verified against two documented live test
 * builds before being encoded (see shipFormulas.test.ts).
 *
 * Everything here consumes a `raw` bag of linearly-summed stats (every
 * numeric stat across every selected part, summed with no exceptions —
 * that blanket rule lives in shipLogic.ts, not here) and produces the
 * derived, non-linear ship-level stats the game actually shows.
 */

const C = {
  systemSupportNormalization: 2000,
  shipPointsCoeff: 0.24,
  shipPointsHullCoeff: 5,
  shipPointsSupportCoeff: 1,
  heatInterfaceScale: 350,
  heatInterfacePower: 0.62,
  integrityFactor: 0.0028,
  speedFactorThrustScale: 50,
  speedFactorForceScale: 3,
  speedFactorScale: 0.15,
  defaultSpaceSpeed: 10,
  spaceSpeedPower: 0.6,
  boostSpeedFactorScale: 0.1,
  boostSpeedFactorThrustScale: 50,
  defaultSpaceBoostSpeed: 5,
  spaceBoostSpeedPower: 0.5,
  multiThrustScale: 0.8,
  multiBoostThrustScale: 0.8,
  maneuverabilityScale: 280,
  maneuverabilityWeightPower: 1.5,
  // Warning-threshold constants, from the game's own `constant` sheet (data.cdb.json),
  // not reverse-engineered from a UI — see docs/V2-ROADMAP.md Item 1's "Post-v2.0
  // refinements" for how each is applied. `minIntegrity` is a confirmed hard floor
  // (`ShipStatMinIntegrity`); `warnSystemSupport`/`warnIntegrity` are confirmed
  // early-warning ratios (`ShipStat_WarnSystemSupport`/`ShipStat_WarnIntegrity`) — a
  // third, `ShipStat_WarnManeuvrability: 0.6`, exists in the same sheet. Still not
  // applied here (no consuming formula for it was recoverable from the data alone,
  // same caveat as before), but see `maneuverability()` below for the ×100 display
  // scale confirmed since it was written — if this is ever wired up, compare against
  // the *scaled* value (60, i.e. `0.6 * 100`), matching `isIntegrityWarning`'s own
  // convention of comparing against `warnIntegrity * 100`, not the raw ratio.
  //
  // System Support has no confirmed hard-block threshold: the game's own ship-editor
  // validation text catalog (CDB `skill` sheet, id `StationEditShip`) splits every
  // condition into a hard-blocking "Low*" kind and a non-blocking "Warn*" kind, and
  // `WarnSystemSupport`'s own text says a ship in this state is degraded (overheating,
  // reduced speed) but still describes recovering it, not that the ship is unbuildable —
  // matching direct player confirmation that a ship stays operable below 100% System
  // Efficiency. No distinct ratio for `LowSystemSupport` exists anywhere in the data, so
  // treating "Requirement > Support" as "critical" (as this file previously did) was an
  // unverified guess and has been removed — System Support now only ever renders the
  // single confirmed `warnSystemSupport` state.
  minIntegrity: 0.2,
  warnSystemSupport: 1.1,
  warnIntegrity: 0.5
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v))
}

/** The pre-clamp `2 - Requirement/Support` ratio behind systemEfficiency() — see its own doc comment for the clamped, display-facing version. Exposed separately for shipOptimizer.ts's Auto-Fill search: a greedy hill-climber steering by the *clamped* value goes blind deep inside the clamp's floor/ceiling (every candidate move looks identical once support is far enough below requirement that the clamped result is pinned at its 1% floor either way), so the search needs this unclamped, always-monotonic version to see a gradient there while still reporting success/failure against the real clamped value. Not itself a value to display anywhere. */
export function systemEfficiencyUnclamped(support: number, requirement: number): number {
  if (support <= 0) return requirement <= 0 ? 2 : -1e6
  return 2 - requirement / support
}

/** clamp(2 - Requirement/Support, 1%, 100%). Support<=0 is not covered by the source (never observed at 0 support with parts installed); treated as 100% with no requirement, 1% floor otherwise, as the closest reading of the formula's intent. */
export function systemEfficiency(support: number, requirement: number): number {
  if (support <= 0) return requirement <= 0 ? 1 : 0.01
  return clamp(2 - requirement / support, 0.01, 1)
}

/** Pre-clamp version of integrityFactor() -- same rationale as systemEfficiencyUnclamped() above, for shipOptimizer.ts's search. */
export function integrityFactorUnclamped(weight: number, frame: number): number {
  if (frame <= 0) return weight <= 0 ? 2 : -1e6
  return 2 - (C.integrityFactor * weight * weight) / frame
}

/** Shared helper behind Integrity% and Effective Hull. */
export function integrityFactor(weight: number, frame: number): number {
  if (frame <= 0) return 0
  return clamp(2 - (C.integrityFactor * weight * weight) / frame, 0, 2)
}

export function integrityPercent(weight: number, frame: number): number {
  return 100 * integrityFactor(weight, frame)
}

export function effectiveHull(hullRaw: number, weight: number, frame: number): number {
  return Math.floor(hullRaw * integrityFactor(weight, frame))
}

/** `requirementCounted = min(Requirement - SystemMalusForShipPoints, Support)`, systemMalusForShipPoints = raw sum of the "System Penalty" stat. */
export function shipPoints(effHull: number, requirement: number, support: number, systemMalusForShipPoints: number): number {
  const requirementCounted = Math.min(requirement - systemMalusForShipPoints, support)
  return Math.floor(C.shipPointsCoeff * (C.shipPointsHullCoeff * effHull + C.shipPointsSupportCoeff * requirementCounted))
}

/** Ship-level Heat Interface (MW/K) — NOT a linear sum of the raw per-part Parts Heat Interface stat, a concave power-law of that sum. */
export function heatInterfaceShip(partsHeatInterfaceSum: number): number {
  if (partsHeatInterfaceSum <= 0) return 0
  return C.heatInterfaceScale * Math.pow(partsHeatInterfaceSum, C.heatInterfacePower)
}

/** Sort descending, apply 0.8^i per position — a second (or third, ...) engine/booster only contributes a fraction of its rated thrust. Same rule for base Thrust and Boost Thrust. */
export function attenuatedThrust(individualThrustValues: number[]): number {
  const sorted = [...individualThrustValues].sort((a, b) => b - a)
  return sorted.reduce((sum, t, i) => sum + t * Math.pow(C.multiThrustScale, i), 0)
}

export function attenuatedBoostThrust(individualBoostThrustValues: number[]): number {
  const sorted = [...individualBoostThrustValues].sort((a, b) => b - a)
  return sorted.reduce((sum, t, i) => sum + t * Math.pow(C.multiBoostThrustScale, i), 0)
}

export function maxSpeed(attenuatedThrustTotal: number, engineForce: number, shipWeight: number, efficiency: number): number {
  const i = Math.max(0, C.speedFactorThrustScale * attenuatedThrustTotal + C.speedFactorForceScale * (engineForce - shipWeight))
  const factor = shipWeight === 0 ? 0 : (C.speedFactorScale * i) / shipWeight
  return (C.defaultSpaceSpeed * (1 + Math.pow(factor * efficiency, C.spaceSpeedPower))) / 2
}

export function maxBoostSpeed(baseMaxSpeed: number, attenuatedBoostThrustTotal: number, shipWeight: number): number {
  const j = shipWeight === 0 ? 0 : (C.boostSpeedFactorScale * (C.boostSpeedFactorThrustScale * attenuatedBoostThrustTotal)) / shipWeight
  return baseMaxSpeed + C.defaultSpaceBoostSpeed * Math.pow(j, C.spaceBoostSpeedPower)
}

/**
 * `maneuverabilityScale`/`maneuverabilityWeightPower` are exact matches for
 * the game's own `ShipManeuvrabilityScale`/`ShipManeuvrabilityWeightPower`
 * constants (confirmed directly against a real `data.cdb.json` export, not
 * just the external reference tool this file's other formulas were
 * originally sourced from) — the underlying physics formula was never wrong.
 * The ×100 here was: the golden regression build below (steeringStrengthSum
 * 8, weight 20) was only ever cross-checked against that external tool's own
 * output, never a real in-game screenshot, so its un-scaled 25.04 went
 * unquestioned. A real player-reported build (steeringStrengthSum 184,
 * weight 2908.8) showed 32.8 in the actual game UI, while this formula
 * without the ×100 computed 0.3284 -- a genuine display-percentage
 * conversion this planner was missing, not a wrong constant.
 */
export function maneuverability(steeringStrengthSum: number, shipWeight: number): number {
  if (shipWeight <= 0) return 0
  return (100 * C.maneuverabilityScale * steeringStrengthSum) / Math.pow(shipWeight, C.maneuverabilityWeightPower)
}

export function isUnderpowered(shipWeight: number, engineForce: number): boolean {
  return shipWeight > 0 && engineForce < shipWeight
}

/** Integrity has genuinely stopped functioning at full effect — `ShipStatMinIntegrity` in the game's own data, not a UI-only alert level. */
export function isIntegrityCritical(integrityPercent: number): boolean {
  return integrityPercent < C.minIntegrity * 100
}

/** Below `ShipStat_WarnIntegrity` but not yet at the hard floor — an early warning, not yet a real functional loss. */
export function isIntegrityWarning(integrityPercent: number): boolean {
  return integrityPercent < C.warnIntegrity * 100 && !isIntegrityCritical(integrityPercent)
}

/**
 * Support/Requirement has dropped under the game's own `ShipStat_WarnSystemSupport`
 * safety-margin ratio (support is less than 1.1x requirement) — covers the whole
 * range the real game flags via its non-blocking `WarnSystemSupport` message,
 * including once Requirement has actually exceeded Support (System Efficiency
 * measurably below 100%). There is no confirmed harder "critical" tier for this
 * stat — see the `C.warnSystemSupport` comment above — so this is the only
 * System Support status this planner renders.
 */
export function isSystemSupportWarning(support: number, requirement: number): boolean {
  if (requirement <= 0) return false
  return support < requirement * C.warnSystemSupport
}
