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
  maneuverabilityWeightPower: 1.5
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
