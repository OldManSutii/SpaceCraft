import { describe, expect, it, vi } from 'vitest'
import type { BuildingDef, Layout, LayoutData, PlacedBuilding } from '../types'

const BUILDINGS: BuildingDef[] = [
  { key: 'hub', name: 'Hub', category: 'Command', w: 1, h: 1, overlay: false, power: -50, footprint: -10, icon: 'hub', mats: {} },
  {
    key: 'smelter',
    name: 'Smelter',
    category: 'Crafting',
    w: 1,
    h: 1,
    overlay: false,
    power: 8,
    footprint: 3,
    icon: 'smelter',
    mats: { Concrete: 10 },
    config: {
      type: 'variant',
      field: 'type',
      default: 'Ore',
      options: {
        Ore: { power: 8, mats: { Concrete: 10 }, icon: 'ore', materials: { 'Iron Ore': 'iron' } },
        Crystals: { power: 4, mats: { Concrete: 10, Glass: 2 }, icon: 'crystals' }
      }
    }
  },
  {
    key: 'transmitter',
    name: 'Power Transmitter',
    category: 'Power',
    w: 1,
    h: 1,
    overlay: false,
    power: 0,
    footprint: 5,
    icon: 'tx',
    mats: {},
    config: { type: 'customPower', default: 0 }
  },
  {
    key: 'farm',
    name: 'Xenic Farm',
    category: 'Crafting',
    w: 3,
    h: 2,
    overlay: false,
    power: 10,
    footprint: 5,
    icon: 'farm',
    mats: { Concrete: 50 },
    config: {
      type: 'options',
      fields: [
        { key: 'temperature', label: 'Temp', default: 'Temperate', options: { Temperate: 0, Cold: 30, Hot: 60 } },
        { key: 'lighting', label: 'Light', default: 'None', options: { None: 0, UV: 20 } }
      ]
    }
  },
  { key: 'pylon', name: 'Pylon', category: 'Pylon', w: 1, h: 1, overlay: true, power: 0, footprint: 0, icon: 'pylon', mats: { 'Magnetic Coil': 1 } }
]
const BMAP = Object.fromEntries(BUILDINGS.map((b) => [b.key, b]))

vi.mock('../data', () => ({ BUILDINGS, BMAP, CATEGORY_ORDER: ['Command', 'Crafting', 'Power', 'Pylon'] }))

const {
  fitsInBounds,
  collides,
  instancePower,
  instanceMats,
  computeMaterialsTotals,
  computeSummary,
  occupancyMap,
  blankLayoutData,
  summedBuildingCountsAcrossActiveLayouts
} = await import('../layoutLogic')

function blankLayout(overrides: Partial<LayoutData> = {}): LayoutData {
  return { cols: 24, rows: 24, cell: 54, placed: [], overlayCounts: {}, nextId: 1, ...overrides }
}

describe('blankLayoutData', () => {
  it('uses an odd grid size so the auto-placed Base HUB lands on a true center cell', () => {
    const layout = blankLayoutData()
    expect(layout.cols).toBe(25)
    expect(layout.rows).toBe(25)
    const hub = layout.placed.find((p) => p.key === 'base_hub')
    expect(hub).toMatchObject({ col: 12, row: 12 })
    // 12 columns/rows on either side of the hub — a true center, not straddling two cells.
    expect(hub!.col).toBe((layout.cols - 1) / 2)
    expect(hub!.row).toBe((layout.rows - 1) / 2)
  })
})

describe('fitsInBounds / collides', () => {
  it('rejects placements outside the grid', () => {
    const layout = blankLayout()
    expect(fitsInBounds(layout, -1, 0, 1, 1)).toBe(false)
    expect(fitsInBounds(layout, 23, 23, 2, 2)).toBe(false)
    expect(fitsInBounds(layout, 23, 23, 1, 1)).toBe(true)
  })

  it('detects overlap between a multi-cell building and a candidate placement', () => {
    const p: PlacedBuilding = { id: 1, key: 'farm', col: 5, row: 5, w: 3, h: 2, rot: false }
    const layout = blankLayout({ placed: [p] })
    expect(collides(layout, 6, 5, 1, 1)).toBe(true) // inside the 3x2 footprint
    expect(collides(layout, 8, 5, 1, 1)).toBe(false) // just outside it
    expect(collides(layout, 5, 5, 3, 2, 1)).toBe(false) // ignoring its own id (e.g. checking a rotation in place)
  })

  it('builds an occupancy map covering every cell of a multi-cell building', () => {
    const p: PlacedBuilding = { id: 7, key: 'farm', col: 0, row: 0, w: 3, h: 2, rot: false }
    const map = occupancyMap([p])
    expect(Object.keys(map)).toHaveLength(6)
    expect(map['2,1']).toBe(7)
  })
})

