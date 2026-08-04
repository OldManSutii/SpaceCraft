import { describe, expect, it } from 'vitest'
import { insertAfter, moveInOrder, nextRegistryName, reconcileOrder } from '../registryOrder'

describe('nextRegistryName', () => {
  it('starts at 1 for an empty registry', () => {
    expect(nextRegistryName('Ship Loadout', [])).toBe('Ship Loadout 1')
  })

  it('counts up past the names already in use', () => {
    expect(nextRegistryName('Crafting Plan', ['Crafting Plan 1', 'Crafting Plan 2'])).toBe('Crafting Plan 3')
  })

  it('fills the lowest gap rather than counting from the total', () => {
    // `length + 1` would offer "Base Layout 3", which is taken — the exact
    // collision this exists to avoid once something has been deleted.
    expect(nextRegistryName('Base Layout', ['Base Layout 1', 'Base Layout 3'])).toBe('Base Layout 2')
  })

  it('ignores names that do not follow the pattern', () => {
    expect(nextRegistryName('Ship Loadout', ['Miner', 'Hauler'])).toBe('Ship Loadout 1')
  })

  it('matches case-insensitively and ignores surrounding whitespace', () => {
    expect(nextRegistryName('Ship Loadout', ['  ship loadout 1 '])).toBe('Ship Loadout 2')
  })
})

describe('reconcileOrder', () => {
  const items = { a: 1, b: 2, c: 3 }

  it('returns every key in Record order when there is no saved order', () => {
    // This is the case that makes the field safe to add to an already-persisted
    // store: no saved order reproduces exactly what was shown before.
    expect(reconcileOrder(undefined, items)).toEqual(['a', 'b', 'c'])
  })

  it('honours the saved order', () => {
    expect(reconcileOrder(['c', 'a', 'b'], items)).toEqual(['c', 'a', 'b'])
  })

  it('drops ids that no longer exist', () => {
    expect(reconcileOrder(['c', 'gone', 'a', 'b'], items)).toEqual(['c', 'a', 'b'])
  })

  it('dedupes a repeated id, which would otherwise render twice under one React key', () => {
    expect(reconcileOrder(['b', 'b', 'a'], items)).toEqual(['b', 'a', 'c'])
  })

  it('appends items the saved order never mentioned', () => {
    expect(reconcileOrder(['c'], items)).toEqual(['c', 'a', 'b'])
  })

  it('returns an empty order for an empty registry', () => {
    expect(reconcileOrder(['a'], {})).toEqual([])
  })
})

describe('moveInOrder', () => {
  it('moves an id forwards and backwards', () => {
    expect(moveInOrder(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b'])
    expect(moveInOrder(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a'])
  })

  it('returns the original array untouched for a no-op or out-of-range move', () => {
    const order = ['a', 'b', 'c']
    expect(moveInOrder(order, 1, 1)).toBe(order)
    expect(moveInOrder(order, -1, 0)).toBe(order)
    expect(moveInOrder(order, 0, 3)).toBe(order)
  })

  it('does not mutate its input', () => {
    const order = ['a', 'b', 'c']
    moveInOrder(order, 0, 2)
    expect(order).toEqual(['a', 'b', 'c'])
  })
})

describe('insertAfter', () => {
  it('places the new id directly after its source', () => {
    expect(insertAfter(['a', 'b', 'c'], 'new', 'a')).toEqual(['a', 'new', 'b', 'c'])
  })

  it('appends when the source is not in the order', () => {
    expect(insertAfter(['a', 'b'], 'new', 'missing')).toEqual(['a', 'b', 'new'])
  })

  it('appends when the source is last', () => {
    expect(insertAfter(['a', 'b'], 'new', 'b')).toEqual(['a', 'b', 'new'])
  })
})
