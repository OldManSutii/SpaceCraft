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
  // `ShipStatSpaceSpeedFactor`. Long written into maxSpeed() as a bare "/2"
  // denominator; it is really this constant appearing on both sides of
  // mediumTopSpeed(), which only became visible once the combat medium (0.3,
  // hence /1.3) gave a second case to compare against. Same arithmetic as
  // before for Space — 1 × X is X, and /(1+1) is /2.
  spaceSpeedFactor: 1,
  spaceSpeedPower: 0.6,
  // The combat medium, from the same three-constant pattern
  // (`ShipStatDefaultCombatSpeed`/`ShipStatCombatSpeedFactor`/
  // `ShipStatCombatSpeedPower`). Only reachable through Agility today — the
  // planner has no combat section — but it is a real stored ship stat.
  defaultCombatSpeed: 0.5,
  combatSpeedFactor: 0.3,
  combatSpeedPower: 0.6,
  // Agility, all from the game's own `constant` sheet and all read by
  // `ent.Unit.getAgility` — see agility() for the two terms that exist in the
  // formula but can never contribute in the shipped data.
  gainAgilityFromSpeed: 100,
  loseAgilityFromWeight: 0.008,
  // Acceleration, from `ShipStatAccelFactorMult`/`ShipStatAccelFactorPower`.
  accelFactorMult: 3,
  accelFactorPower: 0.5,
  /**
   * `1 / (∫ShipAccelCurve × 0.7)` — the whole curve term of Acceleration
   * Time, constant because the curve is, so the stat reduces to
   * `accelCurveCalibration / accelFactor`.
   *
   * Calibrated from a real in-game reading rather than derived, because the
   * curve's control-point encoding is undecoded (see accelerationTime()):
   * the reference ship reads **2.95 s** with an accelFactor of 1.1028927, so
   * this is `2.95 × 1.1028927`.
   *
   * That reading also *settles* the curve interpretation it couldn't be
   * derived from. Integrating the CDB's four control points linearly (or
   * with flat tangents — mathematically identical here) predicted 2.9540 s,
   * which displays as 2.95; Catmull-Rom predicted 2.9358 s, which would
   * display as 2.94. The observation matches the first and excludes the
   * second, so the 0.6% spread that blocked shipping this is now resolved,
   * by evidence rather than by picking one.
   */
  accelCurveCalibration: 2.95 * 1.1028927283143877,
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
  // early-warning ratios (`ShipStat_WarnSystemSupport`/`ShipStat_WarnIntegrity`).
  //
  // `warnManeuverability` (`ShipStat_WarnManeuvrability`) is now applied too. It was
  // held back for two rounds because 0.6 looked meaningless against a stat this
  // planner reports as ~25-34; the missing piece was the ×100 display scale found
  // later (see `maneuverability()`), which makes the game's raw value 0.34, not 34.
  // Compared against the *scaled* threshold (60), matching `isIntegrityWarning`'s
  // own convention of comparing against `warnIntegrity * 100` rather than the raw
  // ratio. Confirmed against a player screenshot of the in-game ship builder: a
  // real ship reading Maneuverability 34.1 renders that stat coloured, and 34.1 < 60.
  // Single-sided evidence — no screenshot of an *un*coloured maneuverability exists
  // yet, so the exact cutoff rests on the constant's name and on its two siblings
  // applying this way to their own stats, not on a bracketing observation.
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
  warnIntegrity: 0.5,
  warnManeuverability: 0.6
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v))
}

/**
 * The game's own integer-display rounding rule for stats flagged with a
 * `smartRound -> integer` `format_branch` in its `ui_display/attribute_display.csv`
 * (`ui.comp.$Attribute.smartRound`, confirmed from bytecode disassembly of a
 * real game build) — **not** round-to-nearest. Below 1 it's a ceiling
 * (`Math.ceil`); at or above 1 it's a floor (`Math.floor`), each nudged by a
 * small epsilon to swallow float noise at exact integers.
 *
 * For Agility (routinely negative, always < 1) this collapses to a plain
 * ceiling: -12.7873 displays as **-12**, not the -13 `Math.round` would give.
 * A single, uncorroborated in-game "-13" reading recorded during the original
 * investigation was the sole evidence for a missing formula term and drove
 * the whole `ignoredWeight`/`AgilityIgnoreWeightThroughEngineForce` chase —
 * that reading was a mis-record. The formula and all four Agility constants
 * were correct the whole time; only the final display step was wrong. Three
 * independent readings confirm the rule (see agility()'s doc comment and
 * shipFormulas.test.ts's golden tests).
 *
 * Also governs System Efficiency's display (65.8527% shows as **65%**, floor
 * not round) among 68 of the game's 236 `smartRound -> integer` attributes;
 * see `constFmt()` below for the game's other, magnitude-dependent branch,
 * and docs/V2-ROADMAP.md for which of this planner's stats use which.
 */
export function smartRound(v: number): number {
  return v < 1 ? Math.ceil(v - 1e-9) : Math.floor(v + 1e-9)
}

