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
  isSystemSupportWarning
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
})
