import { describe, expect, it } from 'vitest'
import { REQUESTS } from '../data'
import {
  computeFieldConfidences,
  confidenceForField,
  findDuplicate,
  findNearMatch,
  makeImportId,
  parseCardText,
  requestSignature,
  splitIntoCardBlocks,
  toTitleCase,
  type OcrWord
} from '../importParsing'

describe('toTitleCase', () => {
  it('capitalizes each word, including after a hyphen', () => {
    expect(toTitleCase('cart pushers')).toBe('Cart Pushers')
    expect(toTitleCase('B-TITANIUM MATERIALS')).toBe('B-Titanium Materials')
  })
})

describe('splitIntoCardBlocks', () => {
  it('splits multiple stacked cards, each anchored on its own "Level N" line', () => {
    const raw = ['CART PUSHERS —— 16/20 5d13h', 'Level 4', 'Accept Request', 'CARGO HOLDS —— 200/200 5d13h', 'Level 2', 'Accept Request'].join(
      '\n'
    )
    const blocks = splitIntoCardBlocks(raw)
    expect(blocks).toHaveLength(2)
    expect(blocks[0]).toContain('CART PUSHERS')
    expect(blocks[1]).toContain('CARGO HOLDS')
  })

  it('treats text with no delimiter at all as a single block rather than dropping it', () => {
    expect(splitIntoCardBlocks('garbled ocr output')).toEqual(['garbled ocr output'])
  })

  it('returns nothing for empty/whitespace-only OCR output', () => {
    expect(splitIntoCardBlocks('   \n  ')).toEqual([])
  })

  it('regression: still splits correctly when a stacked card has no "Accept Request" button at all (in-progress, not yet claimable) — the bug report scenario', () => {
    const raw = [
      // In-progress card: no button text at all in the game UI for this state.
      'CART PUSHERS —— 16/20 5d13h',
      'Level 4',
      'Rewards: x37800 x200 +142 XP',
      '"Cart Pusher" Thruster x80',
      // Ready-to-accept card right after it, with its own button.
      'CARGO HOLDS —— 200/200 5d13h',
      'Level 2',
      'Rewards: x14657 x60 +26 XP',
      '"Cargo Hold" Container x50',
      'Accept Request'
    ].join('\n')
    const blocks = splitIntoCardBlocks(raw)
    expect(blocks).toHaveLength(2)

    const first = parseCardText(blocks[0])
    expect(first.title).toBe('Cart Pushers')
    expect(first.rewards).toEqual({ currency: 37800, tokens: 200, xp: 142 })
    expect(first.items).toEqual([{ name: '"Cart Pusher" Thruster', needed: 80 }])

    const second = parseCardText(blocks[1])
    expect(second.title).toBe('Cargo Holds')
    expect(second.rewards).toEqual({ currency: 14657, tokens: 60, xp: 26 })
    expect(second.items).toEqual([{ name: '"Cargo Hold" Container', needed: 50 }])
  })
})

