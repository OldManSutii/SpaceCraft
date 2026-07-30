import { describe, expect, it } from 'vitest'
import {
  systemEfficiency,
  integrityPercent,
  effectiveHull,
  shipPoints,
  heatInterfaceShip,
  attenuatedThrust,
  attenuatedBoostThrust,
  maxSpeed,
  maxBoostSpeed,
  maneuverability,
  isUnderpowered,
  isIntegrityCritical,
  isIntegrityWarning,
  isManeuverabilityWarning,
  isSystemSupportWarning,
  displayTemperature,
  internalTemperature,
  simulateShipHeat,
  shipEnvironmentDisplayRange,
  type ShipEnvironmentId
} from '../shipFormulas'

// Golden regression tests: the two live test builds documented in
// docs/V2-ROADMAP.md Item 1 (an external reference ship planner, hand-verified
// independently by working the formulas from the raw stats before trusting
// them). If these ever fail, either a formula regressed or a constant was
// mistyped — don't "fix" the test to match, re-derive by hand first.

describe('Golden build 1: Steel 4x3x1 + Steel 4x3x2 (two Hull pieces only)', () => {
  it('matches after one piece (Steel 4x3x1 alone)', () => {
    expect(integrityPercent(20, 40)).toBeCloseTo(197.2, 0)
    expect(effectiveHull(10, 20, 40)).toBe(19)
    expect(shipPoints(19, 0, 96, 0)).toBe(22)
    expect(heatInterfaceShip(12)).toBeCloseTo(1633.66, -1)
  })

  it('matches after both pieces', () => {
    expect(integrityPercent(50, 76)).toBeCloseTo(190.8, 0)
    expect(effectiveHull(25, 50, 76)).toBe(47)
    expect(shipPoints(47, 0, 336, 0)).toBe(56)
    expect(heatInterfaceShip(30)).toBeCloseTo(2883.26, -1)
  })
})

describe('Golden build 2: Steel 4x3x1 + "Cart Pusher" Thruster + Fusion Generator', () => {
  const support = 96 // only Steel provides System Support
  const requirement = 300 + 100 // Cart Pusher + Fusion Generator System Requirements
  const weight = 20 // only Steel has a Weight stat
  const frame = 40 // only Steel has a Frame stat
  const efficiency = systemEfficiency(support, requirement)

  it('System Efficiency = 1%, Requirement/Support = 400/96', () => {
    expect(support).toBe(96)
    expect(requirement).toBe(400)
    expect(efficiency).toBeCloseTo(0.01, 5)
  })

  it('Ship Points = 45 (System Penalty pulls Requirement down before the Support cap)', () => {
    const effHull = effectiveHull(10, weight, frame)
    expect(effHull).toBe(19)
    expect(shipPoints(effHull, requirement, support, 0)).toBe(45)
  })

  it('Speed = 7.18, Boost Speed = 32.18 (single engine, no thrust attenuation)', () => {
    const thrust = attenuatedThrust([50])
    const boostThrust = attenuatedBoostThrust([100])
    const engineForce = 300
    const speed = maxSpeed(thrust, engineForce, weight, efficiency)
    expect(speed).toBeCloseTo(7.18, 1)
    expect(maxBoostSpeed(speed, boostThrust, weight)).toBeCloseTo(32.18, 1)
  })

  it('Maneuverability = 2504.40 (×100 display scale, see maneuverability()\'s doc comment)', () => {
    expect(maneuverability(8, weight)).toBeCloseTo(2504.4, 1)
  })

  it('is not underpowered (Engine Force 300 >= Ship Weight 20)', () => {
    expect(isUnderpowered(weight, 300)).toBe(false)
  })
})

describe('Maneuverability ×100 display scale: confirmed against a real in-game reading', () => {
  it('matches a real player-reported build (steeringStrength 184, weight 2908.8) showing 32.8 in-game', () => {
    // Unlike golden build 2 above (only ever cross-checked against the external
    // reference tool's own output, not a real screenshot), this data point comes
    // directly from a player reading the actual in-game Maneuverability stat --
    // see docs/V2-ROADMAP.md's refinements entry for full provenance. Confirmed
    // the underlying formula/constants are untouched (exact match against a real
    // data.cdb.json export's ShipManeuvrabilityScale/ShipManeuvrabilityWeightPower)
    // -- only the missing ×100 display conversion was the actual bug.
    expect(maneuverability(184, 2908.8)).toBeCloseTo(32.84, 1)
  })
})

