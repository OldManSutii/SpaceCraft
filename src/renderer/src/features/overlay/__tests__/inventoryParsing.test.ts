import { describe, expect, it } from 'vitest'
import { parseInventorySnapshot } from '../inventoryParsing'

const KNOWN = ['Iron Ingot', 'Copper Ingot', 'Turquoise Bead']

describe('parseInventorySnapshot', () => {
  it('matches a plain "Name x<qty>" line', () => {
    const snap = parseInventorySnapshot('Iron Ingot x50', KNOWN, 1000)
    expect(snap.timestamp).toBe(1000)
    expect(snap.items).toEqual({ 'Iron Ingot': 50 })
  })

  it('is case-insensitive and tolerant of extra spacing', () => {
    const snap = parseInventorySnapshot('iron ingot   x 50', KNOWN, 0)
    expect(snap.items).toEqual({ 'Iron Ingot': 50 })
  })

  it('accepts the × glyph as well as a literal x', () => {
    const snap = parseInventorySnapshot('Copper Ingot ×12', KNOWN, 0)
    expect(snap.items).toEqual({ 'Copper Ingot': 12 })
  })

  it('strips leading icon-glyph junk before matching', () => {
    const snap = parseInventorySnapshot('# Turquoise Bead x5', KNOWN, 0)
    expect(snap.items).toEqual({ 'Turquoise Bead': 5 })
  })

  it('sums quantities when the same item appears on multiple lines', () => {
    const snap = parseInventorySnapshot('Iron Ingot x50\nIron Ingot x25', KNOWN, 0)
    expect(snap.items).toEqual({ 'Iron Ingot': 75 })
  })

  it('drops lines that do not match a known item name (OCR noise)', () => {
    const snap = parseInventorySnapshot('Totally Unknown Thing x99\nIron Ingot x1', KNOWN, 0)
    expect(snap.items).toEqual({ 'Iron Ingot': 1 })
  })

  it('drops lines with no quantity suffix at all', () => {
    const snap = parseInventorySnapshot('Iron Ingot\nCopper Ingot x3', KNOWN, 0)
    expect(snap.items).toEqual({ 'Copper Ingot': 3 })
  })

  it('drops a zero or negative-looking quantity', () => {
    const snap = parseInventorySnapshot('Iron Ingot x0', KNOWN, 0)
    expect(snap.items).toEqual({})
  })

  it('handles comma-separated large quantities', () => {
    const snap = parseInventorySnapshot('Iron Ingot x1,250', KNOWN, 0)
    expect(snap.items).toEqual({ 'Iron Ingot': 1250 })
  })

  it('returns an empty snapshot for empty or all-noise input', () => {
    expect(parseInventorySnapshot('', KNOWN, 42).items).toEqual({})
    expect(parseInventorySnapshot('   \n  \n', KNOWN, 42).items).toEqual({})
  })
})