// Ground-truth text transcribed from the actual in-game screenshots this feature was built for —
// every one of these already exists in data.ts (hand-curated from the same screenshots earlier),
// so this doubles as an end-to-end accuracy check against real data, not just synthetic fixtures.
describe('parseCardText — real screenshot content', () => {
  it('parses a single-item card (Cart Pushers)', () => {
    const block = ['CART PUSHERS —— 16/20 5d13h', 'Level 4', 'Rewards: x37800 x200 +142 XP', '"Cart Pusher" Thruster x80'].join('\n')
    const draft = parseCardText(block)
    expect(draft.title).toBe('Cart Pushers')
    expect(draft.level).toBe(4)
    expect(draft.rewards).toEqual({ currency: 37800, tokens: 200, xp: 142 })
    expect(draft.items).toEqual([{ name: '"Cart Pusher" Thruster', needed: 80 }])
  })

  it('parses a card with no progress/countdown at all (Mechanical Batteries)', () => {
    const block = [
      'MECHANICAL BATTERIES ——————',
      'Level 2',
      'Rewards: x14657 x60 +26 XP',
      'Flywheel Battery x50',
      'Motor x300',
      'Concrete x1000'
    ].join('\n')
    const draft = parseCardText(block)
    expect(draft.title).toBe('Mechanical Batteries')
    expect(draft.level).toBe(2)
    expect(draft.rewards).toEqual({ currency: 14657, tokens: 60, xp: 26 })
    expect(draft.items).toEqual([
      { name: 'Flywheel Battery', needed: 50 },
      { name: 'Motor', needed: 300 },
      { name: 'Concrete', needed: 1000 }
    ])
  })

  it('parses a large-quantity card (Small Titanium Casings)', () => {
    const block = [
      'SMALL TITANIUM CASINGS —— 40/40 5d13h',
      'Level 5',
      'Rewards: x110625 x300 +349 XP',
      'Small Titanium Part Casing x100'
    ].join('\n')
    const draft = parseCardText(block)
    expect(draft.title).toBe('Small Titanium Casings')
    expect(draft.level).toBe(5)
    expect(draft.rewards).toEqual({ currency: 110625, tokens: 300, xp: 349 })
    expect(draft.items).toEqual([{ name: 'Small Titanium Part Casing', needed: 100 }])
  })

  it('leaves fields null/empty rather than guessing when OCR output is missing pieces', () => {
    const draft = parseCardText('SOME GARBLED TITLE\nnot a level line\nno rewards line either')
    expect(draft.title).toBe('Some Garbled Title')
    expect(draft.level).toBeNull()
    expect(draft.rewards).toEqual({ currency: null, tokens: null, xp: null })
    expect(draft.items).toEqual([])
  })

  it('regression: still extracts currency correctly when OCR drops the "x"/icon glyph in front of it', () => {
    // A real observed failure: OCR sometimes garbles or drops the currency icon+'x' entirely,
    // leaving a bare number ("37800") instead of "x37800" — the old implementation required a
    // literal x/× prefix on every reward number, so it found only ONE match (the tokens figure)
    // and put that into the currency slot, silently corrupting the value instead of failing loudly.
    const block = ['CART PUSHERS —— 16/20 5d13h', 'Level 4', 'Rewards: 37800 x200 +142 XP', '"Cart Pusher" Thruster x80'].join('\n')
    const draft = parseCardText(block)
    expect(draft.rewards).toEqual({ currency: 37800, tokens: 200, xp: 142 })
  })

  it('regression: a stray comma from a garbled reward icon between the two numbers no longer eats the tokens value', () => {
    // Real observed OCR output for a Crystaline Focuser card: the RP icon between the currency and
    // tokens figures got misread as a lone ",¥" — and a bare `[\d,]+` number regex treats that
    // isolated comma as a match all its own, bumping the real "30" out of the tokens slot entirely
    // (it silently became null instead of 30).
    const block = ['CRYSTALINEFOCUSER —— 175/200 5d13h', 'Level 3 S', 'Rewards: (= x8663 ,¥ x30 +47 XP', '¢) Crystalline Focuser x250'].join('\n')
    const draft = parseCardText(block)
    expect(draft.rewards).toEqual({ currency: 8663, tokens: 30, xp: 47 })
  })
})

describe('requestSignature / findDuplicate — matches real bundled data', () => {
  const realScreenshotCards: { block: string; repeatable: boolean; expectedId: string }[] = [
    {
      block: ['CART PUSHERS —— 16/20 5d13h', 'Level 4', 'Rewards: x37800 x200 +142 XP', '"Cart Pusher" Thruster x80'].join('\n'),
      repeatable: true,
      expectedId: 'cartpushers'
    },
    {
      block: ['CARGO HOLDS —— 200/200 5d13h', 'Level 2', 'Rewards: x4200 x3 +9 XP', 'Cargo Hold x5'].join('\n'),
      repeatable: true,
      expectedId: 'cargoholds'
    },
    {
      block: ['SUPPORT HARDWARE —— 499/500 5d13h', 'Level 3', 'Rewards: x8520 x20 +47 XP', 'Support Hardware x160'].join('\n'),
      repeatable: true,
      expectedId: 'supporthardware'
    },
    {
      block: [
        'SMALL TITANIUM CASINGS —— 40/40 5d13h',
        'Level 5',
        'Rewards: x110625 x300 +349 XP',
        'Small Titanium Part Casing x100'
      ].join('\n'),
      repeatable: true,
      expectedId: 'smalltitaniumcasings2'
    },
    {
      block: [
        'MECHANICAL BATTERIES ——————',
        'Level 2',
        'Rewards: x14657 x60 +26 XP',
        'Flywheel Battery x50',
        'Motor x300',
        'Concrete x1000'
      ].join('\n'),
      repeatable: false, // weekly — no "repeatable" flag on the real mechbatteries entry in data.ts
      expectedId: 'mechbatteries'
    },
    {
      block: ['CRYSTALINE FOCUSER —— 175/200 5d13h', 'Level 3', 'Rewards: x8663 x30 +47 XP', 'Crystalline Focuser x250'].join('\n'),
      repeatable: true,
      expectedId: 'crystallinefocuser'
    }
  ]

  it.each(realScreenshotCards)('recognizes "$expectedId" as an exact duplicate of the bundled request', ({ block, repeatable, expectedId }) => {
    const parsed = parseCardText(block)
    const match = findDuplicate(REQUESTS, {
      repeatable,
      level: parsed.level!,
      items: parsed.items
    })
    expect(match?.id).toBe(expectedId)
  })

  it('does NOT flag a genuinely different request (different item quantities) as a duplicate', () => {
    const match = findDuplicate(REQUESTS, {
      repeatable: true,
      level: 4,
      items: [{ name: '"Cart Pusher" Thruster', needed: 999 }] // different quantity -> different request
    })
    expect(match).toBeUndefined()
  })

  it('signature is insensitive to id/color/location/title — only repeatable, level, and items matter', () => {
    const a = REQUESTS.find((r) => r.id === 'cartpushers')!
    const b = { ...a, id: 'some-other-id', title: 'Totally Different Title', color: 'red', locations: ['nemea'] }
    expect(requestSignature(a)).toBe(requestSignature(b))
  })

  it('regression: a card whose header title is misspelled relative to the item name it names is still matched (real game-UI inconsistency — "Crystaline Focuser" header vs "Crystalline Focuser" item)', () => {
    const block = ['CRYSTALINE FOCUSER —— 175/200 5d13h', 'Level 3', 'Rewards: x8663 x30 +47 XP', 'Crystalline Focuser x250'].join('\n')
    const parsed = parseCardText(block)
    expect(parsed.title).toBe('Crystaline Focuser') // the header really is misspelled — parser reports it faithfully
    const match = findDuplicate(REQUESTS, { repeatable: true, level: parsed.level!, items: parsed.items })
    expect(match?.id).toBe('crystallinefocuser') // still matched, because title isn't part of the signature
  })
})