/**
 * `$Const.roundFloat` (findex 513) — the game's other integer-vs-decimal
 * display rule, for stats whose `attribute_display.csv` `format_branch` is
 * `Const.fmt(precision N)` rather than `smartRound -> integer`. Decompiled
 * verbatim (this planner's `precision` always matches the game's default of
 * 3, the only value seen in any checked row). Picks a decimal count from the
 * value's own magnitude — 2dp under 1 or at/above 100, 1dp in between (10 to
 * 99.9), roughly — then rounds to it; `constFmt()` additionally reproduces
 * `$Const.fmt`'s own "append .0 for a whole result" step so a value that
 * rounds exactly to an integer still reads as a decimal stat (`Force 5000`
 * displays `5,000.0`, not `5,000`).
 *
 * Verified against ten real, independently-computed values spanning three
 * orders of magnitude (0.0125 to 321,000) with zero mismatches — see
 * shipFormulas.test.ts. One data point (Maneuverability's real "38" in-game
 * reading, expected "38.0" from this rule) is the one place this couldn't be
 * fully closed: the *value* 38.0 is certain, but whether the game's own text
 * rendering keeps or drops that trailing zero is not — see the doc comment
 * on Maneuverability's own `<Stat>` in ShipTotalsPanel.tsx.
 */
function roundFloat(v: number, precision = 3): number {
  const sign = v < 0 ? -1 : 1
  v = Math.abs(v)
  if (Number.isNaN(v) || !Number.isFinite(v)) return v
  let d = Math.trunc(precision - Math.log10(v))
  if (d < 1) d = 2
  else if (d >= precision) d = precision - 1
  const m = 10 ** d
  const r = (Math.floor(v * m + 0.49999) * sign) / m
  return Math.abs(r) < 1e-10 ? 0 : r
}

