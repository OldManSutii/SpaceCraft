import { describe, expect, it, vi, beforeEach } from 'vitest'
import type { Layout } from '../../features/basePlanner/types'

const layouts: Layout[] = []

vi.mock('../../features/basePlanner/store', () => ({
  useBasePlannerStore: { getState: () => ({ layoutsState: { layouts, activeLayoutId: '' } }) }
}))

vi.mock('../../features/basePlanner/layoutLogic', () => ({
  // Real summing logic isn't the point of this test -- just tallies each
  // active layout's placed building keys, mirroring the real function's
  // contract closely enough to exercise machineSync's own mapping logic.
  summedBuildingCountsAcrossActiveLayouts: (ls: Layout[]) => {
    const totals: Record<string, number> = {}
    for (const l of ls) {
      if (!l.active) continue
      for (const p of l.data.placed) totals[p.key] = (totals[p.key] || 0) + 1
    }
    return totals
  }
}))

vi.mock('../../features/basePlanner/data', () => ({
  BMAP: {
    assembler: { key: 'assembler', name: 'Assembler' },
    xenic_farm: { key: 'xenic_farm', name: 'Xenic Farm' },
    warehouse: { key: 'warehouse', name: 'Warehouse' }
  }
}))

vi.mock('../../data/machineRecipes', () => ({
  BUILDING_TO_MACHINE: { Assembler: 'Assembler', 'Xenic Farm': 'Seed Extractor' },
  MANUAL_OPERATION_MACHINES: new Set(['Seed Extractor'])
}))

const setMachineCount = vi.fn()
vi.mock('../../features/craftingCalculator/store', () => ({
  useCraftingPlansStore: { getState: () => ({ setMachineCount }) }
}))

const { syncMachineCountsFromActiveBases } = await import('../machineSync')

function layout(id: string, active: boolean, placedKeys: string[]): Layout {
  return {
    id,
    name: id,
    active,
    data: {
      cols: 1,
      rows: 1,
      cell: 1,
      overlayCounts: {},
      nextId: 1,
      placed: placedKeys.map((key, i) => ({ id: i, key, col: 0, row: 0, w: 1, h: 1, rot: false }))
    }
  }
}

beforeEach(() => {
  layouts.length = 0
  setMachineCount.mockClear()
})

describe('syncMachineCountsFromActiveBases', () => {
  it('maps building names to machine names and calls setMachineCount for each', () => {
    layouts.push(layout('a', true, ['assembler', 'assembler']))
    const { synced } = syncMachineCountsFromActiveBases()
    expect(synced).toEqual({ Assembler: 2 })
    expect(setMachineCount).toHaveBeenCalledWith('Assembler', 2)
  })

  it('skips buildings with no BUILDING_TO_MACHINE entry, without erroring', () => {
    layouts.push(layout('a', true, ['warehouse']))
    const { synced } = syncMachineCountsFromActiveBases()
    expect(synced).toEqual({})
    expect(setMachineCount).not.toHaveBeenCalled()
  })

  it('excludes manual-operation machines (Seed Extractor) entirely', () => {
    layouts.push(layout('a', true, ['xenic_farm']))
    const { synced } = syncMachineCountsFromActiveBases()
    expect(synced).toEqual({})
    expect(setMachineCount).not.toHaveBeenCalled()
  })

  it('returns an empty result and calls nothing when no layout is active', () => {
    layouts.push(layout('a', false, ['assembler']))
    const { synced } = syncMachineCountsFromActiveBases()
    expect(synced).toEqual({})
    expect(setMachineCount).not.toHaveBeenCalled()
  })
})
