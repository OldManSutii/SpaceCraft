import type { CorpRequestDef } from './types'

export interface ParsedRewardsFields {
  currency: number | null
  tokens: number | null
  xp: number | null
}

export interface ParsedItemDraft {
  name: string
  needed: number
}

export interface ParsedCardDraft {
  /** Raw OCR text this card was parsed from — kept for the review UI so a bad parse can be diagnosed. */
  sourceText: string
  title: string | null
  level: number | null
  rewards: ParsedRewardsFields
  items: ParsedItemDraft[]
}

const ACCEPT_MARKER = /accept\s*request/gi
const NUM = /[\d,]+/

function toNumber(raw: string | undefined): number | null {
  if (!raw) return null
  const n = parseInt(raw.replace(/,/g, ''), 10)
  return Number.isNaN(n) ? null : n
}

/** Title Case, preserving the letter after a hyphen (e.g. "b-titanium" -> "B-Titanium"). */
export function toTitleCase(s: string): string {
  return s
    .toLowerCase()
    .trim()
    .replace(/(^|[\s-])([a-z])/g, (_, sep: string, ch: string) => sep + ch.toUpperCase())
}

/**
 * Splits one screenshot's raw OCR text into per-card blocks. Every request
 * card in the game UI ends with an "Accept Request" button, which OCR reads
 * as ordinary text — used here purely as a card delimiter, discarded from
 * the resulting blocks. A screenshot with no recognizable marker at all
 * (e.g. OCR completely failed) is returned as a single block so the review
 * UI still gets a row to show a parse failure on, rather than silently
 * vanishing.
 */
export function splitIntoCardBlocks(rawText: string): string[] {
  const matches = [...rawText.matchAll(ACCEPT_MARKER)]
  if (matches.length === 0) {
    const trimmed = rawText.trim()
    return trimmed ? [trimmed] : []
  }
  const blocks: string[] = []
  let cursor = 0
  for (const m of matches) {
    const idx = m.index ?? 0
    blocks.push(rawText.slice(cursor, idx).trim())
    cursor = idx + m[0].length
  }
  const tail = rawText.slice(cursor).trim()
  if (tail) blocks.push(tail)
  return blocks.filter((b) => b.length > 0)
}

/**
 * Best-effort parse of one card's OCR text block into structured fields.
 * Deliberately lenient/partial rather than all-or-nothing — a card missing
 * its level or one garbled item line still returns everything else it found,
 * so the review UI can show what's there and let the user fill in the gaps
 * (see the "Duplicate" grouping's Q&A: never fabricate values, only extract
 * or leave blank for manual entry).
 */
export function parseCardText(rawBlock: string): ParsedCardDraft {
  const lines = rawBlock
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)

  let title: string | null = null
  let level: number | null = null
  let rewardsLineIdx = -1
  const rewards: ParsedRewardsFields = { currency: null, tokens: null, xp: null }
  const items: ParsedItemDraft[] = []

  if (lines.length > 0) {
    // First line: strip a trailing progress fraction ("16/20"), countdown ("5d13h"), and any
    // dash/pipe-like separator run the game draws between the title and that info — a card with
    // no progress/countdown at all (e.g. a repeatable ready to accept) still has the separator.
    const cleaned = lines[0]
      .replace(/\s+[-—_|]+.*$/, '')
      .replace(/\d+\s*\/\s*\d+.*$/, '')
      .replace(/\d+\s*d\s*\d+\s*h.*$/i, '')
      .trim()
    title = cleaned ? toTitleCase(cleaned) : null
  }

  lines.forEach((line, idx) => {
    if (idx === 0) return // title line, already handled
    const levelMatch = line.match(/level\s*[:\-]?\s*(\d+)/i)
    if (levelMatch) {
      level = toNumber(levelMatch[1])
      return
    }
    if (/rewards/i.test(line)) {
      rewardsLineIdx = idx
      const nums = [...line.matchAll(new RegExp(`[x×]\\s*(${NUM.source})`, 'gi'))]
      rewards.currency = toNumber(nums[0]?.[1])
      rewards.tokens = toNumber(nums[1]?.[1])
      const xpMatch = line.match(/\+\s*(\d+)\s*xp/i)
      rewards.xp = toNumber(xpMatch?.[1])
    }
  })

  // Item rows: every line with a trailing "x<qty>" quantity, after the Rewards line (or after the
  // title if Rewards wasn't recognized at all) — the name is whatever precedes that quantity.
  const itemsStartIdx = rewardsLineIdx >= 0 ? rewardsLineIdx + 1 : 1
  lines.forEach((line, idx) => {
    if (idx < itemsStartIdx) return
    const m = line.match(/^(.*?)\s*[x×]\s*([\d,]+)\s*$/i)
    if (!m) return
    const name = m[1].replace(/^[^a-zA-Z"]+/, '').trim() // drop leading icon-glyph junk OCR sometimes emits
    const needed = toNumber(m[2])
    if (!name || !/[a-zA-Z]/.test(name) || needed === null || needed <= 0) return
    items.push({ name, needed })
  })

  return { sourceText: rawBlock, title, level, rewards, items }
}

function normalizeName(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}

/**
 * Canonical signature used to recognize "the same request" regardless of id/location/color —
 * and deliberately regardless of title too. The game's own UI isn't internally consistent about
 * request titles: e.g. one card's header reads "CRYSTALINE FOCUSER" (missing an L) while the same
 * card's item row correctly reads "Crystalline Focuser", so title text a screenshot's header
 * happens to show can't be trusted as a stable identity key even when OCR reads it perfectly. The
 * combination of repeatable + level + exact item name/qty set is far more distinctive in practice
 * (two genuinely different requests essentially never share that combination) and isn't subject to
 * this kind of cosmetic typo.
 */
export function requestSignature(def: { repeatable?: boolean; level?: number; items: { name: string; needed: number }[] }): string {
  const itemsSig = def.items
    .map((i) => `${normalizeName(i.name)}:${i.needed}`)
    .sort()
    .join(',')
  return [def.repeatable ? 'RP' : 'LP', def.level ?? '', itemsSig].join('|')
}

export function findDuplicate(
  existing: CorpRequestDef[],
  draft: { repeatable?: boolean; level?: number; items: { name: string; needed: number }[] }
): CorpRequestDef | undefined {
  const sig = requestSignature(draft)
  return existing.find((r) => requestSignature(r) === sig)
}

let importIdCounter = 0

/** Generates a stable-enough unique id/slug for a freshly-imported request or item. */
export function makeImportId(prefix: string, title: string, existingIds: Set<string>): string {
  const base = normalizeName(title).replace(/\s+/g, '-') || prefix
  let candidate = `${prefix}-${base}`
  while (existingIds.has(candidate)) {
    importIdCounter += 1
    candidate = `${prefix}-${base}-${importIdCounter}`
  }
  return candidate
}
