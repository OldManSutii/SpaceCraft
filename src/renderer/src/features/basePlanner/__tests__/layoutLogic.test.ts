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
  { key: 'pylon', name: 'Pylon', category: 'Pylon', w: 1, h: 1, overlay: true, power: 0, footprint: 0, icon: 'pylon', mats: { 'Magnetic Coil': 1 } },
  {
    key: 'assembler',
    name: 'Assembler',
    category: 'Crafting',
    w: 1,
    h: 1,
    overlay: false,
    power: 4,
    footprint: 3,
    icon: 'assembler',
    mats: { Concrete: 40 },
    config: { type: 'recipe', field: 'recipe', default: '' }
  }
]
const BMAP = Object.fromEntries(BUILDINGS.map((b) => [b.key, b]))

vi.mock('../data', () => ({ BUILDINGS, BMAP, CATEGORY_ORDER: ['Command', 'Crafting', 'Power', 'Pylon'] }))

// Test doubles for the recipe-resolution surface: layoutLogic.ts's own job is deciding *which*
// recipe a placed building is running and summing rates across a layout, not the rate math
// itself -- real duration-string parsing/outputPerHour/inputRatesPerHour are covered by
// data/__tests__/machineRecipes.test.ts -- so these fixture "recipes" carry pre-computed rates
// directly (an `output`/`inputs` bag standing in for perHour/ratesPerHour) rather than a
// machineTime string, and the mocked outputPerHour/inputRatesPerHour just read them straight off.
const RECIPES_BY_KEY: Record<string, { itemName: string; output: number; inputs: Record<string, number> }> = {
  'Wire#0': { itemName: 'Wire', output: 80, inputs: { Copper: 160 } },
  'Nut and Bolt#0': { itemName: 'Nut and Bolt', output: 40, inputs: { Steel: 40 } }
}
// Iron Ore -> Iron Ingot mirrors a real single-input Smelter recipe (Ore/Nuggets tier, keyed by
// its one input name); B-Titanium Ingot mirrors a real multi-input Alloys-tier recipe, which has
// no single input to key off and so is keyed by its own output name instead -- see
// smelterRecipeForMaterial's doc comment for why both label forms exist.
const SMELTER_BY_MATERIAL: Record<string, { itemName: string; output: number; inputs: Record<string, number> }> = {
  'Iron Ore': { itemName: 'Iron Ingot', output: 100, inputs: { 'Iron Ore': 200 } },
  'B-Titanium Ingot': { itemName: 'B-Titanium Ingot', output: 50, inputs: { 'Titanium Ingot': 60, 'Vanadium Ingot': 15 } }
}

vi.mock('../../../data/machineRecipes', () => ({
  recipeForKey: (key: string | undefined) => {
    const r = key ? RECIPES_BY_KEY[key] : undefined
    return r ? { itemName: r.itemName, recipe: r } : null
  },
  smelterRecipeForMaterial: (material: string | undefined) => {
    const r = material ? SMELTER_BY_MATERIAL[material] : undefined
    return r ? { itemName: r.itemName, recipe: r } : null
  },
  outputPerHour: (recipe: { output: number }) => recipe.output,
  inputRatesPerHour: (recipe: { inputs: Record<string, number> }) => recipe.inputs,
  // 'Gizmo#0' has a real modeled power (7); every other key is null (unmodeled), so
  // instancePower()/resolvePower() fall back to the building's own static def.power in that
  // case -- exactly what the existing power assertions below already expect (e.g. "two
  // assemblers draw 4 each" == Assembler's static buildings.json power, not a per-recipe
  // override, since those use 'Wire#0' which has no modeled power here).
  recipePowerForKey: (key: string | undefined) => (key === 'Gizmo#0' ? 7 : null)
}))