describe('instancePower / instanceMats', () => {
  it('variant: uses the selected option power/mats, falling back to the config default', () => {
    const p: PlacedBuilding = { id: 1, key: 'smelter', col: 0, row: 0, w: 1, h: 1, rot: false, settings: { type: 'Crystals' } }
    expect(instancePower(p, BMAP.smelter)).toBe(4)
    expect(instanceMats(p, BMAP.smelter)).toEqual({ Concrete: 10, Glass: 2 })

    const unset: PlacedBuilding = { id: 2, key: 'smelter', col: 0, row: 0, w: 1, h: 1, rot: false }
    expect(instancePower(unset, BMAP.smelter)).toBe(8) // config.default = 'Ore'
  })

  it('customPower: uses the per-instance override, falling back to the config default', () => {
    const p: PlacedBuilding = { id: 1, key: 'transmitter', col: 0, row: 0, w: 1, h: 1, rot: false, customPower: -25 }
    expect(instancePower(p, BMAP.transmitter)).toBe(-25)

    const unset: PlacedBuilding = { id: 2, key: 'transmitter', col: 0, row: 0, w: 1, h: 1, rot: false }
    expect(instancePower(unset, BMAP.transmitter)).toBe(0)
  })

  it('options: adds every field\'s selected delta on top of the building\'s base power', () => {
    const p: PlacedBuilding = {
      id: 1,
      key: 'farm',
      col: 0,
      row: 0,
      w: 3,
      h: 2,
      rot: false,
      settings: { temperature: 'Hot', lighting: 'UV' }
    }
    expect(instancePower(p, BMAP.farm)).toBe(90) // base(10) + Hot(60) + UV(20)

    const defaults: PlacedBuilding = { id: 2, key: 'farm', col: 0, row: 0, w: 3, h: 2, rot: false }
    expect(instancePower(defaults, BMAP.farm)).toBe(10) // base(10) + Temperate(0) + None(0)
  })
})

describe('computeMaterialsTotals / computeSummary', () => {
  it('sums placed-building materials with overlay (support item) materials scaled by count', () => {
    const layout = blankLayout({
      placed: [{ id: 1, key: 'smelter', col: 0, row: 0, w: 1, h: 1, rot: false, settings: { type: 'Crystals' } }],
      overlayCounts: { pylon: 3 }
    })
    const mats = computeMaterialsTotals(layout)
    expect(mats).toEqual({ Concrete: 10, Glass: 2, 'Magnetic Coil': 3 })
  })

  it('reports net power/footprint as generation minus draw, and per-building counts', () => {
    const layout = blankLayout({
      placed: [
        { id: 1, key: 'hub', col: 0, row: 0, w: 1, h: 1, rot: false },
        { id: 2, key: 'smelter', col: 1, row: 0, w: 1, h: 1, rot: false } // default Ore: power 8 (draw)
      ]
    })
    const summary = computeSummary(layout)
    // hub generates 50, smelter draws 8 -> net power = -(-50 + 8) = 42
    expect(summary.netPower).toBe(42)
    expect(summary.powerAvail).toBe(50)
    expect(summary.powerUsed).toBe(8)
    // hub footprint -10 (generates 10), smelter +3 (uses 3) -> net = -(-10+3) = 7
    expect(summary.netFootprint).toBe(7)
    expect(summary.counts).toEqual({ hub: 1, smelter: 1 })
  })
})

describe('summedBuildingCountsAcrossActiveLayouts', () => {
  function layout(id: string, active: boolean | undefined, placed: PlacedBuilding[]): Layout {
    return { id, name: id, active, data: blankLayout({ placed }) }
  }

  it('ignores layouts not marked active', () => {
    const layouts = [
      layout('a', true, [{ id: 1, key: 'smelter', col: 0, row: 0, w: 1, h: 1, rot: false }]),
      layout('b', false, [{ id: 1, key: 'smelter', col: 0, row: 0, w: 1, h: 1, rot: false }]),
      layout('c', undefined, [{ id: 1, key: 'smelter', col: 0, row: 0, w: 1, h: 1, rot: false }])
    ]
    expect(summedBuildingCountsAcrossActiveLayouts(layouts)).toEqual({ smelter: 1 })
  })

  it('sums the same building key across multiple active layouts', () => {
    const layouts = [
      layout('a', true, [{ id: 1, key: 'smelter', col: 0, row: 0, w: 1, h: 1, rot: false }]),
      layout('b', true, [
        { id: 1, key: 'smelter', col: 0, row: 0, w: 1, h: 1, rot: false },
        { id: 2, key: 'smelter', col: 1, row: 0, w: 1, h: 1, rot: false }
      ])
    ]
    expect(summedBuildingCountsAcrossActiveLayouts(layouts)).toEqual({ smelter: 3 })
  })

  it('returns an empty object when no layout is active', () => {
    const layouts = [layout('a', false, [{ id: 1, key: 'smelter', col: 0, row: 0, w: 1, h: 1, rot: false }])]
    expect(summedBuildingCountsAcrossActiveLayouts(layouts)).toEqual({})
  })
})
