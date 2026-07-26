import type { InventorySnapshot } from './types'

function normalizeName(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}

function toNumber(raw: string | undefined): number | null {
  if (!raw) return null
  const n = parseInt(raw.replace(/,/g, ''), 10)
  return Number.isNaN(n) ? null : n
}

// Matches the LAST run of digits (commas allowed, e.g. "1,250") on a line — the negative
// lookahead forces it past any earlier number on the same line (e.g. a "18893 / 20000"
// storage-capacity header), so a line with more than one number always resolves to its
// final one as the quantity, with everything before it treated as name candidate text.
const LAST_NUMBER = /(\d[\d,]*)(?!.*\d)/

/**
 * Matches OCR'd inventory text against a known item-name list. Confirmed against two real
 * screenshots (a Warehouse and a Base Command Center's storage panel): the game shows each
 * stack as "Name < qty >" — a stepper-style control around the count, not the "Name x<qty>"
 * suffix Corp Request cards use (an earlier version of this function assumed that format by
 * analogy, which is why it recognized nothing against real inventory screens). Rather than
 * hard-coding the exact bracket glyphs — OCR isn't guaranteed to render a stepper's arrow
 * icons as literal "<"/">" characters — this locates the LAST number on the line (see
 * LAST_NUMBER above) and treats everything before it as name candidate text, so it tolerates
 * unknown OCR artifacts on either side of the count. A line that doesn't match a *known* item
 * name afterward is silently dropped as OCR noise rather than guessed at, matching this app's
 * existing "never fabricate, only extract" convention; duplicate matches for the same item
 * (e.g. it appears in more than one inventory slot) are summed rather than the last one
 * winning.
 */
export function parseInventorySnapshot(
  rawText: string,
  knownItemNames: string[],
  timestamp: number
): InventorySnapshot {
  const known = new Map(knownItemNames.map((name) => [normalizeName(name), name]))
  const items: Record<string, number> = {}

  rawText
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .forEach((line) => {
      const numberMatch = line.match(LAST_NUMBER)
      if (!numberMatch || numberMatch.index === undefined) return
      const qty = toNumber(numberMatch[1])
      if (qty === null || qty <= 0) return
      // A "Name x<qty>" suffix (Corp Request cards) leaves a trailing x/× multiplier glyph
      // right before the number — strip it before normalizing, since normalizeName only
      // strips non-alphanumeric characters and 'x' is a real letter, not punctuation.
      const namePart = line.slice(0, numberMatch.index).replace(/[x×]\s*$/i, '')
      const canonical = known.get(normalizeName(namePart))
      if (!canonical) return
      items[canonical] = (items[canonical] ?? 0) + qty
    })

  return { timestamp, items }
}