const {
  fitsInBounds,
  collides,
  instancePower,
  instanceMats,
  computeMaterialsTotals,
  computeSummary,
  occupancyMap,
  blankLayoutData,
  summedBuildingCountsAcrossActiveLayouts,
  summedAssignedBuildingCountsAcrossActiveLayouts,
  computeLayoutOutputRates,
  computeLayoutInputRates,
  computeCombinedSummary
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

  it('recipe: uses the selected recipe\'s real modeled power when available', () => {
    const p: PlacedBuilding = { id: 1, key: 'assembler', col: 0, row: 0, w: 1, h: 1, rot: false, settings: { recipe: 'Gizmo#0' } }
    expect(instancePower(p, BMAP.assembler)).toBe(7)
  })

  it('recipe: falls back to the building\'s static power when the selected recipe has no power modeled, or none is selected yet', () => {
    const unmodeled: PlacedBuilding = { id: 1, key: 'assembler', col: 0, row: 0, w: 1, h: 1, rot: false, settings: { recipe: 'Wire#0' } }
    expect(instancePower(unmodeled, BMAP.assembler)).toBe(4) // Assembler's static buildings.json power

    const unset: PlacedBuilding = { id: 2, key: 'assembler', col: 0, row: 0, w: 1, h: 1, rot: false }
    expect(instancePower(unset, BMAP.assembler)).toBe(4)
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

  it('onlyIds restricts computeMaterialsTotals to the selected instances, excluding bulk overlay counters', () => {
    const layout = blankLayout({
      placed: [
        { id: 1, key: 'hub', col: 0, row: 0, w: 1, h: 1, rot: false },
        { id: 2, key: 'smelter', col: 1, row: 0, w: 1, h: 1, rot: false, settings: { type: 'Crystals' } }
      ],
      overlayCounts: { pylon: 3 }
    })
    expect(computeMaterialsTotals(layout, new Set([2]))).toEqual({ Concrete: 10, Glass: 2 })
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

  it('adds bonus footprint to the available side only, leaving what is used alone', () => {
    const layout = blankLayout({
      placed: [
        { id: 1, key: 'hub', col: 0, row: 0, w: 1, h: 1, rot: false },
        { id: 2, key: 'smelter', col: 1, row: 0, w: 1, h: 1, rot: false }
      ]
    })
    const base = computeSummary(layout)
    const withLicence = computeSummary(layout, 50)
    expect(withLicence.fpAvail).toBe(base.fpAvail + 50)
    expect(withLicence.fpUsed).toBe(base.fpUsed) // capacity, not consumption
    expect(withLicence.netFootprint).toBe(base.netFootprint + 50)
    // Nothing else moves -- it is footprint capacity, not a building.
    expect(withLicence.netPower).toBe(base.netPower)
    expect(withLicence.counts).toEqual(base.counts)
    expect(withLicence.materials).toEqual(base.materials)
  })

  it('onlyIds restricts every total to just those placed instances (Base Planner multi-select)', () => {
    const layout = blankLayout({
      placed: [
        { id: 1, key: 'hub', col: 0, row: 0, w: 1, h: 1, rot: false },
        { id: 2, key: 'smelter', col: 1, row: 0, w: 1, h: 1, rot: false }, // default Ore: power 8, Concrete 10
        { id: 3, key: 'smelter', col: 2, row: 0, w: 1, h: 1, rot: false, settings: { type: 'Crystals' } } // power 4, Concrete 10 + Glass 2
      ],
      overlayCounts: { pylon: 3 }
    })
    const selected = computeSummary(layout, 0, new Set([2, 3]))
    // Only the two smelters count -- the hub and the bulk pylon counter are excluded.
    expect(selected.counts).toEqual({ smelter: 2 })
    expect(selected.materials).toEqual({ Concrete: 20, Glass: 2 })
    expect(selected.powerUsed).toBe(12) // 8 + 4
    expect(selected.powerAvail).toBe(0) // the generating hub isn't selected
    expect(selected.netPower).toBe(-12)
  })

  it('onlyIds ignores bonusFootprint -- it is a base-wide grant, not a selected building’s own contribution', () => {
    const layout = blankLayout({
      placed: [{ id: 1, key: 'hub', col: 0, row: 0, w: 1, h: 1, rot: false }]
    })
    const selected = computeSummary(layout, 50, new Set([1]))
    expect(selected.fpAvail).toBe(10) // hub's own -10 footprint (generates 10), no +50 bonus mixed in
  })

  it('an empty onlyIds set (nothing actually selected) yields all-zero totals rather than falling back to the whole layout', () => {
    const layout = blankLayout({
      placed: [{ id: 1, key: 'hub', col: 0, row: 0, w: 1, h: 1, rot: false }],
      overlayCounts: { pylon: 3 }
    })
    const selected = computeSummary(layout, 0, new Set())
    expect(selected.counts).toEqual({})
    expect(selected.materials).toEqual({})
    expect(selected.netPower).toBeCloseTo(0) // -totalPower is -0 when nothing tallied, not === 0 under Object.is
  })

  it('poweredOn: false drops a building out of power totals but leaves footprint/materials/counts untouched -- it was still built, just switched off', () => {
    const layout = blankLayout({
      placed: [
        { id: 1, key: 'hub', col: 0, row: 0, w: 1, h: 1, rot: false },
        { id: 2, key: 'smelter', col: 1, row: 0, w: 1, h: 1, rot: false, poweredOn: false } // draws 8, Concrete 10, footprint 3
      ]
    })
    const summary = computeSummary(layout)
    expect(summary.powerUsed).toBe(0) // the smelter's draw no longer counts
    expect(summary.netPower).toBe(50) // just the hub's generation
    expect(summary.powerByType.smelter).toBeUndefined()
    // Unaffected: it was still built.
    expect(summary.materials).toEqual({ Concrete: 10 })
    expect(summary.counts).toEqual({ hub: 1, smelter: 1 })
    expect(summary.fpUsed).toBe(3)
  })

  it('poweredOn undefined (a persisted layout predating this field) behaves as on, same as poweredOn: true', () => {
    const layout = blankLayout({
      placed: [{ id: 1, key: 'smelter', col: 0, row: 0, w: 1, h: 1, rot: false }]
    })
    const withField = computeSummary({ ...layout, placed: [{ ...layout.placed[0], poweredOn: true }] })
    const withoutField = computeSummary(layout)
    expect(withoutField.powerUsed).toBe(withField.powerUsed)
    expect(withoutField.powerUsed).toBe(8)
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

describe('summedAssignedBuildingCountsAcrossActiveLayouts', () => {
  function layout(id: string, active: boolean, placed: PlacedBuilding[]): Layout {
    return { id, name: id, active, data: blankLayout({ placed }) }
  }

  it('counts only instances whose assigned recipe output is in the relevant set', () => {
    const layouts = [
      layout('a', true, [
        { id: 1, key: 'assembler', col: 0, row: 0, w: 1, h: 1, rot: false, settings: { recipe: 'Wire#0' } },
        { id: 2, key: 'assembler', col: 1, row: 0, w: 1, h: 1, rot: false, settings: { recipe: 'Nut and Bolt#0' } }
      ])
    ]
    expect(summedAssignedBuildingCountsAcrossActiveLayouts(layouts, new Set(['Wire']))).toEqual({ assembler: 1 })
  })

  it('covers Smelter via settings.material same as computeLayoutOutputRates', () => {
    const layouts = [
      layout('a', true, [{ id: 1, key: 'smelter', col: 0, row: 0, w: 1, h: 1, rot: false, settings: { material: 'Iron Ore' } }])
    ]
    expect(summedAssignedBuildingCountsAcrossActiveLayouts(layouts, new Set(['Iron Ingot']))).toEqual({ smelter: 1 })
    expect(summedAssignedBuildingCountsAcrossActiveLayouts(layouts, new Set(['Something Else']))).toEqual({})
  })

  it('excludes instances with no recipe assigned yet, and buildings with no recipe-capable config', () => {
    const layouts = [
      layout('a', true, [
        { id: 1, key: 'assembler', col: 0, row: 0, w: 1, h: 1, rot: false }, // no recipe chosen
        { id: 2, key: 'hub', col: 1, row: 0, w: 1, h: 1, rot: false }
      ])
    ]
    expect(summedAssignedBuildingCountsAcrossActiveLayouts(layouts, new Set(['Wire']))).toEqual({})
  })

  it('ignores layouts not marked active', () => {
    const layouts = [
      layout('a', false, [{ id: 1, key: 'assembler', col: 0, row: 0, w: 1, h: 1, rot: false, settings: { recipe: 'Wire#0' } }])
    ]
    expect(summedAssignedBuildingCountsAcrossActiveLayouts(layouts, new Set(['Wire']))).toEqual({})
  })
})

describe('computeLayoutOutputRates', () => {
  it('sums output rate for recipe-config buildings with a chosen recipe', () => {
    const layout = blankLayout({
      placed: [
        { id: 1, key: 'assembler', col: 0, row: 0, w: 1, h: 1, rot: false, settings: { recipe: 'Wire#0' } },
        { id: 2, key: 'assembler', col: 1, row: 0, w: 1, h: 1, rot: false, settings: { recipe: 'Wire#0' } },
        { id: 3, key: 'assembler', col: 2, row: 0, w: 1, h: 1, rot: false, settings: { recipe: 'Nut and Bolt#0' } }
      ]
    })
    expect(computeLayoutOutputRates(layout)).toEqual({ Wire: 160, 'Nut and Bolt': 40 })
  })

  it('ignores an assembler with no recipe chosen yet, without erroring', () => {
    const layout = blankLayout({
      placed: [{ id: 1, key: 'assembler', col: 0, row: 0, w: 1, h: 1, rot: false, settings: { recipe: '' } }]
    })
    expect(computeLayoutOutputRates(layout)).toEqual({})
  })

  it('ignores buildings with no recipe-capable config at all', () => {
    const layout = blankLayout({ placed: [{ id: 1, key: 'hub', col: 0, row: 0, w: 1, h: 1, rot: false }] })
    expect(computeLayoutOutputRates(layout)).toEqual({})
  })

  it('ignores a smelter with no material chosen yet, without erroring', () => {
    const layout = blankLayout({ placed: [{ id: 1, key: 'smelter', col: 0, row: 0, w: 1, h: 1, rot: false }] })
    expect(computeLayoutOutputRates(layout)).toEqual({})
  })

  it('resolves a smelter\'s output through its settings.material field, not a recipeKey', () => {
    // Smelter has no `recipe`-type config -- its tier field ('type': Ore/Nuggets/Alloys) only
    // picks a build-cost/icon set, and the actual material choice lives in the separate
    // ad-hoc `settings.material` field (see PlacedSettings's own doc comment). This is the bug
    // fixed here: computeLayoutOutputRates used to only handle `config.type === 'recipe'`
    // buildings and silently skipped Smelter's different shape entirely.
    const layout = blankLayout({
      placed: [
        { id: 1, key: 'smelter', col: 0, row: 0, w: 1, h: 1, rot: false, settings: { type: 'Ore', material: 'Iron Ore' } },
        { id: 2, key: 'smelter', col: 1, row: 0, w: 1, h: 1, rot: false, settings: { type: 'Alloys', material: 'B-Titanium Ingot' } }
      ]
    })
    expect(computeLayoutOutputRates(layout)).toEqual({ 'Iron Ingot': 100, 'B-Titanium Ingot': 50 })
  })

  it('onlyIds restricts the sum to just the selected instances', () => {
    const layout = blankLayout({
      placed: [
        { id: 1, key: 'assembler', col: 0, row: 0, w: 1, h: 1, rot: false, settings: { recipe: 'Wire#0' } },
        { id: 2, key: 'assembler', col: 1, row: 0, w: 1, h: 1, rot: false, settings: { recipe: 'Wire#0' } },
        { id: 3, key: 'assembler', col: 2, row: 0, w: 1, h: 1, rot: false, settings: { recipe: 'Nut and Bolt#0' } }
      ]
    })
    expect(computeLayoutOutputRates(layout, new Set([1, 3]))).toEqual({ Wire: 80, 'Nut and Bolt': 40 })
  })

  it('excludes a powered-off building from output rates entirely', () => {
    const layout = blankLayout({
      placed: [
        { id: 1, key: 'assembler', col: 0, row: 0, w: 1, h: 1, rot: false, settings: { recipe: 'Wire#0' } },
        { id: 2, key: 'assembler', col: 1, row: 0, w: 1, h: 1, rot: false, settings: { recipe: 'Wire#0' }, poweredOn: false }
      ]
    })
    expect(computeLayoutOutputRates(layout)).toEqual({ Wire: 80 })
  })
})

describe('computeLayoutInputRates', () => {
  it('sums input-consumption rate for recipe-config buildings with a chosen recipe', () => {
    const layout = blankLayout({
      placed: [
        { id: 1, key: 'assembler', col: 0, row: 0, w: 1, h: 1, rot: false, settings: { recipe: 'Wire#0' } },
        { id: 2, key: 'assembler', col: 1, row: 0, w: 1, h: 1, rot: false, settings: { recipe: 'Wire#0' } },
        { id: 3, key: 'assembler', col: 2, row: 0, w: 1, h: 1, rot: false, settings: { recipe: 'Nut and Bolt#0' } }
      ]
    })
    expect(computeLayoutInputRates(layout)).toEqual({ Copper: 320, Steel: 40 })
  })

  it('sums a smelter\'s input consumption through settings.material, including a multi-input recipe', () => {
    const layout = blankLayout({
      placed: [
        { id: 1, key: 'smelter', col: 0, row: 0, w: 1, h: 1, rot: false, settings: { type: 'Ore', material: 'Iron Ore' } },
        { id: 2, key: 'smelter', col: 1, row: 0, w: 1, h: 1, rot: false, settings: { type: 'Alloys', material: 'B-Titanium Ingot' } }
      ]
    })
    expect(computeLayoutInputRates(layout)).toEqual({ 'Iron Ore': 200, 'Titanium Ingot': 60, 'Vanadium Ingot': 15 })
  })

  it('ignores buildings with nothing chosen, or no recipe-capable config at all', () => {
    const layout = blankLayout({
      placed: [
        { id: 1, key: 'hub', col: 0, row: 0, w: 1, h: 1, rot: false },
        { id: 2, key: 'assembler', col: 1, row: 0, w: 1, h: 1, rot: false, settings: { recipe: '' } },
        { id: 3, key: 'smelter', col: 2, row: 0, w: 1, h: 1, rot: false }
      ]
    })
    expect(computeLayoutInputRates(layout)).toEqual({})
  })

  it('onlyIds restricts the sum to just the selected instances', () => {
    const layout = blankLayout({
      placed: [
        { id: 1, key: 'smelter', col: 0, row: 0, w: 1, h: 1, rot: false, settings: { type: 'Ore', material: 'Iron Ore' } },
        { id: 2, key: 'smelter', col: 1, row: 0, w: 1, h: 1, rot: false, settings: { type: 'Alloys', material: 'B-Titanium Ingot' } }
      ]
    })
    expect(computeLayoutInputRates(layout, new Set([1]))).toEqual({ 'Iron Ore': 200 })
  })

  it('excludes a powered-off building from input rates entirely', () => {
    const layout = blankLayout({
      placed: [
        { id: 1, key: 'smelter', col: 0, row: 0, w: 1, h: 1, rot: false, settings: { type: 'Ore', material: 'Iron Ore' } },
        { id: 2, key: 'smelter', col: 1, row: 0, w: 1, h: 1, rot: false, settings: { type: 'Ore', material: 'Iron Ore' }, poweredOn: false }
      ]
    })
    expect(computeLayoutInputRates(layout)).toEqual({ 'Iron Ore': 200 })
  })
})

describe('computeCombinedSummary', () => {
  function layout(id: string, placed: PlacedBuilding[]): Layout {
    return { id, name: id, data: blankLayout({ placed }) }
  }

  it('sums power/footprint/materials/counts/output-rates across every given layout', () => {
    const layouts = [
      layout('a', [
        { id: 1, key: 'hub', col: 0, row: 0, w: 1, h: 1, rot: false },
        { id: 2, key: 'assembler', col: 1, row: 0, w: 1, h: 1, rot: false, settings: { recipe: 'Wire#0' } }
      ]),
      layout('b', [{ id: 1, key: 'assembler', col: 0, row: 0, w: 1, h: 1, rot: false, settings: { recipe: 'Wire#0' } }])
    ]
    const combined = computeCombinedSummary(layouts)
    // hub generates 50, two assemblers draw 4 each -> net = -(-50 + 8) = 42
    expect(combined.netPower).toBe(42)
    expect(combined.counts).toEqual({ hub: 1, assembler: 2 })
    expect(combined.materials).toEqual({ Concrete: 80 }) // 2 assemblers x 40
    expect(combined.outputRates).toEqual({ Wire: 160 }) // 80/hr x 2 assemblers
    expect(combined.inputRates).toEqual({ Copper: 320 }) // 160/hr x 2 assemblers
  })

  it('returns all-zero/empty totals for an empty layout list', () => {
    const combined = computeCombinedSummary([])
    expect(combined).toEqual({
      netPower: 0,
      powerUsed: 0,
      powerAvail: 0,
      netFootprint: 0,
      fpUsed: 0,
      fpAvail: 0,
      materials: {},
      counts: {},
      powerByType: {},
      outputRates: {},
      inputRates: {}
    })
  })
})
