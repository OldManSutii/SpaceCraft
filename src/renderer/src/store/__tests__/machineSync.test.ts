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
  },
  // Fixture placed buildings carry their "assigned recipe output" as
  // settings.recipeOutput -- mirrors the real resolvedRecipeFor's job
  // (map an instance to what it produces) without pulling in real recipe data.
  summedAssignedBuildingCountsAcrossActiveLayouts: (ls: Layout[], relevant: Set<string>) => {
    const totals: Record<string, number> = {}
    for (const l of ls) {
      if (!l.active) continue
      for (const p of l.data.placed) {
        const output = p.settings?.recipeOutput
        if (!output || !relevant.has(output)) continue
        totals[p.key] = (totals[p.key] || 0) + 1
      }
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
const fakeActiveState = { flagged: [] }
vi.mock('../../features/craftingCalculator/store', () => ({
  useCraftingPlansStore: { getState: () => ({ setMachineCount, activeState: () => fakeActiveState }) }
}))

let planRelevantNames = new Set<string>()
vi.mock('../../features/craftingCalculator/planSummary', () => ({
  computePlanSummary: () => ({ planRelevantNames })
}))

const { syncMachineCountsFromActiveBases } = await import('../machineSync')

function layout(id: string, active: boolean, placedKeys: string[], recipeOutputs: Record<string, string> = {}): Layout {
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
      placed: placedKeys.map((key, i) => ({
        id: i,
        key,
        col: 0,
        row: 0,
        w: 1,
        h: 1,
        rot: false,
        settings: recipeOutputs[key] ? { recipeOutput: recipeOutputs[key] } : undefined
      }))
    }
  }
}

beforeEach(() => {
  layouts.length = 0
  planRelevantNames = new Set()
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

  it('assignedMachinesOnly: counts only instances whose assigned recipe output the plan needs', () => {
    planRelevantNames = new Set(['Small Module Kit'])
    layouts.push(layout('a', true, ['assembler', 'assembler'], { assembler: 'Widget' }))
    // Second assembler above shares the same recipeOutput fixture key by building type, so give
    // it its own layout to assign a different output instead.
    layouts.push(layout('b', true, ['assembler'], { assembler: 'Small Module Kit' }))
    const { synced } = syncMachineCountsFromActiveBases({ assignedMachinesOnly: true })
    expect(synced).toEqual({ Assembler: 1 })
    expect(setMachineCount).toHaveBeenCalledWith('Assembler', 1)
  })

  it('assignedMachinesOnly: excludes instances with no recipe assigned at all', () => {
    planRelevantNames = new Set(['Small Module Kit'])
    layouts.push(layout('a', true, ['assembler']))
    const { synced } = syncMachineCountsFromActiveBases({ assignedMachinesOnly: true })
    expect(synced).toEqual({})
    expect(setMachineCount).not.toHaveBeenCalled()
  })

  it('assignedMachinesOnly: off (default) still counts every instance regardless of assignment', () => {
    planRelevantNames = new Set()
    layouts.push(layout('a', true, ['assembler', 'assembler']))
    const { synced } = syncMachineCountsFromActiveBases()
    expect(synced).toEqual({ Assembler: 2 })
  })
})
