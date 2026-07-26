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
  // third, `ShipStat_WarnManeuvrability: 0.6`, exists in the same sheet but isn't
  // applied here: maneuverability is an unbounded raw number in this planner's own
  // formula (see maneuverability() below), not a 0-1 ratio, and no consuming formula
  // for that constant was recoverable from the data alone — applying 0.6 to it
  // directly would be a guess, not a verified fact, so it's deliberately left uncolored.
  minIntegrity: 0.2,
  warnSystemSupport: 1.1,
  warnIntegrity: 0.5
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v))
}

/** clamp(2 - Requirement/Support, 1%, 100%). Support<=0 is not covered by the source (never observed at 0 support with parts installed); treated as 100% with no requirement, 1% floor otherwise, as the closest reading of the formula's intent. */
export function systemEfficiency(support: number, requirement: number): number {
  if (support <= 0) return requirement <= 0 ? 1 : 0.01
  return clamp(2 - requirement / support, 0.01, 1)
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

export function maneuverability(steeringStrengthSum: number, shipWeight: number): number {
  if (shipWeight <= 0) return 0
  return (C.maneuverabilityScale * steeringStrengthSum) / Math.pow(shipWeight, C.maneuverabilityWeightPower)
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

/** Requirement has actually exceeded Support — systemEfficiency() is already measurably below 1 at this point, a real effect, not just a UI alert. */
export function isSystemSupportCritical(support: number, requirement: number): boolean {
  return requirement > support
}

/** Support/Requirement has dropped under the game's own `ShipStat_WarnSystemSupport` safety-margin ratio (support is less than 1.1x requirement) but hasn't yet crossed into an actual deficit. */
export function isSystemSupportWarning(support: number, requirement: number): boolean {
  if (isSystemSupportCritical(support, requirement)) return false
  if (requirement <= 0) return false
  return support < requirement * C.warnSystemSupport
}
