import { describe, expect, it } from 'vitest'
import { HULL_FRAMES, SHIP_PARTS } from '../data'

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
