import { describe, expect, it } from 'vitest'
import {
  checkCockpitCount,
  checkInstallOnceCounts,
  checkPowerProduction,
  checkPowerStorage,
  checkEngineForce,
  checkPowerStorageCoversUsage,
  checkDecorationCap
} from '../shipValidity'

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

describe('checkPowerStorageCoversUsage', () => {
  // The game routes all draw through the batteries, so generation never
  // substitutes for capacity. Player's worked example: 510 to fly + 900 to
  // boost against 2 Flywheel Batteries (1000) and 2400 generation -- flies,
  // cannot boost.
  it('flags the reported case: the bank cannot cover flight plus boost', () => {
    expect(checkPowerStorageCoversUsage(1000, 1410)?.id).toBe('power-storage-capacity')
  })

  it('passes once storage covers the whole draw', () => {
    expect(checkPowerStorageCoversUsage(1500, 1410)).toBeNull()
    expect(checkPowerStorageCoversUsage(1410, 1410)).toBeNull() // exactly enough is enough
  })

  it('is unaffected by generation -- it never sees it', () => {
    // 2400 generation is irrelevant to the same 1000/1410 shortfall above;
    // the signature takes no generation argument at all, which is the point.
    expect(checkPowerStorageCoversUsage(1000, 1410)).not.toBeNull()
  })

  it('says nothing about a ship that draws no power', () => {
    expect(checkPowerStorageCoversUsage(0, 0)).toBeNull()
  })
})

describe('checkEngineForce', () => {
  // The game's own blocking message: "The engine force is insufficient."
  // isUnderpowered() computed this from the first Ship Planner round but only
  // ever coloured a stat with it -- it never reached validityIssues, so
  // Auto-Fill had no reason to fit an engine and could return a ship the game
  // would refuse to build.
  it('flags a ship whose engines cannot lift it', () => {
    expect(checkEngineForce(500, 300)?.id).toBe('engine-force')
  })

  it('flags a ship with weight and no engine at all -- the reported case', () => {
    expect(checkEngineForce(105, 0)?.id).toBe('engine-force')
  })

  it('passes once force matches weight', () => {
    expect(checkEngineForce(500, 500)).toBeNull()
    expect(checkEngineForce(500, 900)).toBeNull()
  })

  it('says nothing about a build with no weight yet', () => {
    expect(checkEngineForce(0, 0)).toBeNull()
  })
})