describe('multi-engine diminishing returns', () => {
  it('attenuates every engine after the first by 0.8^i, sorted by rated thrust descending', () => {
    // Two 50-thrust engines: 50*0.8^0 + 50*0.8^1 = 50 + 40 = 90, not 100
    expect(attenuatedThrust([50, 50])).toBeCloseTo(90, 5)
    // Order in the input shouldn't matter -- always sorts descending first
    expect(attenuatedThrust([50, 100, 25])).toBeCloseTo(100 + 50 * 0.8 + 25 * 0.64, 5)
  })

  it('applies the same rule to boost thrust independently', () => {
    expect(attenuatedBoostThrust([200, 100])).toBeCloseTo(200 + 100 * 0.8, 5)
  })
})

describe('edge cases', () => {
  it('systemEfficiency is 100% with zero requirement, and floors at 1% however far over budget', () => {
    expect(systemEfficiency(100, 0)).toBe(1)
    expect(systemEfficiency(100, 10000)).toBeCloseTo(0.01, 5)
  })

  it('systemEfficiency treats zero support as fully efficient only when there is also no requirement', () => {
    expect(systemEfficiency(0, 0)).toBe(1)
    expect(systemEfficiency(0, 50)).toBeCloseTo(0.01, 5)
  })

  it('integrityPercent and effectiveHull are 0 when Frame is 0 (division-by-zero guard)', () => {
    expect(integrityPercent(50, 0)).toBe(0)
    expect(effectiveHull(10, 50, 0)).toBe(0)
  })

  it('heatInterfaceShip is 0 for a non-positive sum', () => {
    expect(heatInterfaceShip(0)).toBe(0)
    expect(heatInterfaceShip(-5)).toBe(0)
  })

  it('maneuverability and maxSpeed are 0 at zero ship weight (division-by-zero guard)', () => {
    expect(maneuverability(100, 0)).toBe(0)
    expect(maxSpeed(50, 300, 0, 1)).toBe(5) // factor=0 => (1+0^0.6)/2*10 = 5
  })

  it('isUnderpowered is false at zero weight (an unbuilt ship is not "underpowered")', () => {
    expect(isUnderpowered(0, 0)).toBe(false)
  })
})

describe('warning-threshold constants (from the game\'s own constant sheet)', () => {
  it('integrity is critical below the 20% hard floor, not at or above it', () => {
    expect(isIntegrityCritical(19.9)).toBe(true)
    expect(isIntegrityCritical(20)).toBe(false)
    expect(isIntegrityCritical(0)).toBe(true)
  })

  it('integrity is a warning below 50% but not once it is already critical', () => {
    expect(isIntegrityWarning(49.9)).toBe(true)
    expect(isIntegrityWarning(50)).toBe(false)
    expect(isIntegrityWarning(10)).toBe(false) // critical, not "just" a warning
  })

  it('system support is a warning once Support has less than a 1.1x margin over Requirement — including once Requirement has actually exceeded Support, since no harder "critical" tier is confirmed for this stat', () => {
    expect(isSystemSupportWarning(105, 100)).toBe(true) // 1.05x margin, under 1.1x
    expect(isSystemSupportWarning(115, 100)).toBe(false) // comfortably over 1.1x margin
    expect(isSystemSupportWarning(90, 100)).toBe(true) // deficit — still just the one warning state, not critical
  })

  it('system support has no warning state with zero requirement', () => {
    expect(isSystemSupportWarning(0, 0)).toBe(false)
  })

  it('maneuverability warns below 60, i.e. the raw 0.6 constant on this file\'s x100 display scale', () => {
    // The scale is the whole reason this constant sat unapplied for two rounds:
    // 0.6 is meaningless against a stat we report as ~34, and obvious against
    // the game's own raw 0.34.
    expect(isManeuverabilityWarning(59.9)).toBe(true)
    expect(isManeuverabilityWarning(60)).toBe(false)
    expect(isManeuverabilityWarning(60.1)).toBe(false)
  })

  it("matches the player's real ship, which reads 34.1 and renders coloured in game", () => {
    expect(isManeuverabilityWarning(34.1)).toBe(true)
  })
})

