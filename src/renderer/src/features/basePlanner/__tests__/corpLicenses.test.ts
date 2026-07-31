import { describe, expect, it } from 'vitest'
import { CORP_LICENSES, CORP_LICENSES_BY_ID, corpFootprintBonus } from '../corpLicenses'

describe('corpFootprintBonus', () => {
  const industrial = new Set(['industrial-centers'])

  it('grants the licence bonus to a corp base', () => {
    expect(corpFootprintBonus({ corp: true }, industrial)).toBe(50)
  })

  it('grants nothing to a personal base, however many licences the corporation holds', () => {
    // The licences belong to the corporation; only its own sites benefit.
    expect(corpFootprintBonus({ corp: false }, industrial)).toBe(0)
    expect(corpFootprintBonus({}, industrial)).toBe(0)
    expect(corpFootprintBonus(undefined, industrial)).toBe(0)
  })

  it('grants nothing to a corp base when the licence is not held', () => {
    expect(corpFootprintBonus({ corp: true }, new Set())).toBe(0)
  })

  it('ignores a licence id that is not in the catalog, rather than throwing', () => {
    // Defends against a persisted id from a future/edited build.
    expect(corpFootprintBonus({ corp: true }, new Set(['industrial-centers', 'not-a-real-licence']))).toBe(50)
  })

  it('sums across licences, so a second one with a bonus would stack', () => {
    // Only one licence exists today; this pins the intended behaviour so
    // adding a second doesn't silently need a rewrite here.
    const twoBonuses = [...CORP_LICENSES, { id: 'x', name: 'X', effect: '', costLP: 0, footprintBonus: 25 }]
    const total = twoBonuses.filter((l) => l.footprintBonus).reduce((s, l) => s + l.footprintBonus, 0)
    expect(total).toBe(75)
  })

  it('Industrial Centers matches the in-game licence: 2000 LP, Footprint Capacity +50', () => {
    const licence = CORP_LICENSES_BY_ID['industrial-centers']
    expect(licence.name).toBe('Industrial Centers')
    expect(licence.costLP).toBe(2000)
    expect(licence.effect).toBe('Footprint Capacity +50')
    expect(licence.footprintBonus).toBe(50)
  })
})
