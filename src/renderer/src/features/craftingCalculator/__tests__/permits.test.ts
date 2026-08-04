import { describe, expect, it } from 'vitest'
import {
  PERMITS,
  PERMITS_BY_ID,
  PERMITS_BY_RECIPE_KEY,
  SELECTABLE_PERMITS,
  isPermitSatisfied,
  permitDependents,
  permitWithPrerequisites
} from '../permits'
import { ITEMS } from '../data'

describe('permit data integrity', () => {
  it('holds the named/derived correlation the whole design rests on', () => {
    // Every nameless permit is one the game auto-grants off an item, and
    // every named one is a real tech-tree node. If a future data pull breaks
    // this, the Permit Manager would silently start hiding real permits.
    for (const p of PERMITS) expect(p.derived).toBe(p.name === null)
    for (const p of PERMITS) expect(p.derived).toBe(p.requiresItems.length > 0)
  })

  it('resolves every permit prerequisite to a permit we actually have', () => {
    for (const p of PERMITS) {
      for (const req of p.requiresPermits) expect(PERMITS_BY_ID[req], `${p.id} requires ${req}`).toBeDefined()
    }
  })

  it('points every recipeKey at a real recipe', () => {
    for (const p of PERMITS) {
      for (const key of p.recipeKeys) {
        const name = key.slice(0, key.lastIndexOf('#'))
        const idx = Number(key.slice(key.lastIndexOf('#') + 1))
        expect(ITEMS[name]?.recipes[idx], `${p.id} -> ${key}`).toBeDefined()
      }
    }
  })

  it('exposes only the earnable permits as selectable', () => {
    expect(SELECTABLE_PERMITS.length).toBeGreaterThan(0)
    expect(SELECTABLE_PERMITS.every((p) => !p.derived && p.name !== null)).toBe(true)
    expect(SELECTABLE_PERMITS.length).toBeLessThan(PERMITS.length) // derived ones are excluded
  })

  it('grants every permit-sourced recipe through at least one permit', () => {
    for (const [name, item] of Object.entries(ITEMS)) {
      item.recipes.forEach((r, i) => {
        if (r.unlockSource !== 'permit') return
        expect(PERMITS_BY_RECIPE_KEY[`${name}#${i}`], `${name}#${i} is permit-sourced but ungranted`).toBeDefined()
      })
    }
  })
})

describe('the reported Levinium case', () => {
  const levinium = PERMITS.find((p) => p.name === 'Very Light Alloys')

  it('puts every Levinium hull piece behind the one permit', () => {
    expect(levinium).toBeDefined()
    const hulls = levinium!.recipeKeys.filter((k) => k.startsWith('Levinium '))
    expect(hulls.length).toBeGreaterThanOrEqual(3)
  })

  it('makes partial ownership unrepresentable -- the bug that prompted this', () => {
    // There is no per-recipe switch for these at all: they resolve from the
    // single permit, so "4x3x2 unowned while 6x3x2 is owned" has nowhere to
    // live in the model.
    for (const key of levinium!.recipeKeys) {
      const name = key.slice(0, key.lastIndexOf('#'))
      const idx = Number(key.slice(key.lastIndexOf('#') + 1))
      expect(ITEMS[name].recipes[idx].unlockSource).toBe('permit')
    }
  })
})

describe('isPermitSatisfied', () => {
  it('is true for a selectable permit the user owns, false otherwise', () => {
    const p = SELECTABLE_PERMITS[0]
    expect(isPermitSatisfied(p.id, new Set([p.id]))).toBe(true)
    expect(isPermitSatisfied(p.id, new Set())).toBe(false)
  })

  it('auto-grants a derived permit once its prerequisite permit is owned', () => {
    // The reported case: Thermal Steel hull pieces come from P_ThermalPlating,
    // which the player never sees -- owning "Ship of Steel" is what turns
    // them on.
    const thermal = PERMITS_BY_ID['P_ThermalPlating']
    expect(thermal?.derived).toBe(true)
    expect(thermal?.requiresPermits).toContain('P_ShipCrafting')
    expect(isPermitSatisfied('P_ThermalPlating', new Set())).toBe(false)
    expect(isPermitSatisfied('P_ThermalPlating', new Set(['P_ShipCrafting']))).toBe(true)
  })

  it('auto-grants an item-triggered derived permit outright', () => {
    // P_Iron fires on possessing an Iron Nugget. A planner can't know what
    // you've picked up and you can always go and gather it, so it resolves
    // as satisfied with nothing owned.
    const iron = PERMITS_BY_ID['P_Iron']
    expect(iron?.derived).toBe(true)
    expect(iron?.requiresPermits).toEqual([])
    expect(isPermitSatisfied('P_Iron', new Set())).toBe(true)
  })

  it('does not treat an unknown permit id as satisfied', () => {
    expect(isPermitSatisfied('P_NoSuchThing', new Set())).toBe(false)
  })
})

describe('tech-tree consistency helpers', () => {
  it('pulls in the whole prerequisite chain, since the game makes you buy it in order', () => {
    const chain = permitWithPrerequisites('P_ShipCrafting2') // Better Titanium
    expect(chain.has('P_ShipCrafting2')).toBe(true)
    expect(chain.has('P_ShipCrafting')).toBe(true) // Ship of Steel, directly beneath it
    expect(chain.has('P_Modular0')).toBe(true) // Modular Systems, at the root
  })

  it('finds everything that depends on a permit, so disowning one cascades', () => {
    const deps = permitDependents('P_ShipCrafting')
    expect(deps.has('P_ShipCrafting2')).toBe(true) // Better Titanium sits above it
    expect(deps.has('P_ThermalPlating')).toBe(true) // and so does the derived Thermal Steel one
    expect(deps.has('P_ShipCrafting')).toBe(false) // not itself
  })

  it('terminates on a permit with no prerequisites at all', () => {
    expect(permitWithPrerequisites('P_Modular0').size).toBeGreaterThanOrEqual(1)
    expect([...permitWithPrerequisites('P_Modular0')]).toContain('P_Modular0')
  })
})