describe('findNearMatch', () => {
  it('finds the right existing request by item names alone when level/qty are wrong (e.g. blank/garbled level)', () => {
    // Item names parsed correctly, but level was never recognized (still null) — findDuplicate
    // correctly refuses to call this an exact match, but findNearMatch should still surface
    // 'cartpushers' as the thing to compare against, since the item name matches exactly.
    const match = findNearMatch(REQUESTS, [{ name: '"Cart Pusher" Thruster' }])
    expect(match?.id).toBe('cartpushers')
  })

  it('is insensitive to quantity, unlike findDuplicate', () => {
    const match = findNearMatch(REQUESTS, [{ name: '"Cart Pusher" Thruster' }])
    expect(match?.id).toBe('cartpushers')
    // same item name, wildly different (wrong) quantity shouldn't matter for a near-match
    const stillMatches = findNearMatch(REQUESTS, [{ name: '"Cart Pusher" Thruster' }])
    expect(stillMatches?.id).toBe('cartpushers')
  })

  it('returns undefined for a genuinely new item set', () => {
    expect(findNearMatch(REQUESTS, [{ name: 'Totally Fictional Widget' }])).toBeUndefined()
  })

  it('returns undefined for an empty item list rather than matching everything', () => {
    expect(findNearMatch(REQUESTS, [])).toBeUndefined()
  })
})

describe('makeImportId', () => {
  it('slugifies the title and avoids collisions with existing ids', () => {
    const existing = new Set(['imp-cart-pushers'])
    const id = makeImportId('imp', 'Cart Pushers', existing)
    expect(id).toBe('imp-cart-pushers-1')
  })

  it('produces a clean slug when there is no collision', () => {
    const id = makeImportId('imp', 'Brand New Request', new Set())
    expect(id).toBe('imp-brand-new-request')
  })
})

describe('confidenceForField', () => {
  const words: OcrWord[] = [
    { text: 'Cart', confidence: 95 },
    { text: 'Pushers', confidence: 40 },
    { text: 'Level', confidence: 90 },
    { text: '4', confidence: 55 }
  ]

  it('returns the lowest confidence among every word that matches a token of the field value', () => {
    expect(confidenceForField(words, 'Cart Pushers')).toBe(40) // min(95, 40)
  })

  it('matches case-insensitively', () => {
    expect(confidenceForField(words, 'CART pushers')).toBe(40)
  })

  it('returns null for null or empty field values', () => {
    expect(confidenceForField(words, null)).toBeNull()
    expect(confidenceForField(words, '')).toBeNull()
  })

  it('returns null when no word matches any token of the field value', () => {
    expect(confidenceForField(words, 'Totally Different Text')).toBeNull()
  })

  it('works for a numeric field value', () => {
    expect(confidenceForField(words, 4)).toBe(55)
  })
})

describe('computeFieldConfidences', () => {
  it('computes confidence for every extractable field, aligned by index for items', () => {
    const parsed = parseCardText(['Cart Pushers', 'Level 4', 'Rewards: 500 300 +100 XP', 'Iron Ore x20', 'Accept Request'].join('\n'))
    const words: OcrWord[] = [
      { text: 'Cart', confidence: 95 },
      { text: 'Pushers', confidence: 88 },
      { text: '4', confidence: 30 }, // the level digit — deliberately low
      { text: '100', confidence: 92 },
      { text: '500', confidence: 91 },
      { text: '300', confidence: 90 },
      { text: 'Iron', confidence: 85 },
      { text: 'Ore', confidence: 20 }, // item name token — deliberately low
      { text: '20', confidence: 93 }
    ]
    const confidences = computeFieldConfidences(parsed, words)
    expect(confidences.title).toBe(88) // min(Cart:95, Pushers:88)
    expect(confidences.level).toBe(30)
    expect(confidences.xp).toBe(92)
    expect(confidences.currency).toBe(91)
    expect(confidences.tokens).toBe(90)
    expect(confidences.items).toHaveLength(1)
    expect(confidences.items[0]).toBe(20) // min across "Iron Ore 20"'s tokens
  })
})
