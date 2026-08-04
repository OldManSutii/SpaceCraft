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

export interface OcrWord {
  text: string
  confidence: number
}

/** Confidence (0-100) for each extractable field of one parsed card, or null where nothing was extracted/matched. */
export interface FieldConfidences {
  title: number | null
  level: number | null
  currency: number | null
  tokens: number | null
  xp: number | null
  /** Aligned by index with ParsedCardDraft.items. */
  items: (number | null)[]
}

function tokensOf(s: string): string[] {
  return s.split(/\s+/).map((t) => t.trim()).filter(Boolean)
}

/**
 * Lowest confidence among every OCR word that's also a whitespace-separated
 * token of `fieldValue` — a conservative (worst-case) proxy for "how sure
 * was OCR about this specific field." Built by text matching against the
 * flat word list Tesseract returns, rather than tracking character/line
 * offsets through splitIntoCardBlocks/parseCardText's string slicing (which
 * would be fragile — trimming and block-splitting shift indices in ways
 * that are easy to get subtly wrong, and a wrong attribution is worse than
 * no attribution, since it would point the user at the wrong field).
 * Multiple identical tokens elsewhere on the card (e.g. two fields that
 * happen to both read "20") are an accepted imprecision: taking the min
 * across all matches only ever makes this MORE cautious, never hides a
 * real low-confidence read.
 */
export function confidenceForField(words: OcrWord[], fieldValue: string | number | null): number | null {
  if (fieldValue === null || fieldValue === '') return null
  const wanted = new Set(tokensOf(String(fieldValue)).map((t) => t.toLowerCase()))
  if (wanted.size === 0) return null
  let min: number | null = null
  for (const w of words) {
    const norm = w.text.trim().toLowerCase()
    if (!norm || !wanted.has(norm)) continue
    if (min === null || w.confidence < min) min = w.confidence
  }
  return min
}

/** Per-field confidence for every extractable field of one already-parsed card, given the OCR words for the screenshot it came from. */
export function computeFieldConfidences(parsed: ParsedCardDraft, words: OcrWord[]): FieldConfidences {
  return {
    title: confidenceForField(words, parsed.title),
    level: confidenceForField(words, parsed.level),
    currency: confidenceForField(words, parsed.rewards.currency),
    tokens: confidenceForField(words, parsed.rewards.tokens),
    xp: confidenceForField(words, parsed.rewards.xp),
    items: parsed.items.map((i) => confidenceForField(words, `${i.name} ${i.needed}`))
  }
}

// A card's title line is always immediately followed by its "Level N" line (see every
// ground-truth fixture below) regardless of the card's own state -- ready-to-accept, in-progress,
// or already claimed. That makes it a far more reliable per-card boundary than the "Accept
// Request" button text used previously, which only appears on a ready-to-accept card: a screenshot
// with even one in-progress/claimed card among several stacked ones has fewer button-markers than
// cards, silently merging that card's text into its neighbor's block (see splitIntoCardBlocks).
const LEVEL_LINE = /^level\s*[:\-]?\s*\d+/i
// Must start with a digit — a bare `[\d,]+` also matches a lone stray comma (OCR noise from a
// reward icon glyph sitting between two numbers), which then eats a match slot in the rewards-line
// scan below and bumps the real following number out of position.
const NUM = /\d[\d,]*/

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
 * Splits one screenshot's raw OCR text into per-card blocks, anchored on each card's "Level N"
 * line (see LEVEL_LINE's own comment for why that beats the "Accept Request" button text this
 * used previously — a stacked screenshot with even one in-progress/claimed card among several
 * ready ones has fewer button-markers than cards, silently merging that card's title/rewards/items
 * into whichever neighbor's block still had a marker). A screenshot with no recognizable anchor at
 * all (e.g. OCR completely failed to read any Level line) is returned as a single block so the
 * review UI still gets a row to show a parse failure on, rather than silently vanishing.
 */
export function splitIntoCardBlocks(rawText: string): string[] {
  const lines = rawText
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
  if (lines.length === 0) return []

  // Each card's title line is the one immediately before its "Level N" line.
  const starts: number[] = []
  for (let i = 1; i < lines.length; i++) {
    if (LEVEL_LINE.test(lines[i])) starts.push(i - 1)
  }
  if (starts.length === 0) return [lines.join('\n')]

  const blocks: string[] = []
  for (let s = 0; s < starts.length; s++) {
    const from = starts[s]
    const to = s + 1 < starts.length ? starts[s + 1] : lines.length
    const block = lines.slice(from, to).join('\n')
    if (block.trim()) blocks.push(block)
  }
  return blocks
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
      // XP first, then strip it out before scanning for the remaining two numbers (currency,
      // tokens) — OCR doesn't reliably preserve the 'x'/currency-symbol glyph in front of every
      // number (the icon can get garbled or dropped entirely), so this matches bare number
      // sequences in left-to-right order instead of requiring a literal 'x' prefix on each one.
      const xpMatch = line.match(/\+\s*(\d+)\s*xp/i)
      rewards.xp = toNumber(xpMatch?.[1])
      const withoutXp = xpMatch ? line.slice(0, xpMatch.index) + line.slice((xpMatch.index ?? 0) + xpMatch[0].length) : line
      const nums = [...withoutXp.matchAll(new RegExp(NUM.source, 'g'))]
      rewards.currency = toNumber(nums[0]?.[0])
      rewards.tokens = toNumber(nums[1]?.[0])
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

function itemNameSetSignature(items: { name: string }[]): string {
  return items
    .map((i) => normalizeName(i.name))
    .sort()
    .join(',')
}

/**
 * Looser lookup used only to surface a "you might mean this" comparison in the review UI, never
 * to auto-skip/merge — matches on item NAMES alone, ignoring quantity/level/repeatable. Item names
 * are the most OCR-reliable field on a card (multi-character text vs. an isolated number), so this
 * still finds the right existing request to compare against even when a quantity or the level line
 * got garbled and findDuplicate's exact signature match (correctly) doesn't fire.
 */
export function findNearMatch(existing: CorpRequestDef[], items: { name: string }[]): CorpRequestDef | undefined {
  if (items.length === 0) return undefined
  const sig = itemNameSetSignature(items)
  return existing.find((r) => itemNameSetSignature(r.items) === sig)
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