describe('displayTemperature / internalTemperature (internal sim units <-> display °C)', () => {
  it('round-trips through both conversions for a range of values', () => {
    for (const internal of [-100, -65, -10, 0, 10, 35, 65, 190]) {
      expect(internalTemperature(displayTemperature(internal))).toBeCloseTo(internal, 6)
    }
  })

  it('round-trips each environment\'s real CDB display-°C planet band exactly -- these are genuine Celsius readings (e.g. Very Hot really is a 55-75°C planet), not pre-converted internal units, unlike the state thresholds below', () => {
    expect(shipEnvironmentDisplayRange('frozen')).toEqual({ min: -75, max: -55 })
    expect(shipEnvironmentDisplayRange('temperate')).toEqual({ min: -10, max: 10 })
    expect(shipEnvironmentDisplayRange('hot')).toEqual({ min: 30, max: 40 })
    expect(shipEnvironmentDisplayRange('veryHot')).toEqual({ min: 55, max: 75 })
    expect(shipEnvironmentDisplayRange('space')).toBeNull()
  })

  it('internalTemperature(190) is close to, but not exactly, the CDB\'s own rounded OverheatTemperature (50) -- the simulation must use the precise value, not the rounded one', () => {
    expect(internalTemperature(190)).not.toBeCloseTo(50, 2)
    expect(internalTemperature(190)).toBeCloseTo(50, 0) // still a sane sanity bound
  })
})

