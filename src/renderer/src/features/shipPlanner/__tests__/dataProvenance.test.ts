import { describe, expect, it } from 'vitest'
import { HULL_FRAMES, SHIP_PARTS } from '../data'
import { statDisplayValue } from '../statLabels'

/**
 * A durable record of the full CDB audit documented in docs/V2-ROADMAP.md,
 * not just a one-time claim in a chat message: every hull frame and ship
 * part currently in this planner has had its stats individually
 * cross-checked value-for-value against a direct CastleDB export. This test
 * keeps that claim honest going forward — a future item added without
 * setting `cdbVerified: true` fails here as a reminder to actually check it
 * against the CDB (or, if it genuinely can't be checked that way, to say so
 * explicitly rather than silently miss the flag).
 */
describe('cdbVerified coverage', () => {
  it('every hull frame is marked cdbVerified', () => {
    const unverified = HULL_FRAMES.filter((f) => !f.cdbVerified).map((f) => f.itemName)
    expect(unverified).toEqual([])
  })

  it('every ship part is marked cdbVerified', () => {
    const unverified = SHIP_PARTS.filter((p) => !p.cdbVerified).map((p) => p.itemName)
    expect(unverified).toEqual([])
  })
})

describe('DisplayBase100 stats', () => {
  // The game's `attribute@props` flags enum names bit 14 `DisplayBase100`, and
  // exactly two attributes carry it: Maneuvrability and BatteryEfficiency.
  // shipParts.json stores the CDB's own raw number, so the x100 has to happen
  // at display time -- otherwise a BESS Module reads "0.7 %" where the game
  // says "70 %".
  it('scales theoreticalEfficiency to the percentage the game prints', () => {
    expect(statDisplayValue('theoreticalEfficiency', 0.7)).toBeCloseTo(70)
    expect(statDisplayValue('theoreticalEfficiency', 1)).toBeCloseTo(100)
  })

  it('leaves every other stat alone', () => {
    expect(statDisplayValue('weight', 0.7)).toBe(0.7)
    expect(statDisplayValue('thrust', 250)).toBe(250)
  })

  it('still stores the raw CDB value on the parts themselves', () => {
    const bess = SHIP_PARTS.find((p) => p.itemName === 'BESS Module')
    expect(bess?.stats.theoreticalEfficiency?.value).toBe(0.7)
  })
})
