import type { InventorySnapshot } from './types'

function normalizeName(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}

function toNumber(raw: string | undefined): number | null {
  if (!raw) return null
  const n = parseInt(raw.replace(/,/g, ''), 10)
  return Number.isNaN(n) ? null : n
}

/**
 * Matches OCR'd inventory text against a known item-name list. The game's
 * inventory grid shows each stack as "Name x<qty>" per line/tile — the same
 * convention already verified for Corp Request card item rows
 * (corpRequests/importParsing.ts's parseCardText) — reused here rather than
 * invented fresh, since it's the only inventory-adjacent text layout this
 * app has real evidence for. A line that doesn't match a *known* item name
 * is silently dropped as OCR noise rather than guessed at, matching this
 * app's existing "never fabricate, only extract" convention; duplicate
 * matches for the same item (e.g. it appears in more than one inventory
 * slot) are summed rather than the last one winning.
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
      const m = line.match(/^(.*?)\s*[x×]\s*([\d,]+)\s*$/i)
      if (!m) return
      const rawName = m[1].replace(/^[^a-zA-Z"]+/, '').trim() // drop leading icon-glyph junk OCR sometimes emits
      const qty = toNumber(m[2])
      if (!rawName || qty === null || qty <= 0) return
      const canonical = known.get(normalizeName(rawName))
      if (!canonical) return
      items[canonical] = (items[canonical] ?? 0) + qty
    })

  return { timestamp, items }
}