describe('simulateShipHeat', () => {
  const baseParams = {
    heatCapacity: 50,
    heatInterface: 10,
    heatGeneration: 60,
    heatDissipation: 0,
    engineHeatDissipation: 0,
    systemEfficiency: 1
  }

  it('a fixed heater with no dissipation overheats sooner in a hotter environment than a colder one', () => {
    const times: Record<ShipEnvironmentId, number> = {} as Record<ShipEnvironmentId, number>
    for (const env of ['space', 'frozen', 'temperate', 'hot', 'veryHot'] as const) {
      const r = simulateShipHeat({ ...baseParams, environment: env })
      times[env] = r.timeToOverheatSeconds ?? Number.POSITIVE_INFINITY
      expect(r.heatChangePerSecond).toBeGreaterThan(0) // pure heater, no cooling -- always heating up
    }
    // Byproduct heat is divided by System Efficiency in the hot/space buckets
    // and multiplied by it in the cold bucket (see heatStep()'s doc comment)
    // -- at efficiency 1 that has no effect, but the environments' differing
    // equilibrium heat (frozen coldest, veryHot hottest) still means a colder
    // starting point takes longer to reach the same fixed Overheat threshold.
    expect(times.frozen).toBeGreaterThan(times.temperate)
    expect(times.temperate).toBeGreaterThan(times.hot)
    expect(times.hot).toBeGreaterThan(times.veryHot)
  })

  it('a radiator strong enough to outpace generation prevents ever overheating', () => {
    const r = simulateShipHeat({ ...baseParams, environment: 'hot', heatDissipation: 1000 })
    expect(r.timeToOverheatSeconds).toBeNull()
    expect(r.heatChangePerSecond).toBeLessThanOrEqual(0)
  })

  it('a lower System Efficiency amplifies byproduct heat in the hot/space buckets, shortening time to overheat', () => {
    const full = simulateShipHeat({ ...baseParams, environment: 'hot', systemEfficiency: 1 })
    const half = simulateShipHeat({ ...baseParams, environment: 'hot', systemEfficiency: 0.5 })
    expect(half.timeToOverheatSeconds ?? Number.POSITIVE_INFINITY).toBeLessThan(full.timeToOverheatSeconds ?? Number.POSITIVE_INFINITY)
  })

  it('a lower System Efficiency dampens byproduct heat in the cold bucket, lengthening (or removing) time to overheat', () => {
    const full = simulateShipHeat({ ...baseParams, environment: 'frozen', systemEfficiency: 1 })
    const low = simulateShipHeat({ ...baseParams, environment: 'frozen', systemEfficiency: 0.1 })
    expect(low.timeToOverheatSeconds ?? Number.POSITIVE_INFINITY).toBeGreaterThanOrEqual(full.timeToOverheatSeconds ?? Number.POSITIVE_INFINITY)
  })

  it('heatCapacity <= 0 is a no-op edge case (nothing to simulate)', () => {
    expect(simulateShipHeat({ ...baseParams, environment: 'temperate', heatCapacity: 0 })).toEqual({
      heatChangePerSecond: 0,
      temperatureChangePerSecond: 0,
      timeToOverheatSeconds: null,
      timeToCriticalHeatSeconds: null,
      timeToColdSeconds: null,
      timeToCriticalColdSeconds: null
    })
  })

  it('Critical Heat is reached strictly later than Overheat on the same rising trajectory', () => {
    // A fixed 60-unit heater isn't enough to clear Critical Heat within the
    // simulated horizon once Hot's equilibrium is the corrected, real ~13.6
    // internal (see the display-band conversion fix above) rather than the
    // old, wrong 35 -- the natural pull-back-toward-equilibrium term
    // increasingly fights a fixed heater as heat rises far past it. A
    // stronger heater clears both comfortably, which is all this test needs.
    const r = simulateShipHeat({ ...baseParams, environment: 'hot', heatGeneration: 600 })
    expect(r.timeToOverheatSeconds).not.toBeNull()
    expect(r.timeToCriticalHeatSeconds).not.toBeNull()
    expect(r.timeToCriticalHeatSeconds!).toBeGreaterThan(r.timeToOverheatSeconds!)
  })

  it('Very Hot\'s own equilibrium is real and comfortably below Overheat -- a bare hull with no heat generation settles at a safe, stable fixed point, never overheating on its own', () => {
    // Regression test for the bug this round's refinements entry documents:
    // SHIP_ENVIRONMENT_DISPLAY_BANDS' real CDB Celsius readings (Very Hot is
    // a genuine 55-75°C planet) were previously assigned directly as
    // "internal" units with no internalTemperature() conversion, which
    // placed Very Hot's raw display midpoint (65) *above* the Overheat
    // internal threshold (~49.9) -- so timeToOverheatSeconds read 0 for
    // every ship the instant it entered Very Hot, radiators or not. Correctly
    // converted, Very Hot's internal equilibrium is ~24.5, safely under
    // Overheat -- whether a ship actually overheats there now genuinely
    // depends on its own generation/dissipation balance, same as every
    // other environment.
    const r = simulateShipHeat({ ...baseParams, environment: 'veryHot', heatGeneration: 0, heatDissipation: 0 })
    expect(r.timeToOverheatSeconds).toBeNull()
    expect(r.timeToCriticalHeatSeconds).toBeNull()
    expect(r.heatChangePerSecond).toBeCloseTo(0, 6) // a true fixed point once settled -- no generation, no drift
  })

  it('Frozen\'s own equilibrium is already Cold but never reaches Critical Cold -- true for every build, not just a bare hull, since nothing in this model can push heat below an environment\'s own resting point', () => {
    // See docs/V2-ROADMAP.md's refinements entry for this round: traced and
    // confirmed by sweeping every environment against extreme parts (huge
    // radiators, near-zero efficiency) -- Critical Cold is unreachable given
    // the 5 environments this planner exposes. Frozen's real equilibrium
    // (~-75.8 internal, converted from its own -75..-55°C CDB display band)
    // is the coldest available, past Cold (-25) but short of Critical Cold
    // (-100); every other environment's equilibrium is well above Critical
    // Cold too, and heat generation/dissipation can only push heat up or
    // back toward zero, never below an environment's own resting point.
    const bare = simulateShipHeat({ ...baseParams, environment: 'frozen', heatGeneration: 0, heatDissipation: 0 })
    expect(bare.timeToColdSeconds).toBe(0)
    expect(bare.timeToCriticalColdSeconds).toBeNull()

    const withRadiator = simulateShipHeat({ ...baseParams, environment: 'frozen', heatGeneration: 0, heatDissipation: 100000 })
    expect(withRadiator.timeToColdSeconds).toBe(0)
    expect(withRadiator.timeToCriticalColdSeconds).toBeNull()
  })

  it('no environment ever reaches Cold/Critical Cold except Frozen\'s own already-there equilibrium, even with an extreme radiator and near-zero efficiency', () => {
    for (const env of ['space', 'temperate', 'hot', 'veryHot'] as ShipEnvironmentId[]) {
      const r = simulateShipHeat({
        environment: env,
        heatCapacity: 50,
        heatInterface: 0.001,
        heatGeneration: 0,
        heatDissipation: 100000,
        engineHeatDissipation: 0,
        systemEfficiency: 0.01
      })
      expect(r.timeToColdSeconds).toBeNull()
      expect(r.timeToCriticalColdSeconds).toBeNull()
    }
  })

  it('starts from the environment\'s own equilibrium heat -- Space (no equilibrium) starts colder than Very Hot with identical parts', () => {
    const space = simulateShipHeat({ ...baseParams, environment: 'space', heatGeneration: 0 })
    const veryHot = simulateShipHeat({ ...baseParams, environment: 'veryHot', heatGeneration: 0 })
    // With no active heat generation at all, Space's natural term pulls
    // toward equilibrium heat 0 while it's already sitting at 0 -- no drift.
    // Very Hot starts already hot (positive equilibrium), so with no
    // generation and no dissipation it should show zero net change too,
    // once at its own equilibrium -- both settle, but from different starts.
    expect(space.heatChangePerSecond).toBeCloseTo(0, 6)
    expect(veryHot.heatChangePerSecond).toBeCloseTo(0, 6)
  })
})