/** `$Const.fmt` — `roundFloat()` plus its whole-number ".0" suffix and this codebase's usual thousands-grouping (unrelated to the game's own, which uses a different separator — see docs/V2-ROADMAP.md for why that's out of scope here). */
export function constFmt(v: number, precision = 3): string {
  const r = roundFloat(v, precision)
  const isWhole = Number.isInteger(r)
  return r.toLocaleString(undefined, { minimumFractionDigits: isWhole ? 1 : 0, maximumFractionDigits: precision })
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

/**
 * The one `speedFactor` every travel medium's top speed is derived from —
 * computed once in the game's own `calcStats` and shared, not recomputed per
 * medium. Confirmed by disassembly: a single `i = 50×thrust + 3×(force −
 * weight)` and a single `speedFactor *= efficiency` precede every speed
 * getter.
 */
function speedFactor(attenuatedThrustTotal: number, engineForce: number, shipWeight: number, efficiency: number): number {
  const i = Math.max(0, C.speedFactorThrustScale * attenuatedThrustTotal + C.speedFactorForceScale * (engineForce - shipWeight))
  return shipWeight === 0 ? 0 : ((C.speedFactorScale * i) / shipWeight) * efficiency
}

/**
 * Top speed in one travel medium:
 * `defaultSpeed × (1 + factorConst × speedFactor^power) / (1 + factorConst)`.
 *
 * The medium's own factor constant appears **twice** — scaling the powered
 * term and setting the denominator — which is why one medium's speed is not
 * a flat multiple of another's. Space's factor is 1, so its denominator is
 * the familiar `/2`; combat's is 0.3, giving `/1.3`. Assuming they only
 * differed by their default speeds is what made an earlier attempt at
 * `maxCombatSpeed` come out 2% low (0.4824 against a true 0.4919) — enough
 * to render Agility as -13 instead of -12 (see smartRound()).
 *
 * A useful consequence: at `speedFactor` 0 this collapses to
 * `defaultSpeed / (1 + factorConst)`, which is exactly the medium's floor
 * speed — see combatMinSpeed().
 */
function mediumTopSpeed(defaultSpeed: number, factorConst: number, power: number, factor: number): number {
  return (defaultSpeed * (1 + factorConst * Math.pow(factor, power))) / (1 + factorConst)
}

export function maxSpeed(attenuatedThrustTotal: number, engineForce: number, shipWeight: number, efficiency: number): number {
  const factor = speedFactor(attenuatedThrustTotal, engineForce, shipWeight, efficiency)
  return mediumTopSpeed(C.defaultSpaceSpeed, C.spaceSpeedFactor, C.spaceSpeedPower, factor)
}

/** Top speed inside the combat medium — the input to Agility, and a real stored ship stat (`logic.ShipStats` field #19), not a value invented for this planner. */
export function maxCombatSpeed(attenuatedThrustTotal: number, engineForce: number, shipWeight: number, efficiency: number): number {
  const factor = speedFactor(attenuatedThrustTotal, engineForce, shipWeight, efficiency)
  return mediumTopSpeed(C.defaultCombatSpeed, C.combatSpeedFactor, C.combatSpeedPower, factor)
}

/**
 * `ShipStatAccelFactorMult × (thrust / weight)^ShipStatAccelFactorPower` —
 * how hard the ship accelerates, before the engine response curve is applied.
 * Independently corroborated: the disassembly reports 1.102893 for the
 * reference ship, which back-solves to an attenuated thrust of 397.24 —
 * exactly this planner's own figure, arrived at from the opposite direction.
 */
export function accelFactor(attenuatedThrustTotal: number, shipWeight: number): number {
  if (shipWeight <= 0) return 0
  return C.accelFactorMult * Math.pow(attenuatedThrustTotal / shipWeight, C.accelFactorPower)
}

/**
 * Seconds to reach top speed:
 * `1 / (∫ShipAccelCurve × 0.7 × accelFactor)`.
 *
 * `ShipAccelCurve` is constant, so the whole integral term collapses to one
 * number (`accelCurveCalibration`) and the stat is just `k / accelFactor` —
 * heavier or less thrusty ships take proportionally longer.
 *
 * The constant is calibrated from one real in-game reading rather than
 * integrated from the curve directly: the curve *is* in the CDB export
 * (`ShipAccelCurve`, four control points from (0.0084, 0.2937) to (1.0016,
 * 0.4708)), but its encoding is six floats per key with a sentinel (-1e10)
 * and an unidentified mode field, and the disassembly session that recovered
 * the rest of this formula stopped short of decoding it. See
 * `C.accelCurveCalibration` for how the observation nevertheless settled
 * which interpolation the curve uses.
 *
 * Null only for a ship that cannot accelerate at all — no thrust, or no
 * weight to move.
 */
export function accelerationTime(attenuatedThrustTotal: number, shipWeight: number): number | null {
  if (C.accelCurveCalibration === null) return null
  const factor = accelFactor(attenuatedThrustTotal, shipWeight)
  return factor <= 0 ? null : C.accelCurveCalibration / factor
}

/** The combat medium's floor speed, `ShipStatDefaultCombatSpeed / (1 + ShipStatCombatSpeedFactor)` — what any ship does with no thrust at all. Both constants happen to make this 0.5/1.3 today; they are separate constants and would diverge if the game retuned either. */
function combatMinSpeed(): number {
  return C.defaultCombatSpeed / (1 + C.combatSpeedFactor)
}

/**
 * The game's Agility stat — its dodge chance in combat, and routinely
 * negative on a heavy ship, since it is a difference rather than a score:
 *
 * ```
 * 100 × (maxCombatSpeed − combatMinSpeed) + slipperyBonus − 0.008 × (weight − ignoredWeight)
 * ```
 *
 * Two terms are deliberately omitted, both confirmed absent rather than
 * assumed away:
 *
 * - `ignoredWeight` would be capped at `MaxWeightPercentIgnoredForAgility`
 *   (0.4) of the ship's weight, but it is sourced from an item attribute
 *   (`AgilityIgnoreWeightThroughEngineForce`) that **no item in the shipped
 *   data carries** — one occurrence across all 218 CDB sheets, its own
 *   definition row, re-confirmed absent against a later game build. It
 *   resolves to 0, so the cap is currently dead code and the weight penalty
 *   applies to raw weight.
 * - `GainAgilityFromSlippery` (+40) applies only under a stance flag that
 *   the game's **stats panel passes explicitly false**, while its HUD and
 *   combat leave it defaulted true. This planner matches the panel, so the
 *   bonus never applies here — the same ship reads -12 in the ship editor
 *   (via smartRound(), not a plain round — see its own doc comment) and
 *   +27.22 in combat under that stance. Worth knowing before comparing this
 *   figure against anything read off the HUD.
 */
export function agility(attenuatedThrustTotal: number, engineForce: number, shipWeight: number, efficiency: number): number {
  const combatSpeed = maxCombatSpeed(attenuatedThrustTotal, engineForce, shipWeight, efficiency)
  return C.gainAgilityFromSpeed * (combatSpeed - combatMinSpeed()) - C.loseAgilityFromWeight * shipWeight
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

/** The game's own `ShipStatMinIntegrity` floor as a display percentage — below this a ship cannot be saved (see shipValidity.checkMinIntegrity). */
export const MIN_INTEGRITY_PERCENT = C.minIntegrity * 100

/** Integrity has genuinely stopped functioning at full effect — `ShipStatMinIntegrity` in the game's own data, not a UI-only alert level. */
export function isIntegrityCritical(integrityPercent: number): boolean {
  return integrityPercent < C.minIntegrity * 100
}

/** Below `ShipStat_WarnIntegrity` but not yet at the hard floor — an early warning, not yet a real functional loss. */
export function isIntegrityWarning(integrityPercent: number): boolean {
  return integrityPercent < C.warnIntegrity * 100 && !isIntegrityCritical(integrityPercent)
}

/**
 * Below the game's own `ShipStat_WarnManeuvrability` — the ship still flies, it
 * just handles badly. Takes the ×100 display-scaled value this planner reports
 * everywhere (so 34.1, not 0.341) and scales the threshold to match.
 *
 * Warning only, never critical: unlike Integrity, the data has no second,
 * lower maneuverability constant to act as a hard floor, and the player
 * confirms a ship below this stays fully operable — degraded like System
 * Support rather than blocked. (The game itself appears to use one colour for
 * all of these; the amber/red split is this planner's own refinement.)
 */
export function isManeuverabilityWarning(maneuverabilityValue: number): boolean {
  return maneuverabilityValue < C.warnManeuverability * 100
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

/**
 * Heat/overheat simulation — ported from the same external reference tool's
 * client-side JS (its `J()`/`V()`/`Y()` functions) and cross-verified
 * constant-for-constant against a real `data.cdb.json` export's
 * `tuning_constants` sheet (`NaturalHeatPlanetAdjustScale`,
 * `NaturalHeatSpaceAdjustScale`, `ByproductHeatProdColdPlanetScale`,
 * `ByproductHeatDiffHotPlanetScale`, `ShipStatHeatInterfaceScale`,
 * `ShipStatHeatInterfacePower`, `OverheatTemperature`, `OverheatCooldown`) —
 * every constant below has a confirmed real-game counterpart. The reference
 * tool implements only a single Overheat threshold (no "time to freeze" or
 * Critical-tier equivalent) — this planner extends past the reference
 * tool's own scope with `CriticalHeatTemperature`/`ColdTemperature`/
 * `CriticalColdTemperature` (also confirmed `tuning_constants` entries), a
 * two-tier ladder on each side matching the game's real `st.HeatState`
 * runtime enum (`Normal`/`Overheat`/`CriticalHeat`/`Cold`/`Freeze`/
 * `CriticalCold`, pulled from compiled bytecode, no CastleDB equivalent).
 * `Freeze` is deliberately NOT modeled — no `FreezeTemperature`-style
 * constant exists anywhere in the exported CDB data (checked both the
 * consolidated `thermal_system` extract and the full raw export), so
 * there's no confirmed numeric threshold to place it at; it stays a real
 * in-game state name with no crossing point in this planner, rather than a
 * guessed value.
 *
 * Two temperature scales are in play throughout: "internal" simulation units
 * (what all the physics below actually operates in) and "display" °C (what
 * the player/UI sees) — displayTemperature()/internalTemperature() convert
 * between them and are each other's algebraic inverse.
 */
const HEAT = {
  naturalHeatSpaceAdjustScale: 7e-5,
  naturalHeatPlanetAdjustScale: 3.5e-5,
  byproductHeatProdColdPlanetScale: 0.4,
  byproductHeatDiffHotPlanetScale: 0.4,
  // NOT the CDB's own rounded `OverheatTemperature: 50` -- the reference
  // tool's simulation always compares against the precise internal value
  // internalTemperature(190) (~49.926), not the rounded display constant.
  // Using 50 directly here previously shifted every computed "time to
  // overheat" by a small but real amount (~0.15%) -- caught by regression
  // tests reproducing the reference tool's own worked examples exactly.
  //
  // KNOWN, UNRESOLVED AMBIGUITY (only real discrepancy found between the
  // reference tool and the CDB's own thermal_system extract -- every other
  // constant/formula/environment range matched exactly between the two
  // independent sources): CDB's `OverheatTemperature: 50` and the reference
  // tool's hardcoded `190` almost certainly describe the *same* underlying
  // threshold in two different unit spaces -- CDB's 50 looks like it's
  // already "internal" units, and displayTemperature(50) ≈ 190.48, which a
  // site author would plausibly round to "190" for a UI label. That reading
  // is unconfirmed, though (the CDB doesn't document which space its own
  // constant is in), so this is the site's *rounded* value run back through
  // internalTemperature(), not the CDB's own precise constant.
  // `190`/internalTemperature() was deliberately chosen over a hardcoded
  // `50` because the goal was replicating the reference tool's exact
  // reported numbers (confirmed against its own worked examples down to
  // 10+ significant figures -- see shipFormulas.test.ts and
  // docs/V2-ROADMAP.md's refinements #18 entry), not building the most
  // precise possible simulation from the raw game constant.
  //
  // IF a real in-game overheat ever measurably disagrees with what this
  // planner predicts (e.g. the game overheats sooner/later than this
  // planner's "Time to Overheat" says), try switching this single line to
  // a hardcoded internal-units `50` (i.e. skip the internalTemperature()
  // call at the point of use in simulateShipHeat() below and use `50 *
  // p.heatCapacity` directly) as the first thing to test -- that's the one
  // spot this planner already knows might not match the real game, and the
  // fix is a one-line, already-identified change, not a fresh investigation.
  overheatThresholdDisplay: 190,
  // CriticalHeatTemperature/ColdTemperature/CriticalColdTemperature, unlike
  // overheatThresholdDisplay above, have no reference-tool runtime value to
  // replicate (the tool never implements them) -- so these are used as
  // literal internal-units values straight from the CDB's tuning_constants,
  // under the same "CDB's raw constant is probably already internal units"
  // reading that overheatThresholdDisplay's own doc comment above lays out
  // (unconfirmed, same caveat applies here). If that reading is ever proven
  // wrong for Overheat, it's almost certainly wrong for these three too --
  // check together, not independently.
  criticalHeatThresholdInternal: 100,
  coldThresholdInternal: -25,
  criticalColdThresholdInternal: -100,
  simStepSeconds: 0.25,
  simMaxIterations: 600,
  wantedFPS: 60,
  // Thrust magnitude assumed when the ship is under power. Only consulted
  // when ShipHeatParams.inMotion is set -- a stationary ship contributes no
  // engine dissipation at all, see that field's own doc comment.
  assumedThrust: 1
}

export type ShipEnvironmentId = 'space' | 'frozen' | 'temperate' | 'hot' | 'veryHot'

interface ShipEnvironmentDef {
  id: ShipEnvironmentId
  label: string
  bucket: 'space' | 'planetCold' | 'planetHotOrDefault'
  internalMidpoint: number | null
  internalRange: { min: number; max: number } | null
}

/**
 * The exact 5 environments the reference tool's own dropdown exposes —
 * deliberately fewer than the CDB's full planet-temperature list (which also
 * has `PlanetCold1`/"Cold" -- the CDB's own note: "Please don't use. Does
 * not really work mechanically" -- plus `PlanetHot3`/"Inferno" and a
 * distinct "Dead Frozen" tier), none of which this planner exposes either,
 * matching the reference tool's scope.
 */
export const SHIP_ENVIRONMENTS: ShipEnvironmentDef[] = [
  { id: 'space', label: 'Space', bucket: 'space', internalMidpoint: null, internalRange: null },
  { id: 'frozen', label: 'Frozen', bucket: 'planetCold', internalMidpoint: -65, internalRange: { min: -75, max: -55 } },
  { id: 'temperate', label: 'Temperate', bucket: 'planetHotOrDefault', internalMidpoint: 0, internalRange: { min: -10, max: 10 } },
  { id: 'hot', label: 'Hot', bucket: 'planetHotOrDefault', internalMidpoint: 35, internalRange: { min: 30, max: 40 } },
  { id: 'veryHot', label: 'Very Hot', bucket: 'planetHotOrDefault', internalMidpoint: 65, internalRange: { min: 55, max: 75 } }
]

export const DEFAULT_SHIP_ENVIRONMENT: ShipEnvironmentId = 'temperate'

const SHIP_ENVIRONMENTS_BY_ID: Record<ShipEnvironmentId, ShipEnvironmentDef> = Object.fromEntries(
  SHIP_ENVIRONMENTS.map((e) => [e.id, e])
) as Record<ShipEnvironmentId, ShipEnvironmentDef>

export function shipEnvironmentDef(id: ShipEnvironmentId): ShipEnvironmentDef {
  return SHIP_ENVIRONMENTS_BY_ID[id]
}

/** Display-°C range for an environment's picker label, e.g. "Hot (35 to 47°C)". Space has no fixed equilibrium range. */
export function shipEnvironmentDisplayRange(id: ShipEnvironmentId): { min: number; max: number } | null {
  const range = shipEnvironmentDef(id).internalRange
  if (!range) return null
  return { min: Math.round(displayTemperature(range.min)), max: Math.round(displayTemperature(range.max)) }
}

/**
 * The display-°C external temperature a preset button applies: the *worst
 * case* that environment can present — its hottest edge for every band at or
 * above Temperate, its coldest edge for Frozen. Space has no external
 * temperature at all (its equilibrium target is a fixed 0 internal, see
 * heatStep), so it returns null.
 *
 * Worst-case rather than midpoint because real in-game measurements showed
 * the midpoint materially understates the hazard: a player reading two
 * different Very Hot planets recorded 328°C and 351°C near the surface,
 * against this planner's assumed 300°C midpoint. Only the band's own hot
 * edge can't flatter a build. The midpoint stays the *fallback* for a build
 * that has never had a temperature set (see resolveExternalTempC), so
 * existing saved builds don't silently change behaviour.
 */
export function shipEnvironmentPresetTempC(id: ShipEnvironmentId): number | null {
  const def = shipEnvironmentDef(id)
  if (!def.internalRange) return null
  const worst = def.bucket === 'planetCold' ? def.internalRange.min : def.internalRange.max
  return Math.round(displayTemperature(worst))
}

/**
 * The display-°C external temperature a build actually simulates against:
 * its own explicit override when set, otherwise the environment band's
 * midpoint. Null for Space, which has no external temperature (equilibrium
 * is a fixed 0 internal regardless).
 *
 * Real planets of the same band genuinely differ — a player measured 212°C
 * and 250°C at identical altitude on two different Very Hot planets — so an
 * exact per-planet temperature is the only way to model a specific trip
 * accurately. Altitude matters only insofar as it changes this number.
 */
export function resolveExternalTempC(id: ShipEnvironmentId, externalTempC?: number): number | null {
  const def = shipEnvironmentDef(id)
  if (def.internalMidpoint === null) return null
  if (externalTempC !== undefined && Number.isFinite(externalTempC)) return externalTempC
  return Math.round(displayTemperature(def.internalMidpoint) * 10) / 10
}

/** Internal simulation units -> display °C. Ported from the reference tool's `V()`. */
export function displayTemperature(internal: number): number {
  const quad = internal >= 0 ? 0.05927 : -0.00773
  return 17.3 + 0.5 * internal + quad * internal * internal
}

/** Display °C -> internal simulation units -- the algebraic inverse of displayTemperature(). Ported from the reference tool's `Y()`. */
export function internalTemperature(display: number): number {
  const quad = display >= 17.3 ? 0.05927 : -0.00773
  return (-0.5 + Math.sqrt(0.25 - 4 * quad * (17.3 - display))) / (2 * quad)
}

export interface ShipHeatParams {
  environment: ShipEnvironmentId
  heatCapacity: number
  heatInterface: number
  /**
   * The CDB `HeatGeneration` attribute ALONE (auto-activating heaters,
   * "active only if temperature < base temperature") -- NOT
   * `ActiveHeatGeneration`, which belongs in `activeToolHeat` below.
   * Confirmed from a full bytecode trace of `logic.ShipStats.calcStats`:
   * `stats.heatGeneration = ship.getAttribute("HeatGeneration")`, this one
   * attribute only. Feeds only the control term's warming branch (matching
   * its temperature-gated auto-heater role), never the unconditional
   * per-tick heat pool.
   */
  heatGeneration: number
  heatDissipation: number
  engineHeatDissipation: number
  /**
   * The game's per-tick "heat contributor" sum (Term B in the bytecode
   * trace, `Σ heatContributorGroups[].curValue`):
   * `Σ(active modules' ActiveHeatGeneration) + EngineHeatGeneration ×
   * |thrust| + (boosting ? BoosterHeatGeneration : 0)`. For this planner:
   * the summed `activeHeatGeneration` of parts toggled Active (the Active
   * toggle IS the skill-running gate), no engine term (no part in the
   * current export models `EngineHeatGeneration`), and no boost term (this
   * planner's steady-state assumption is not-boosting, same as
   * `boostHeatGeneration` being reported separately rather than simulated).
   */
  activeToolHeat: number
  /**
   * External environment temperature in display °C. Undefined falls back to
   * the environment band's own midpoint (see resolveExternalTempC) — the
   * historical behaviour. Ignored for Space, which has no external
   * temperature. This is what a player can measure directly in-game, and
   * real planets within one band differ enough to matter (212°C vs 250°C at
   * the same altitude on two different Very Hot planets), so the exact value
   * beats any band assumption for modelling a specific trip.
   */
  externalTempC?: number
  /**
   * Whether the ship is under thrust. `EngineHeatDissipation` is described by
   * the game's own attribute sheet as "a specialized engine can use the
   * natural heat conduction of the atmosphere to cool down faster **while in
   * motion**", and a player's measurements confirmed it: five stationary
   * readings implied ~2360 MW of cooling, matching their radiators alone
   * (2400) rather than radiators plus engines (2700). Defaults to false
   * (stationary) — the worst case for overheating, the condition mining is
   * usually done in, and the one the planner previously got wrong by always
   * assuming full thrust.
   *
   * Only dissipation is gated: no item in the game data carries
   * `EngineHeatGeneration` at all (checked every row — the sole engine heat
   * stat in the export is the Grasshopper Thruster's `EngineHeatDissipation:
   * 50`), so motion in this model is purely a cooling benefit with no
   * counterbalancing thrust heat. `boostHeatGeneration` is separate again and
   * only applies while boosting, which this planner reports but doesn't
   * simulate.
   */
  inMotion?: boolean
  systemEfficiency: number
}

/**
 * One timestep of the heat simulation, matching the real game's
 * `st.ShipSystems.updateHeat` structure as decompiled instruction-by-
 * instruction from `hlboot.dat` (see `system_efficiency_formula_envHeatEffect.md`
 * in the extracted game-data set -- every claim below is from that literal
 * disassembly, not inference):
 *
 * - **Term A (`natural`)**: exponential approach toward the environment's
 *   equilibrium heat (target 0 in deep space). Confirmed to NEVER reference
 *   System Efficiency -- `stats.efficiency` appears nowhere in its
 *   computation. Also confirmed: the exponent's `wantedFPS` really is 60
 *   (exactly one write in the whole program), and `HeatToTemperatureRatio`
 *   (structurally present in the real formula) is 1.0, hence omitted here.
 * - **Term B (`activeContribution`)**: the currently-active tool heat
 *   (`activeToolHeat`, see ShipHeatParams), scaled per environment bucket --
 *   `ByproductHeatProdColdPlanetScale * sum * efficiency` on cold planets
 *   (multiplied: low efficiency means active tools help LESS against the
 *   cold), `ByproductHeatDiffHotPlanetScale * sum / efficiency` on other
 *   planets (divided: low efficiency means active tools overheat you
 *   FASTER), and `sum / efficiency` with NO scale constant in deep
 *   space/asteroid fields. This is the only place System Efficiency touches
 *   heat, confirmed exhaustively.
 * - **Control term**: `heatDissipation` (+ engine dissipation × |thrust|)
 *   cools when the pool is net-positive; `heatGeneration` (auto-heaters)
 *   warms when net-negative -- both capped so they can't overshoot past
 *   zero, approximating the game's temperature-threshold gating of these
 *   two auto-activating module types.
 *
 * Two knowingly-unmodeled refinements from the same trace, both edge-case:
 * the `NoNaturalHeatDissipationOnNotColdEnvironement` item flag (suppresses
 * Term A's cooling direction only, while such a module actively runs), and
 * `toolEfficiency` (a power-starvation × extreme-cold penalty on the
 * dissipation term -- a separate mechanic from System Efficiency entirely;
 * this planner assumes powered, above -25 internal, i.e. toolEfficiency 1).
 */
function heatStep(p: ShipHeatParams, currentHeat: number, dt: number): { heatChange: number; projectedHeat: number } {
  if (p.heatCapacity <= 0) return { heatChange: 0, projectedHeat: currentHeat }
  const env = shipEnvironmentDef(p.environment)
  // Fallback deliberately uses `internalMidpoint` directly rather than
  // round-tripping resolveExternalTempC's rounded display value back through
  // internalTemperature() -- that would shift an unset build's equilibrium by
  // a fraction of a degree for no reason. resolveExternalTempC stays the
  // display-facing answer to "what temperature is in effect".
  const equilibriumInternal =
    env.internalMidpoint === null
      ? null
      : p.externalTempC !== undefined && Number.isFinite(p.externalTempC)
        ? internalTemperature(p.externalTempC)
        : env.internalMidpoint
  const equilibriumHeat = equilibriumInternal === null ? 0 : p.heatCapacity * equilibriumInternal
  const adjustScale = env.bucket === 'space' ? HEAT.naturalHeatSpaceAdjustScale : HEAT.naturalHeatPlanetAdjustScale
  const natural = (1 - Math.pow(1 - (adjustScale * p.heatInterface) / p.heatCapacity, dt * HEAT.wantedFPS)) * (equilibriumHeat - currentHeat)
  const efficiency = Math.max(p.systemEfficiency, 0.01)
  const activeContribution =
    env.bucket === 'planetCold'
      ? HEAT.byproductHeatProdColdPlanetScale * p.activeToolHeat * efficiency * dt
      : env.bucket === 'planetHotOrDefault'
        ? ((HEAT.byproductHeatDiffHotPlanetScale * p.activeToolHeat) / efficiency) * dt
        : (p.activeToolHeat / efficiency) * dt
  const naturalPlusActive = natural + activeContribution
  const beforeControl = currentHeat + naturalPlusActive
  let control = 0
  if (beforeControl > 0) {
    const engineTerm = p.inMotion ? p.engineHeatDissipation * Math.abs(HEAT.assumedThrust) * dt : 0
    control = -Math.min(p.heatDissipation * dt + engineTerm, beforeControl)
  } else if (beforeControl < 0) {
    control = Math.min(p.heatGeneration * dt, -beforeControl)
  }
  const heatChange = naturalPlusActive + control
  return { heatChange, projectedHeat: currentHeat + heatChange }
}

export interface ShipHeatResult {
  heatChangePerSecond: number
  temperatureChangePerSecond: number
  /** Forward-simulated in 0.25s steps (matching the CDB's real `OverheatCooldown`) for up to 150 simulated seconds. null ("Never") if the threshold isn't crossed within that horizon. */
  timeToOverheatSeconds: number | null
  /** Same simulation, past Overheat -- the game's more severe `CriticalHeat` tier. Always >= timeToOverheatSeconds when both are non-null, since it's strictly farther along the same rising trajectory. */
  timeToCriticalHeatSeconds: number | null
  /** Mirror of timeToOverheatSeconds for the cold side -- see HEAT.coldThresholdInternal's doc comment for the same unit-space caveat that applies to Overheat. */
  timeToColdSeconds: number | null
  /** Same simulation, past Cold -- the game's more severe `CriticalCold` tier. Always >= timeToColdSeconds when both are non-null. `Freeze` (between Cold and CriticalCold in the game's own state machine) has no modeled crossing point -- see this section's own top-level doc comment for why. */
  timeToCriticalColdSeconds: number | null
  /** Display °C the ship eventually settles at, once inflow and dissipation balance -- see settleHeat(). Null when there is no balance point (heat rises without bound) or the ship has no heat capacity. */
  settleTemperatureC: number | null
}

/**
 * Forward-simulates from `startHeat` in one direction (heat trajectory
 * rising or falling) for up to `HEAT.simMaxIterations` steps, tracking the
 * interpolated crossing time of two same-direction thresholds in one pass
 * (e.g. Overheat then CriticalHeat) rather than running the loop twice.
 * Mirrors the reference tool's own single-threshold algorithm's break
 * condition (stop once the trajectory stops moving toward the target),
 * generalized to either direction and to a near/far threshold pair -- this
 * planner doesn't attempt to detect a mid-simulation direction reversal
 * (e.g. a cold start that a strong enough heater eventually flips to
 * rising), matching the same level of fidelity the shipped, reference-tool-
 * verified Overheat-only version already had.
 */
function simulateTimeToThresholds(
  p: ShipHeatParams,
  startHeat: number,
  direction: 'rising' | 'falling',
  nearThresholdHeat: number,
  farThresholdHeat: number
): { near: number | null; far: number | null } {
  const reachedNear = direction === 'rising' ? (h: number): boolean => h >= nearThresholdHeat : (h: number): boolean => h <= nearThresholdHeat
  const reachedFar = direction === 'rising' ? (h: number): boolean => h >= farThresholdHeat : (h: number): boolean => h <= farThresholdHeat
  let near: number | null = reachedNear(startHeat) ? 0 : null
  let far: number | null = reachedFar(startHeat) ? 0 : null
  if (near !== null && far !== null) return { near, far }

  let heat = startHeat
  let elapsed = 0
  for (let i = 0; i < HEAT.simMaxIterations; i++) {
    const step = heatStep(p, heat, HEAT.simStepSeconds)
    const progressing = direction === 'rising' ? step.heatChange > 0 : step.heatChange < 0
    if (!progressing) break // plateaued/reversed -- won't reach either threshold from here
    if (near === null && reachedNear(step.projectedHeat)) {
      near = elapsed + ((nearThresholdHeat - heat) / (step.projectedHeat - heat)) * HEAT.simStepSeconds
    }
    if (far === null && reachedFar(step.projectedHeat)) {
      far = elapsed + ((farThresholdHeat - heat) / (step.projectedHeat - heat)) * HEAT.simStepSeconds
      break // both found -- nothing further to look for on this pass
    }
    heat = step.projectedHeat
    elapsed += HEAT.simStepSeconds
  }
  return { near, far }
}

/**
 * The temperature the ship eventually settles at: the heat pool where one
 * timestep produces no net change, i.e. where the environmental inflow
 * (Term A), running tools (Term B) and the radiators/heaters (the control
 * term) exactly balance.
 *
 * Solved by bisection rather than by simulating forward until the change
 * goes to zero. `heatStep`'s net change is monotonically non-increasing in
 * the current heat -- Term A's pull toward equilibrium shrinks as heat
 * rises, Term B doesn't depend on heat at all, and the control term only
 * ever gets more negative -- so a sign change brackets exactly one root and
 * ~200 halvings resolve it to floating-point precision. Forward simulation
 * would have to run for however long the approach takes (minutes of game
 * time at 0.25s steps) and would only ever get asymptotically close.
 *
 * Returns null when the ship has no heat capacity (nothing to hold heat) or
 * when no balance point exists in the searched range -- a ship whose
 * dissipation can never catch up rises without bound.
 */
export function settleHeat(p: ShipHeatParams): number | null {
  if (p.heatCapacity <= 0) return null
  const net = (heat: number): number => heatStep(p, heat, HEAT.simStepSeconds).heatChange
  // Bracket generously in internal-temperature units: the game's own ladder
  // spans roughly -50..75, and a hot planet with no radiators can settle
  // well past that.
  let lo = -1000 * p.heatCapacity
  let hi = 5000 * p.heatCapacity
  const netLo = net(lo)
  const netHi = net(hi)
  if (netLo < 0 || netHi > 0) return null // no crossing inside the bracket
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2
    if (net(mid) > 0) lo = mid
    else hi = mid
  }
  return (lo + hi) / 2
}

/**
 * Starts from a neutral baseline (0 internal, ~17.3°C display -- the same
 * reference point `displayTemperature`/`internalTemperature` are built
 * around) and forward-simulates toward both the hot-side ladder
 * (Overheat/CriticalHeat) and the cold-side ladder (Cold/CriticalCold) in
 * two independent passes. `heatChangePerSecond`/`temperatureChangePerSecond`
 * are the *instantaneous* rate at that same starting point, not an average
 * over the simulated horizon.
 *
 * **Not** the environment's own resting equilibrium heat, despite that
 * being this function's behavior through two earlier rounds of work
 * (confirmed by a player: a ship's temperature climbs gradually toward a
 * hot environment's resting point after arriving, rather than starting
 * there already). Starting pinned at the environment's raw equilibrium made
 * every threshold-crossing check fire before `heatStep()`'s control term
 * (radiators, engine dissipation) ever ran once -- radiators could lower
 * the reported *rate* (computed independently of the crossing check) but
 * could never change whether or when a threshold was reported crossed,
 * which is backwards: control is exactly what should determine that.
 * Starting from a shared neutral baseline for every environment (matching
 * Space, which already always started here since it has no equilibrium of
 * its own) lets the natural/byproduct/control terms actually interact from
 * the first simulated tick, the same way they do for every step after it.
 */
export function simulateShipHeat(p: ShipHeatParams): ShipHeatResult {
  if (p.heatCapacity <= 0) {
    return {
      heatChangePerSecond: 0,
      temperatureChangePerSecond: 0,
      timeToOverheatSeconds: null,
      timeToCriticalHeatSeconds: null,
      timeToColdSeconds: null,
      timeToCriticalColdSeconds: null,
      settleTemperatureC: null
    }
  }
  const currentHeat = 0

  const oneSecond = heatStep(p, currentHeat, 1)
  const currentTemperatureInternal = currentHeat / p.heatCapacity
  const rateInternal = oneSecond.heatChange / p.heatCapacity
  const temperatureChangePerSecond = displayTemperature(currentTemperatureInternal + rateInternal) - displayTemperature(currentTemperatureInternal)

  const overheatThresholdHeat = internalTemperature(HEAT.overheatThresholdDisplay) * p.heatCapacity
  const criticalHeatThresholdHeat = HEAT.criticalHeatThresholdInternal * p.heatCapacity
  const coldThresholdHeat = HEAT.coldThresholdInternal * p.heatCapacity
  const criticalColdThresholdHeat = HEAT.criticalColdThresholdInternal * p.heatCapacity

  const rising = simulateTimeToThresholds(p, currentHeat, 'rising', overheatThresholdHeat, criticalHeatThresholdHeat)
  const falling = simulateTimeToThresholds(p, currentHeat, 'falling', coldThresholdHeat, criticalColdThresholdHeat)
  const settleInternal = settleHeat(p)

  return {
    heatChangePerSecond: oneSecond.heatChange,
    temperatureChangePerSecond,
    timeToOverheatSeconds: rising.near,
    timeToCriticalHeatSeconds: rising.far,
    timeToColdSeconds: falling.near,
    timeToCriticalColdSeconds: falling.far,
    settleTemperatureC: settleInternal === null ? null : displayTemperature(settleInternal / p.heatCapacity)
  }
}
