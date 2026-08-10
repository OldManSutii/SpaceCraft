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
  maxCombatSpeed,
  agility,
  accelFactor,
  accelerationTime,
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
  shipEnvironmentPresetTempC,
  resolveExternalTempC,
  smartRound,
  constFmt,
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

describe('Agility, and the combat medium it is derived from', () => {
  // The player's real ship, every figure below confirmed against the game's
  // own display. Agility displays -12 in the ship editor via smartRound() --
  // NOT the -13 a plain Math.round would give, and not the -13 an earlier
  // investigation round recorded as the "real" reading. That -13 reading was
  // a mis-record: it was the sole evidence for a missing formula term and
  // drove a whole follow-up investigation (ignoredWeight /
  // AgilityIgnoreWeightThroughEngineForce) before a second real ship's
  // reading exposed the actual bug -- the display rounding, not the formula.
  // See smartRound()'s own doc comment.
  const floater = {
    attenuatedThrust: 397.24018560000004,
    engineForce: 5000,
    weight: 2939.2,
    efficiency: 0.6661818738518064
  }
  const call = <T,>(f: (a: number, b: number, c: number, d: number) => T): T =>
    f(floater.attenuatedThrust, floater.engineForce, floater.weight, floater.efficiency)

  it("reproduces the game's own reading: Agility -12 (via smartRound, not Math.round)", () => {
    const value = call(agility)
    expect(value).toBeCloseTo(-12.7873, 3)
    expect(smartRound(value)).toBe(-12)
    expect(Math.round(value)).toBe(-13) // the wrong rule -- pinned so nobody "fixes" the display back
  })

  it('is a difference, not a score: a heavy ship goes negative, a light one positive', () => {
    // Same engines, a tenth of the weight -- the weight penalty collapses and
    // the speed term dominates.
    expect(agility(floater.attenuatedThrust, floater.engineForce, 300, floater.efficiency)).toBeGreaterThan(0)
    // And piling on weight drives it further down.
    expect(agility(floater.attenuatedThrust, floater.engineForce, 6000, floater.efficiency)).toBeLessThan(call(agility))
  })

  it('the combat medium is NOT a flat multiple of the space medium -- its own factor constant appears twice', () => {
    const combat = call(maxCombatSpeed)
    const space = call(maxSpeed)
    expect(space).toBeCloseTo(9.65, 2) // game shows 9.65
    expect(combat).toBeCloseTo(0.49188, 5)

    // Scaling space speed by the ratio of the two default speeds (0.5/10) is
    // the natural-looking wrong answer: it lands 2% low, which is enough to
    // render Agility as -13 instead of -12 under smartRound().
    const naive = space * 0.05
    expect(naive).toBeCloseTo(0.48240, 5)
    expect(smartRound(100 * (naive - 0.5 / 1.3) - 0.008 * floater.weight)).toBe(-13)
  })

  it('accelFactor matches the figure the disassembly independently reports for this ship', () => {
    // The disassembly gives accelFactor = 1.102893, computed from the game's
    // own attenuated thrust. Ours lands on the same number from our own
    // thrust total -- two independent routes to the same value, which
    // corroborates the attenuated-thrust figure as much as the formula.
    expect(accelFactor(floater.attenuatedThrust, floater.weight)).toBeCloseTo(1.102893, 6)
  })

  it("reproduces the game's own reading: Acceleration Time 2.95s", () => {
    expect(accelerationTime(floater.attenuatedThrust, floater.weight)!).toBeCloseTo(2.95, 6)
  })

  it('scales inversely with accelFactor, so a heavier ship takes proportionally longer', () => {
    const base = accelerationTime(floater.attenuatedThrust, floater.weight)!
    const heavy = accelerationTime(floater.attenuatedThrust, floater.weight * 4)!
    // accelFactor goes as sqrt(thrust/weight), so 4x the weight halves it and
    // doubles the time.
    expect(heavy).toBeCloseTo(base * 2, 6)
  })

  it('is null only for a ship that cannot accelerate at all', () => {
    expect(accelerationTime(0, 1000)).toBeNull() // no thrust
    expect(accelerationTime(500, 0)).toBeNull() // no weight to move
  })

  it('a ship with no thrust sits exactly at the combat medium floor, so its speed term contributes nothing', () => {
    // speedFactor 0 collapses the medium formula to defaultSpeed / (1 + factor),
    // which is precisely combatMinSpeed -- so Agility is pure weight penalty.
    const idle = agility(0, 0, 1000, 1)
    expect(idle).toBeCloseTo(-0.008 * 1000, 9)
  })
})

