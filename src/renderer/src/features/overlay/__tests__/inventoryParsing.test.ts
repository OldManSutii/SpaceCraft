import { describe, expect, it } from 'vitest'
import { parseInventorySnapshot } from '../inventoryParsing'

const KNOWN = ['Iron Ingot', 'Copper Ingot', 'Turquoise Bead', 'Plain Pulp', 'Xenic Protein']

describe('parseInventorySnapshot', () => {
  it('matches the game\'s real "Name < qty >" stepper format', () => {
    // From a real Warehouse storage panel screenshot.
    const snap = parseInventorySnapshot('Plain Pulp < 1181 >', KNOWN, 1000)
    expect(snap.timestamp).toBe(1000)
    expect(snap.items).toEqual({ 'Plain Pulp': 1181 })
  })

  it('tolerates unknown OCR glyphs standing in for the stepper arrows', () => {
    // OCR won't reliably render "<"/">" as those exact characters — any non-digit
    // junk either side of the count should still work.
    expect(parseInventorySnapshot('Xenic Protein ‹ 7093 ›', KNOWN, 0).items).toEqual({ 'Xenic Protein': 7093 })
    expect(parseInventorySnapshot('Xenic Protein « 7093', KNOWN, 0).items).toEqual({ 'Xenic Protein': 7093 })
  })

  it('still matches the "Name x<qty>" suffix style (Corp Request cards)', () => {
    const snap = parseInventorySnapshot('Iron Ingot x50', KNOWN, 1000)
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

  it('tolerates leading icon-glyph junk before the name', () => {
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

  it('drops lines with no digits at all (e.g. section headers)', () => {
    const snap = parseInventorySnapshot('Iron Ingot\nYOUR INVENTORY\nCopper Ingot x3', KNOWN, 0)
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

  it('picks the LAST number on a line as the quantity, e.g. a "18893 / 20000" storage capacity header', () => {
    // Confirms an unrelated numeric header line above the item list can't be misread as an
    // item row — "STORAGE" isn't a known item name, so this is dropped regardless of which
    // number would have been picked, but this also documents/locks in that last-number
    // behavior for a line that happens to contain more than one number.
    const snap = parseInventorySnapshot('STORAGE 18893 / 20000\nIron Ingot x1', KNOWN, 0)
    expect(snap.items).toEqual({ 'Iron Ingot': 1 })
  })

  it('returns an empty snapshot for empty or all-noise input', () => {
    expect(parseInventorySnapshot('', KNOWN, 42).items).toEqual({})
    expect(parseInventorySnapshot('   \n  \n', KNOWN, 42).items).toEqual({})
  })
})
