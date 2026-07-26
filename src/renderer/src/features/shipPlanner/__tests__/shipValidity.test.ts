import { describe, expect, it } from 'vitest'
import { checkCockpitCount, checkInstallOnceCounts, checkPowerProduction, checkPowerStorage, checkDecorationCap } from '../shipValidity'

describe('checkCockpitCount', () => {
  it('passes with exactly 1 cockpit', () => {
    expect(checkCockpitCount(1)).toBeNull()
  })
  it('flags 0 cockpits', () => {
    expect(checkCockpitCount(0)?.id).toBe('cockpit-count')
  })
  it('flags more than 1 cockpit', () => {
    expect(checkCockpitCount(2)?.id).toBe('cockpit-count')
  })
})

describe('checkInstallOnceCounts', () => {
  it('is silent when every tagged group has 0 or 1', () => {
    expect(checkInstallOnceCounts({ 'FTL Engine': 1, Shield: 0 })).toEqual([])
  })
  it('flags each tag with more than 1, independently', () => {
    const issues = checkInstallOnceCounts({ 'FTL Engine': 2, Shield: 3 })
    expect(issues.map((i) => i.id).sort()).toEqual(['install-once-FTL Engine', 'install-once-Shield'])
  })
})

describe('checkPowerProduction', () => {
  it('passes with any positive generation', () => {
    expect(checkPowerProduction(1)).toBeNull()
  })
  it('flags zero generation', () => {
    expect(checkPowerProduction(0)?.id).toBe('power-production')
  })
})

describe('checkPowerStorage', () => {
  it('passes with any positive storage', () => {
    expect(checkPowerStorage(1)).toBeNull()
  })
  it('flags zero storage', () => {
    expect(checkPowerStorage(0)?.id).toBe('power-storage')
  })
})

describe('checkDecorationCap', () => {
  it('passes when points used are within capacity, including exactly at it', () => {
    expect(checkDecorationCap(10, 10)).toBeNull()
    expect(checkDecorationCap(0, 0)).toBeNull()
  })
  it('flags when points used exceed capacity', () => {
    expect(checkDecorationCap(11, 10)?.id).toBe('decoration-cap')
  })
})