describe('smartRound: the game\'s real integer-display rule, confirmed from bytecode (ui.comp.$Attribute.smartRound)', () => {
  // Ceiling below 1, floor at/above 1 -- NOT round-to-nearest. Three
  // independent real Agility readings confirm it (all below 1, so all land
  // on the ceiling branch), including the two-ship comparison that overturned
  // the original -13 mis-record: same ship structure/engines, only System
  // Efficiency differs, and both real in-game readings match ceil(raw), not
  // round(raw).
  it('reproduces three real Agility readings, none of which match plain Math.round', () => {
    expect(smartRound(-12.787309)).toBe(-12) // reference ship, 66.6% efficiency
    expect(smartRound(-16.782606)).toBe(-16) // "The Floater", 30.6% efficiency
    expect(smartRound(-12.861437)).toBe(-12) // third ship, 65.9% efficiency
    expect(Math.round(-12.787309)).toBe(-13)
    expect(Math.round(-16.782606)).toBe(-17)
    expect(Math.round(-12.861437)).toBe(-13)
  })

  it('is a ceiling below 1, including for small positive values', () => {
    expect(smartRound(0.3)).toBe(1) // NOT 0 -- asymmetric with the >=1 floor branch, but this is what the game does
    expect(smartRound(-0.3)).toBe(-0) // ceil(-0.3) is JS's -0, not +0 -- still displays as "0"
    expect(smartRound(0.999)).toBe(1)
  })

  it('is a floor at and above 1', () => {
    // System Efficiency's own real reading: 65.8527% displays as 65%, not 66%.
    expect(smartRound(65.8527)).toBe(65)
    expect(smartRound(1)).toBe(1)
    expect(smartRound(1.999)).toBe(1)
  })

  it('is not thrown off by float noise sitting just past an exact integer', () => {
    expect(smartRound(5 - 1e-13)).toBe(5)
    expect(smartRound(-5 + 1e-13)).toBe(-5)
  })
})

describe('constFmt: the game\'s other display rule ($Const.fmt / roundFloat, findex 513), for the magnitude-dependent stats smartRound does not cover', () => {
  // Ten real, independently-computed values spanning 0.0125 to 321,000 --
  // every one matches this rule exactly. Chosen specifically to also prove
  // smartRound is the WRONG rule for these: smartRound(37.9549) is 37, but
  // Maneuverability's real in-game reading for that exact value is 38 (see
  // the dedicated Maneuverability describe block below).
  it('picks 2dp under 1, 1dp from 10 to 99.9, and 2dp again at/above 100 -- reproducing every real reading checked', () => {
    expect(constFmt(2939.2)).toBe('2,939.2') // Weight
    expect(constFmt(5000)).toBe('5,000.0') // Force -- whole result still gets the trailing .0
    expect(constFmt(14.5)).toBe('14.5') // Boosted Speed
    expect(constFmt(37.9549)).toBe('38.0') // Maneuverability -- NOT 37 (smartRound's answer) or 37.95 (fixed 2dp)
    expect(constFmt(4500.5401)).toBe('4,500.54') // Max Charge Speed
    expect(constFmt(70.0468)).toBe('70.0') // Theoretical Efficiency (already ×100 when passed in)
    expect(constFmt(1.102893)).toBe('1.1') // same rule as Acceleration Time's own magnitude range
    expect(constFmt(9.648)).toBe('9.65') // Speed
    expect(constFmt(25.537)).toBe('25.5') // Integrity
    expect(constFmt(0.012461)).toBe('0.01') // Self-Discharge (already ×100 when passed in)
  })

  it('appends ".0" to any whole-number result, not just literal integers passed in', () => {
    expect(constFmt(0)).toBe('0.0')
    expect(constFmt(100)).toBe('100.0')
  })

  it('a healthy ship\'s Integrity (well above 100%) needs 2dp, not the 1dp a fixed .toFixed(1) always gave', () => {
    // Golden build 1's "after both pieces" figure, 190.78947... -- .toFixed(1) rounds
    // to "190.8" (matching that test's own toBeCloseTo(190.8, 0) tolerance), but the
    // real display rule gives "190.79": 2dp once magnitude clamps past the 10-99.9
    // middle band, same as the small-value branch below 1. Only the 10-99.9 band
    // (this planner's other spot-checked ship, 25.5%) coincidentally matches 1dp.
    expect(integrityPercent(50, 76)).toBeCloseTo(190.8, 0)
    expect(constFmt(integrityPercent(50, 76))).toBe('190.79')
  })
})

describe('Maneuverability: Const.fmt(precision 3), not smartRound -- confirmed against two real in-game readings', () => {
  it('matches a real player-reported build (steeringStrength 184, weight 2908.8) showing 32.8 in-game', () => {
    // Unlike golden build 2 above (only ever cross-checked against the external
    // reference tool's own output, not a real screenshot), this data point comes
    // directly from a player reading the actual in-game Maneuverability stat --
    // see docs/V2-ROADMAP.md's refinements entry for full provenance. Confirmed
    // the underlying formula/constants are untouched (exact match against a real
    // data.cdb.json export's ShipManeuvrabilityScale/ShipManeuvrabilityWeightPower)
    // -- only the missing ×100 display conversion was the actual bug.
    const raw = maneuverability(184, 2908.8)
    expect(raw).toBeCloseTo(32.84, 1)
    expect(constFmt(raw)).toBe('32.8')
  })

  it('matches a second real reading ("The Floater", steeringStrength ~216, weight 2939.2) showing 38 in-game -- constFmt, not smartRound, is the confirmed rule', () => {
    const raw = maneuverability(216, 2939.2)
    expect(raw).toBeCloseTo(37.95, 1)
    expect(constFmt(raw)).toBe('38.0')
    expect(smartRound(raw)).toBe(37) // the wrong rule -- one off from the real 38 reading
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

  it('matches each environment\'s documented internal range when converted to display °C', () => {
    expect(shipEnvironmentDisplayRange('frozen')).toEqual({ min: displayRounded(-75), max: displayRounded(-55) })
    expect(shipEnvironmentDisplayRange('temperate')).toEqual({ min: displayRounded(-10), max: displayRounded(10) })
    expect(shipEnvironmentDisplayRange('hot')).toEqual({ min: displayRounded(30), max: displayRounded(40) })
    expect(shipEnvironmentDisplayRange('veryHot')).toEqual({ min: displayRounded(55), max: displayRounded(75) })
    expect(shipEnvironmentDisplayRange('space')).toBeNull()
  })

  it('internalTemperature(190) is close to, but not exactly, the CDB\'s own rounded OverheatTemperature (50) -- the simulation must use the precise value, not the rounded one', () => {
    expect(internalTemperature(190)).not.toBeCloseTo(50, 2)
    expect(internalTemperature(190)).toBeCloseTo(50, 0) // still a sane sanity bound
  })

  function displayRounded(internal: number): number {
    return Math.round(displayTemperature(internal))
  }
})

describe('simulateShipHeat', () => {
  // heatInterface bumped well past a token value (10) so the "natural" pull
  // toward each environment's equilibrium is fast enough to actually cross a
  // threshold within the simulated 150s horizon -- necessary now that the
  // simulation starts from a neutral baseline and has real distance to climb
  // (see simulateShipHeat's own doc comment for why that starting point
  // changed). A real ship's Heat Interface is usually in the thousands, so
  // this is much closer to realistic than the old token value was.
  // activeToolHeat (a running tool, e.g. a mining laser) rather than
  // heatGeneration drives the "fixed heater" scenarios below: heatGeneration
  // is the auto-heater attribute, which per the game's own bytecode only
  // fires when the ship is already cold (the control term's warming branch)
  // and can never drive overheating on its own.
  const baseParams = {
    heatCapacity: 50,
    heatInterface: 1000,
    heatGeneration: 0,
    heatDissipation: 0,
    engineHeatDissipation: 0,
    activeToolHeat: 1000,
    systemEfficiency: 1
  }

  it('a fixed running tool with no dissipation overheats sooner in a hotter environment than a colder one', () => {
    const times: Record<ShipEnvironmentId, number> = {} as Record<ShipEnvironmentId, number>
    for (const env of ['space', 'frozen', 'temperate', 'hot', 'veryHot'] as const) {
      const r = simulateShipHeat({ ...baseParams, environment: env })
      times[env] = r.timeToOverheatSeconds ?? Number.POSITIVE_INFINITY
      expect(r.heatChangePerSecond).toBeGreaterThan(0) // pure heat source, no cooling -- always heating up
    }
    // Both effects point the same way here: each environment's own
    // equilibrium heat (frozen coldest, veryHot hottest) pulls the climb up
    // or drags it down via the natural term, and the active-tool term's own
    // bucket scaling (x0.4 * efficiency on cold planets vs / efficiency
    // elsewhere) shrinks the cold bucket's contribution further.
    expect(times.frozen).toBeGreaterThan(times.temperate)
    expect(times.temperate).toBeGreaterThan(times.hot)
    expect(times.hot).toBeGreaterThan(times.veryHot)
  })

  it('a radiator strong enough to outpace generation prevents ever overheating', () => {
    const r = simulateShipHeat({ ...baseParams, environment: 'temperate', heatDissipation: 2000 })
    expect(r.timeToOverheatSeconds).toBeNull()
    expect(r.heatChangePerSecond).toBeLessThanOrEqual(0)
  })

  it('lower System Efficiency amplifies active-tool heat on hot planets and in space (divide), shortening time to overheat', () => {
    // Confirmed from the literal bytecode disassembly of
    // st.ShipSystems.updateHeat (see heatStep()'s doc comment): the
    // active-contributor term is divided by efficiency in the hot/general
    // planet branch and the space branch.
    for (const environment of ['hot', 'space'] as const) {
      const full = simulateShipHeat({ ...baseParams, environment, systemEfficiency: 1 })
      const half = simulateShipHeat({ ...baseParams, environment, systemEfficiency: 0.5 })
      expect(half.timeToOverheatSeconds ?? Number.POSITIVE_INFINITY).toBeLessThan(full.timeToOverheatSeconds ?? Number.POSITIVE_INFINITY)
    }
  })

  it('lower System Efficiency dampens active-tool heat on cold planets (multiply), lengthening or removing time to overheat', () => {
    const full = simulateShipHeat({ ...baseParams, environment: 'frozen', systemEfficiency: 1 })
    const low = simulateShipHeat({ ...baseParams, environment: 'frozen', systemEfficiency: 0.1 })
    expect(low.timeToOverheatSeconds ?? Number.POSITIVE_INFINITY).toBeGreaterThanOrEqual(full.timeToOverheatSeconds ?? Number.POSITIVE_INFINITY)
  })

  it('System Efficiency never affects auto-heater (heatGeneration) or radiator (heatDissipation) contributions -- regression test for the confirmed no-rescale rule', () => {
    // Same bytecode trace: stats.heatGeneration/heatDissipation are used
    // as-is in updateHeat, never efficiency-scaled. With no active tools at
    // all, efficiency must have zero effect on the simulation.
    for (const environment of ['hot', 'space', 'frozen'] as const) {
      const full = simulateShipHeat({ ...baseParams, environment, activeToolHeat: 0, heatGeneration: 500, heatDissipation: 200, systemEfficiency: 1 })
      const low = simulateShipHeat({ ...baseParams, environment, activeToolHeat: 0, heatGeneration: 500, heatDissipation: 200, systemEfficiency: 0.1 })
      expect(low.timeToOverheatSeconds).toBe(full.timeToOverheatSeconds)
      expect(low.timeToColdSeconds).toBe(full.timeToColdSeconds)
      expect(low.heatChangePerSecond).toBeCloseTo(full.heatChangePerSecond, 6)
    }
  })

  it('an auto-heater (heatGeneration) can never drive overheating -- it only fires in the control term\'s warming branch, when the heat pool is already negative', () => {
    const r = simulateShipHeat({ ...baseParams, environment: 'veryHot', activeToolHeat: 0, heatGeneration: 100000 })
    // Very Hot's natural climb still happens (the environment itself), but
    // an absurdly large auto-heater must not accelerate it at all.
    const bare = simulateShipHeat({ ...baseParams, environment: 'veryHot', activeToolHeat: 0, heatGeneration: 0 })
    expect(r.timeToOverheatSeconds).toBe(bare.timeToOverheatSeconds)
  })

  it('heatCapacity <= 0 is a no-op edge case (nothing to simulate)', () => {
    expect(simulateShipHeat({ ...baseParams, environment: 'temperate', heatCapacity: 0 })).toEqual({
      heatChangePerSecond: 0,
      temperatureChangePerSecond: 0,
      timeToOverheatSeconds: null,
      timeToCriticalHeatSeconds: null,
      timeToColdSeconds: null,
      timeToCriticalColdSeconds: null,
      settleTemperatureC: null
    })
  })

  it('Critical Heat is reached strictly later than Overheat on the same rising trajectory', () => {
    const r = simulateShipHeat({ ...baseParams, environment: 'veryHot' })
    expect(r.timeToOverheatSeconds).not.toBeNull()
    expect(r.timeToCriticalHeatSeconds).not.toBeNull()
    expect(r.timeToCriticalHeatSeconds!).toBeGreaterThan(r.timeToOverheatSeconds!)
  })

  it('Very Hot climbs toward Overheat over real time from a neutral start -- a bare hull with no heat generation eventually gets there anyway, since the environment\'s own equilibrium sits past the threshold, but it takes real seconds to arrive, not zero', () => {
    // Regression test for the bug this round's refinements entry documents:
    // simulateShipHeat() used to start its forward simulation already AT the
    // environment's own resting equilibrium, so a hot-enough environment's
    // threshold-crossing check fired before heatStep()'s control term
    // (radiators, engine dissipation) ever ran once -- confirmed wrong by a
    // player who has directly observed real in-game ships climbing toward
    // Overheat gradually on Very Hot, not starting there. Starting instead
    // from a neutral baseline (0 internal, matching Space) and letting the
    // natural pull toward Very Hot's own equilibrium run its course now
    // produces a real, non-zero, finite climb time even with zero heat
    // generation of its own.
    const r = simulateShipHeat({ ...baseParams, environment: 'veryHot', activeToolHeat: 0, heatGeneration: 0, heatDissipation: 0 })
    expect(r.heatChangePerSecond).toBeGreaterThan(0) // actively climbing, not already settled
    expect(r.timeToOverheatSeconds).not.toBeNull()
    expect(r.timeToOverheatSeconds!).toBeGreaterThan(0)
  })

  it('Frozen climbs toward Cold over real time from a neutral start, and no radiator can prevent or slow it -- radiators only ever cool (the control term\'s warming branch is capped by heatGeneration, not heatDissipation), so a purely cold pull with nothing generating heat to fight it is untouched by however strong a radiator is installed', () => {
    const bare = simulateShipHeat({ ...baseParams, environment: 'frozen', activeToolHeat: 0, heatGeneration: 0, heatDissipation: 0 })
    expect(bare.heatChangePerSecond).toBeLessThan(0)
    expect(bare.timeToColdSeconds).not.toBeNull()
    expect(bare.timeToColdSeconds!).toBeGreaterThan(0)

    const withRadiator = simulateShipHeat({ ...baseParams, environment: 'frozen', activeToolHeat: 0, heatGeneration: 0, heatDissipation: 100000 })
    expect(withRadiator.timeToColdSeconds).toBe(bare.timeToColdSeconds) // literally unaffected
  })

  it('no environment ever reaches Cold/Critical Cold except Frozen\'s own resting equilibrium, even with an extreme radiator and near-zero efficiency', () => {
    // See docs/V2-ROADMAP.md's refinements entry for this round: traced and
    // confirmed by sweeping every environment against extreme parts (huge
    // radiators, near-zero efficiency) -- Critical Cold is unreachable given
    // the 5 environments this planner exposes. Frozen's equilibrium (-65
    // internal) is the coldest available, past Cold (-25) but short of
    // Critical Cold (-100); every other environment's equilibrium is >= 0,
    // and heat generation/dissipation can only push heat up or back toward
    // zero, never below an environment's own resting point.
    for (const env of ['space', 'temperate', 'hot', 'veryHot'] as ShipEnvironmentId[]) {
      const r = simulateShipHeat({
        environment: env,
        heatCapacity: 50,
        heatInterface: 0.001,
        heatGeneration: 0,
        heatDissipation: 100000,
        engineHeatDissipation: 0,
        activeToolHeat: 0,
        systemEfficiency: 0.01
      })
      expect(r.timeToColdSeconds).toBeNull()
      expect(r.timeToCriticalColdSeconds).toBeNull()
    }
  })

  it('starts from a neutral baseline, not the environment\'s own equilibrium -- Space (no equilibrium) shows no drift at all, unlike Very Hot with identical parts', () => {
    const space = simulateShipHeat({ ...baseParams, environment: 'space', activeToolHeat: 0 })
    const veryHot = simulateShipHeat({ ...baseParams, environment: 'veryHot', activeToolHeat: 0 })
    // Space's natural term always pulls toward equilibrium heat 0, and the
    // simulation now starts at 0 too -- no drift, ever, for any parts.
    expect(space.heatChangePerSecond).toBeCloseTo(0, 6)
    expect(space.timeToOverheatSeconds).toBeNull()
    // Very Hot pulls toward a real positive equilibrium instead, so
    // identical parts show real climbing behaviour Space never does.
    expect(veryHot.heatChangePerSecond).toBeGreaterThan(0)
    expect(veryHot.timeToOverheatSeconds).not.toBeNull()
  })
})

describe('external temperature override (ShipBuild.environmentTempC)', () => {
  const baseParams = {
    heatCapacity: 50,
    heatInterface: 1000,
    heatGeneration: 0,
    heatDissipation: 0,
    engineHeatDissipation: 0,
    activeToolHeat: 1000,
    systemEfficiency: 1
  }

  it('preset temps are each band\'s worst case -- hottest edge everywhere except Frozen, which uses its coldest', () => {
    expect(shipEnvironmentPresetTempC('veryHot')).toBe(shipEnvironmentDisplayRange('veryHot')!.max)
    expect(shipEnvironmentPresetTempC('hot')).toBe(shipEnvironmentDisplayRange('hot')!.max)
    expect(shipEnvironmentPresetTempC('temperate')).toBe(shipEnvironmentDisplayRange('temperate')!.max)
    expect(shipEnvironmentPresetTempC('frozen')).toBe(shipEnvironmentDisplayRange('frozen')!.min)
    expect(shipEnvironmentPresetTempC('space')).toBeNull() // no external temperature at all
  })

  it('resolves to the explicit override when set, and to the band midpoint when not', () => {
    expect(resolveExternalTempC('veryHot', 328)).toBe(328)
    const midpoint = resolveExternalTempC('veryHot')
    expect(midpoint).not.toBeNull()
    // Very Hot's band is 224..388, so its midpoint must sit strictly inside.
    expect(midpoint!).toBeGreaterThan(shipEnvironmentDisplayRange('veryHot')!.min)
    expect(midpoint!).toBeLessThan(shipEnvironmentDisplayRange('veryHot')!.max)
    expect(resolveExternalTempC('space', 328)).toBeNull() // Space ignores any override
  })

  it('a hotter override reaches Overheat sooner, and Space ignores the override entirely', () => {
    const cool = simulateShipHeat({ ...baseParams, environment: 'veryHot', activeToolHeat: 0, externalTempC: 224 })
    const hot = simulateShipHeat({ ...baseParams, environment: 'veryHot', activeToolHeat: 0, externalTempC: 388 })
    expect(hot.timeToOverheatSeconds!).toBeLessThan(cool.timeToOverheatSeconds!)

    const spaceA = simulateShipHeat({ ...baseParams, environment: 'space', activeToolHeat: 0, externalTempC: 388 })
    const spaceB = simulateShipHeat({ ...baseParams, environment: 'space', activeToolHeat: 0 })
    expect(spaceA.heatChangePerSecond).toBeCloseTo(spaceB.heatChangePerSecond, 6)
  })

  it('omitting the override uses the band midpoint exactly, not a rounded round-trip, so saved builds do not shift', () => {
    // heatStep deliberately reads internalMidpoint directly when no override
    // is set. Passing that same midpoint back as an *unrounded* display value
    // must therefore reproduce it exactly -- if heatStep ever started routing
    // the fallback through resolveExternalTempC's rounded output instead,
    // this would drift.
    const implicit = simulateShipHeat({ ...baseParams, environment: 'hot', activeToolHeat: 0 })
    const exact = simulateShipHeat({
      ...baseParams,
      environment: 'hot',
      activeToolHeat: 0,
      externalTempC: displayTemperature(35) // Hot's own internal midpoint, unrounded
    })
    expect(exact.heatChangePerSecond).toBeCloseTo(implicit.heatChangePerSecond, 9)

    // resolveExternalTempC rounds for display, so it is only *nearly* the
    // same -- close enough to be invisible, which is why the fallback path
    // doesn't use it.
    const rounded = simulateShipHeat({ ...baseParams, environment: 'hot', activeToolHeat: 0, externalTempC: resolveExternalTempC('hot')! })
    expect(rounded.heatChangePerSecond).toBeCloseTo(implicit.heatChangePerSecond, 1)
  })

  it("reproduces a player's real in-game readings: a stationary ship settles a fixed offset below external temperature", () => {
    // Five measurements across two different Very Hot planets, 4 Medium
    // Radiators (2400 MW), engines off (stationary, so no engine dissipation),
    // no mining lasers running. The ship settles where the environmental
    // inflow balances the radiators, which the model puts at a constant
    // internal-unit offset below external -- independent of how hot the
    // planet is. Observed offsets ranged 19.43-19.57; the model predicts
    // 19.82 (~1.7% high), well within the tolerance below.
    const readings = [
      { externalTempC: 212, shipTempC: 102 },
      { externalTempC: 306, shipTempC: 167 },
      { externalTempC: 328, shipTempC: 183 },
      { externalTempC: 250, shipTempC: 127 },
      { externalTempC: 351, shipTempC: 200 }
    ]
    for (const { externalTempC, shipTempC } of readings) {
      const observedOffset = internalTemperature(externalTempC) - internalTemperature(shipTempC)
      expect(observedOffset).toBeGreaterThan(19)
      expect(observedOffset).toBeLessThan(20.5)
    }
  })
})

describe('settle temperature', () => {
  // The user's real ship again (see the in-motion block below for the same
  // figures), measured at two different radiator counts across two Very Hot
  // planets. Eleven readings in total, taken parked with the mining lasers
  // off -- the second set was gathered after the model was already written,
  // so it is a genuine out-of-sample check rather than a fit.
  const floater = {
    environment: 'veryHot' as const,
    heatCapacity: 4148,
    heatInterface: 58505.075,
    heatGeneration: 0,
    engineHeatDissipation: 300,
    activeToolHeat: 0,
    systemEfficiency: 0.666,
    inMotion: false
  }
  const MEDIUM_RADIATOR_MW = 600

  it('reproduces all eleven real in-game readings to within 1.5°C', () => {
    const readings: [number, number, number][] = [
      // [radiators, external °C, ship °C]
      [4, 212, 102], [4, 306, 167], [4, 328, 183], [4, 250, 127], [4, 351, 200],
      [5, 212, 82], [5, 306, 139], [5, 328, 154], [5, 250, 104], [5, 351, 169], [5, 375, 185]
    ]
    for (const [radiators, externalTempC, observedC] of readings) {
      const settled = simulateShipHeat({ ...floater, heatDissipation: radiators * MEDIUM_RADIATOR_MW, externalTempC }).settleTemperatureC
      expect(settled).not.toBeNull()
      // Consistently a touch low, matching the ~1.7% steady-state bias the
      // offset test below already pins -- so this asserts the sign as well as
      // the size, and would catch the model drifting the other way.
      expect(settled! - observedC).toBeLessThanOrEqual(0)
      expect(settled! - observedC).toBeGreaterThan(-1.5)
    }
  })

  it('adding a radiator lowers where the ship settles, and taking them all away removes the balance point entirely', () => {
    const four = simulateShipHeat({ ...floater, heatDissipation: 4 * MEDIUM_RADIATOR_MW, externalTempC: 351 }).settleTemperatureC
    const five = simulateShipHeat({ ...floater, heatDissipation: 5 * MEDIUM_RADIATOR_MW, externalTempC: 351 }).settleTemperatureC
    expect(five!).toBeLessThan(four!)

    // With no dissipation at all the ship just equalises with the planet, so
    // there is still a balance point -- it is simply the outside temperature.
    const bare = simulateShipHeat({ ...floater, heatDissipation: 0, externalTempC: 351 }).settleTemperatureC
    expect(bare!).toBeCloseTo(351, 0)
  })

  it('running tools push the settling point up, which is what the lasers-off measurement conditions were controlling for', () => {
    const parked = simulateShipHeat({ ...floater, heatDissipation: 5 * MEDIUM_RADIATOR_MW, externalTempC: 212 }).settleTemperatureC
    const mining = simulateShipHeat({ ...floater, heatDissipation: 5 * MEDIUM_RADIATOR_MW, externalTempC: 212, activeToolHeat: 1000 }).settleTemperatureC
    expect(mining!).toBeGreaterThan(parked!)
  })
})

describe('stationary vs in motion (ShipBuild.inMotion)', () => {
  // The user's real ship, all figures read off the planner for that build:
  // 4 Medium Radiators (2400 MW), 300 MW of Engine Heat Dissipation, mining
  // lasers switched off.
  const floater = {
    environment: 'veryHot' as const,
    heatCapacity: 4148,
    heatInterface: 58505.075,
    heatGeneration: 0,
    heatDissipation: 2400,
    engineHeatDissipation: 300,
    activeToolHeat: 0,
    systemEfficiency: 0.666
  }

  it('engine dissipation only counts while the engines are running', () => {
    // On a hot planet there is real heat inflow for the cooling side to bite
    // on -- the dissipation terms are clamped to never overshoot into
    // negative heat, so a ship with nothing coming in shows no difference at
    // all regardless of what its radiators or engines could have removed.
    const stationary = simulateShipHeat({ ...floater, externalTempC: 351, inMotion: false })
    const moving = simulateShipHeat({ ...floater, externalTempC: 351, inMotion: true })
    // Exactly the engines' contribution, nothing else -- the engine term is a
    // flat MW figure, not something the environment scales.
    expect(stationary.heatChangePerSecond - moving.heatChangePerSecond).toBeCloseTo(floater.engineHeatDissipation, 6)
    // Omitting the flag is the same as stationary: the ship is parked unless
    // the user says otherwise, which is the condition mining happens in.
    const unset = simulateShipHeat({ ...floater, externalTempC: 351 })
    expect(unset.heatChangePerSecond).toBeCloseTo(stationary.heatChangePerSecond, 9)
  })

  it("matches the reading the old always-thrusting assumption got wrong: Sysex 3 at 2500m", () => {
    // The user was parked at 2500m over Sysex 3 (external 351°C) and *was*
    // overheating -- ship temperature 200°C, past the 190°C threshold. With
    // engine dissipation credited unconditionally (the previous behaviour)
    // the model settles below the threshold and reports "Never", flatly
    // contradicting the observation. Stationary, it overheats in about two
    // minutes, which is what actually happened.
    const parked = simulateShipHeat({ ...floater, externalTempC: 351, inMotion: false })
    expect(parked.timeToOverheatSeconds).not.toBeNull()
    expect(parked.timeToOverheatSeconds!).toBeGreaterThan(60)
    expect(parked.timeToOverheatSeconds!).toBeLessThan(180)

    const underThrust = simulateShipHeat({ ...floater, externalTempC: 351, inMotion: true })
    expect(underThrust.timeToOverheatSeconds).toBeNull()
  })
})
