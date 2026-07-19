import { useEffect, useRef, useState } from 'react'
import { LOCATIONS } from '../data'
import { useCorpRequestsStore } from '../store'
import {
  findDuplicate,
  findNearMatch,
  makeImportId,
  parseCardText,
  splitIntoCardBlocks,
  type ParsedCardDraft
} from '../importParsing'
import type { CorpRequestDef, CorpRequestItem } from '../types'

interface DraftItem {
  key: string
  name: string
  needed: string
}

interface Draft {
  key: string
  imageKey: string
  imageLabel: string
  imageUrl: string
  title: string
  level: string
  currency: string
  tokens: string
  xp: string
  repeatable: boolean
  items: DraftItem[]
  checked: boolean
  sourceText: string
  /** Manually-picked comparison target (see the "Compare against" dropdown) — overrides the
   *  automatic exact/near match below when set, so a comparison is always reachable even if
   *  OCR mangled a field badly enough that automatic matching can't find anything on its own. */
  compareId: string
}

interface ImageEntry {
  key: string
  name: string
  status: 'processing' | 'done' | 'error'
  error?: string
  cardCount: number
}

interface MatchInfo {
  kind: 'new' | 'duplicate' | 'merge' | 'invalid'
  /** The bundled/tracked request to compare against, whether the match was exact or just a
   *  same-items "you might mean this" near-match (see findNearMatch). */
  match?: CorpRequestDef
  /** True when `match` came from the strict signature match (findDuplicate) rather than the
   *  looser items-only lookup (findNearMatch). */
  isExact: boolean
}

/** Sentinel for the "Compare against" dropdown's explicit "— none —" option — distinct from an
 *  untouched draft.compareId ('') so picking it can't be confused with "no choice made yet". */
const NONE_COMPARE = '__none__'

let draftKeyCounter = 0
function nextKey(prefix: string): string {
  draftKeyCounter += 1
  return `${prefix}-${draftKeyCounter}`
}

function draftFromParsed(parsed: ParsedCardDraft, imageKey: string, imageLabel: string, imageUrl: string): Draft {
  return {
    key: nextKey('draft'),
    imageKey,
    imageLabel,
    imageUrl,
    title: parsed.title ?? '',
    level: parsed.level !== null ? String(parsed.level) : '',
    currency: parsed.rewards.currency !== null ? String(parsed.rewards.currency) : '',
    tokens: parsed.rewards.tokens !== null ? String(parsed.rewards.tokens) : '',
    xp: parsed.rewards.xp !== null ? String(parsed.rewards.xp) : '',
    repeatable: false,
    items: parsed.items.map((i) => ({ key: nextKey('item'), name: i.name, needed: String(i.needed) })),
    checked: true,
    sourceText: parsed.sourceText,
    compareId: ''
  }
}

const COLOR_PALETTE = ['var(--teal)', 'var(--violet)', 'var(--steel)', 'var(--amber)', 'var(--rose)', 'var(--indigo)']

function draftToRequestDef(draft: Draft, locationId: string, existingIds: Set<string>): CorpRequestDef {
  const id = makeImportId('imp', draft.title || 'request', existingIds)
  existingIds.add(id)
  const items: CorpRequestItem[] = draft.items
    .filter((i) => i.name.trim() && Number(i.needed) > 0)
    .map((i) => {
      const itemId = makeImportId('impitem', i.name, existingIds)
      existingIds.add(itemId)
      return { id: itemId, name: i.name.trim(), needed: Number(i.needed) }
    })
  const currency = Number(draft.currency)
  const tokens = Number(draft.tokens)
  const xp = Number(draft.xp)
  const hasRewards = draft.currency !== '' && draft.tokens !== '' && draft.xp !== ''
  return {
    id,
    title: draft.title.trim(),
    color: COLOR_PALETTE[Math.floor(Math.random() * COLOR_PALETTE.length)],
    active: true,
    locations: [locationId],
    repeatable: draft.repeatable || undefined,
    level: draft.level !== '' ? Number(draft.level) : undefined,
    rewards: hasRewards ? { currency, tokens, xp, tokenLabel: draft.repeatable ? 'RP' : undefined } : undefined,
    items
  }
}

function draftIsValid(draft: Draft): boolean {
  return draft.title.trim().length > 0 && draft.items.some((i) => i.name.trim() && Number(i.needed) > 0)
}

function formatRewards(r: CorpRequestDef['rewards']): string {
  if (!r) return 'No reward info'
  return `₵${r.currency.toLocaleString()} · ${r.tokens.toLocaleString()} ${r.tokenLabel || 'LP'} · +${r.xp} XP`
}

export default function ImportRequestsModal({ open, onClose }: { open: boolean; onClose: () => void }): React.JSX.Element {
  const allRequests = useCorpRequestsStore((s) => s.allRequests)
  const getLocations = useCorpRequestsStore((s) => s.getLocations)
  const importRequests = useCorpRequestsStore((s) => s.importRequests)

  const [images, setImages] = useState<ImageEntry[]>([])
  const [drafts, setDrafts] = useState<Draft[]>([])
  const [locationId, setLocationId] = useState(LOCATIONS[0].id)
  const [resultSummary, setResultSummary] = useState<string | null>(null)
  const [zoomedThumb, setZoomedThumb] = useState<string | null>(null)
  const objectUrls = useRef<string[]>([])

  // Object URLs are only ever freed on unmount (the modal fully unmounts on close, see `if
  // (!open) return <></>` below) — revoking them earlier would break the thumbnails while the
  // modal's still open for review.
  useEffect(() => {
    return () => {
      objectUrls.current.forEach((u) => URL.revokeObjectURL(u))
    }
  }, [])

  async function handleFiles(fileList: FileList | null): Promise<void> {
    if (!fileList || fileList.length === 0) return
    setResultSummary(null)
    for (const file of Array.from(fileList)) {
      const imageKey = nextKey('image')
      const imageUrl = URL.createObjectURL(file)
      objectUrls.current.push(imageUrl)
      setImages((cur) => [...cur, { key: imageKey, name: file.name, status: 'processing', cardCount: 0 }])
      try {
        const bytes = new Uint8Array(await file.arrayBuffer())
        const text = await window.ocr.recognize(bytes)
        const blocks = splitIntoCardBlocks(text)
        const parsedDrafts = blocks.map((b) => draftFromParsed(parseCardText(b), imageKey, file.name, imageUrl))
        setDrafts((cur) => [...cur, ...parsedDrafts])
        setImages((cur) => cur.map((im) => (im.key === imageKey ? { ...im, status: 'done', cardCount: blocks.length } : im)))
      } catch (err) {
        setImages((cur) =>
          cur.map((im) => (im.key === imageKey ? { ...im, status: 'error', error: (err as Error).message } : im))
        )
      }
    }
  }

  function updateDraft(key: string, patch: Partial<Draft>): void {
    setDrafts((cur) => cur.map((d) => (d.key === key ? { ...d, ...patch } : d)))
  }

  function updateItem(draftKey: string, itemKey: string, patch: Partial<DraftItem>): void {
    setDrafts((cur) =>
      cur.map((d) => (d.key === draftKey ? { ...d, items: d.items.map((i) => (i.key === itemKey ? { ...i, ...patch } : i)) } : d))
    )
  }

  function addItemRow(draftKey: string): void {
    setDrafts((cur) =>
      cur.map((d) => (d.key === draftKey ? { ...d, items: [...d.items, { key: nextKey('item'), name: '', needed: '' }] } : d))
    )
  }

  function removeItemRow(draftKey: string, itemKey: string): void {
    setDrafts((cur) => cur.map((d) => (d.key === draftKey ? { ...d, items: d.items.filter((i) => i.key !== itemKey) } : d)))
  }

  function removeDraft(key: string): void {
    setDrafts((cur) => cur.filter((d) => d.key !== key))
  }

  function matchInfoFor(draft: Draft): MatchInfo {
    if (!draftIsValid(draft)) return { kind: 'invalid', isExact: false }
    const items = draft.items.filter((i) => i.name.trim() && Number(i.needed) > 0).map((i) => ({ name: i.name.trim(), needed: Number(i.needed) }))
    const existing = allRequests()
    const exact = findDuplicate(existing, {
      repeatable: draft.repeatable,
      level: draft.level !== '' ? Number(draft.level) : undefined,
      items
    })
    if (exact) {
      return { kind: getLocations(exact.id).includes(locationId) ? 'duplicate' : 'merge', match: exact, isExact: true }
    }
    const near = findNearMatch(existing, items)
    return { kind: 'new', match: near, isExact: false }
  }

  function handleImport(): void {
    const existingIds = new Set(allRequests().map((r) => r.id))
    // "Resolved" = the user has confirmed this one and it's got enough info to act on — these all
    // clear from the review list once Import is clicked, whether they actually produce a new
    // request, a location merge, or turn out to already be fully tracked (nothing to do). Only
    // unchecked or invalid (missing title/items) drafts are left behind for further attention.
    const resolved = drafts.filter((d) => d.checked && draftIsValid(d))
    const alreadyTracked = resolved.filter((d) => matchInfoFor(d).kind === 'duplicate')
    const toImport = resolved.filter((d) => matchInfoFor(d).kind !== 'duplicate')
    const defs = toImport.map((d) => draftToRequestDef(d, locationId, existingIds))
    const result = importRequests(defs, locationId)
    const parts: string[] = []
    if (result.added.length) parts.push(`${result.added.length} new request${result.added.length === 1 ? '' : 's'} added`)
    if (result.merged.length) parts.push(`${result.merged.length} merged into an existing request's locations`)
    if (alreadyTracked.length) parts.push(`${alreadyTracked.length} already tracked — skipped`)
    setResultSummary(parts.length ? parts.join(', ') + '.' : 'Nothing selected to import.')
    setDrafts((cur) => cur.filter((d) => !resolved.includes(d)))
  }

  // Once every draft an image produced has been imported or manually removed, that image's
  // status row ("N cards found") no longer refers to anything still on screen — drop it instead
  // of leaving a stale line behind. Processing/error rows have no drafts to check against, so
  // they always stay visible until they resolve.
  const visibleImages = images.filter((im) => im.status !== 'done' || drafts.some((d) => d.imageKey === im.key))

  if (!open) return <></>

  return (
    <div
      className="modal-backdrop open"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="modal-panel import-panel">
        <div className="modal-header">
          <div className="modal-title">Import Requests from Screenshot</div>
          <button className="modal-close" aria-label="Close" type="button" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="modal-hint">
          Add one or more screenshots of weekly or repeatable request cards (a screenshot may contain several
          stacked cards). Text is extracted locally on your machine — nothing is uploaded anywhere. Review each
          parsed card below against its source screenshot, fix anything OCR got wrong, mark it Weekly or Repeatable,
          and pick the location before importing. Anything that already matches a tracked request is detected
          automatically and skipped or merged rather than duplicated. Use &quot;Compare against&quot; to pull up any
          tracked request side by side, whether or not it was auto-detected, to check your corrections against it.
        </div>

        <div className="import-controls">
          <label className="import-file-btn">
            Choose screenshot(s)…
            <input
              type="file"
              accept="image/*"
              multiple
              onChange={(e) => {
                handleFiles(e.target.files)
                e.target.value = ''
              }}
            />
          </label>
          <label className="import-location">
            Location for new requests:
            <select value={locationId} onChange={(e) => setLocationId(e.target.value)}>
              {LOCATIONS.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {loc.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        {visibleImages.length > 0 && (
          <div className="import-image-list">
            {visibleImages.map((im) => (
              <div key={im.key} className={`import-image-row ${im.status}`}>
                <span>{im.name}</span>
                <span>
                  {im.status === 'processing' && 'Reading text…'}
                  {im.status === 'done' && `${im.cardCount} card${im.cardCount === 1 ? '' : 's'} found`}
                  {im.status === 'error' && `Failed: ${im.error}`}
                </span>
              </div>
            ))}
          </div>
        )}

        {resultSummary && <div className="import-result">{resultSummary}</div>}

        <div className="modal-list import-draft-list">
          {drafts.map((draft) => {
            const info = matchInfoFor(draft)
            // draft.compareId: '' means "untouched, use the auto-detected match if any" — once the
            // user explicitly picks anything from the dropdown, including "— none —" (represented
            // by the NONE_COMPARE sentinel, distinct from ''), that choice sticks regardless of
            // what auto-detection finds.
            const effectiveCompareId = draft.compareId || (info.match ? info.match.id : NONE_COMPARE)
            const compareTarget = effectiveCompareId === NONE_COMPARE ? undefined : allRequests().find((r) => r.id === effectiveCompareId)
            const compareIsAuto = !draft.compareId && !!info.match
            return (
              <div key={draft.key} className={`import-draft-row status-${info.kind}`}>
                <div className="import-draft-body">
                  <img
                    className={`import-draft-thumb${zoomedThumb === draft.key ? ' zoomed' : ''}`}
                    src={draft.imageUrl}
                    alt={`Source screenshot: ${draft.imageLabel}`}
                    title="Click to enlarge"
                    onClick={() => setZoomedThumb((cur) => (cur === draft.key ? null : draft.key))}
                  />
                  <div className="import-draft-fields">
                    <div className="import-draft-top">
                      <input
                        type="checkbox"
                        checked={draft.checked}
                        disabled={info.kind === 'duplicate' || info.kind === 'invalid'}
                        onChange={(e) => updateDraft(draft.key, { checked: e.target.checked })}
                      />
                      <input
                        className="import-title-input"
                        type="text"
                        placeholder="Request title"
                        value={draft.title}
                        onChange={(e) => updateDraft(draft.key, { title: e.target.value })}
                      />
                      <label className="import-repeatable-toggle">
                        <input
                          type="checkbox"
                          checked={draft.repeatable}
                          onChange={(e) => updateDraft(draft.key, { repeatable: e.target.checked })}
                        />
                        Repeatable
                      </label>
                      <button type="button" className="import-remove-draft" onClick={() => removeDraft(draft.key)}>
                        ✕
                      </button>
                    </div>
                    <label className="import-compare-picker">
                      Compare against
                      <select value={effectiveCompareId} onChange={(e) => updateDraft(draft.key, { compareId: e.target.value })}>
                        <option value={NONE_COMPARE}>— none —</option>
                        {allRequests()
                          .slice()
                          .sort((a, b) => a.title.localeCompare(b.title))
                          .map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.title}
                              {r.level ? ` (Lv ${r.level})` : ''} — {r.repeatable ? 'Repeatable' : 'Weekly'}
                            </option>
                          ))}
                      </select>
                    </label>
                    {info.kind === 'duplicate' && (
                      <div className="import-status-note">
                        Already tracked as &quot;{info.match?.title}&quot; in this location — nothing to import.
                      </div>
                    )}
                    {info.kind === 'merge' && (
                      <div className="import-status-note">
                        Matches existing request &quot;{info.match?.title}&quot; — importing will add this location
                        to it instead of creating a new row.
                      </div>
                    )}
                    {info.kind === 'new' && info.match && (
                      <div className="import-status-note warn">
                        Looks similar to &quot;{info.match.title}&quot; but doesn&apos;t exactly match (different
                        level or reward values) — compare below and fix the fields if this is really the same
                        request.
                      </div>
                    )}
                    {info.kind === 'invalid' && (
                      <div className="import-status-note">Needs a title and at least one item before it can be imported.</div>
                    )}
                    <div className="import-fields-row">
                      <label>
                        Level
                        <input type="number" min={0} value={draft.level} onChange={(e) => updateDraft(draft.key, { level: e.target.value })} />
                      </label>
                      <label>
                        Currency
                        <input
                          type="number"
                          min={0}
                          value={draft.currency}
                          onChange={(e) => updateDraft(draft.key, { currency: e.target.value })}
                        />
                      </label>
                      <label>
                        {draft.repeatable ? 'RP' : 'LP'}
                        <input
                          type="number"
                          min={0}
                          value={draft.tokens}
                          onChange={(e) => updateDraft(draft.key, { tokens: e.target.value })}
                        />
                      </label>
                      <label>
                        XP
                        <input type="number" min={0} value={draft.xp} onChange={(e) => updateDraft(draft.key, { xp: e.target.value })} />
                      </label>
                    </div>
                    <div className="import-items-table">
                      {draft.items.map((item) => (
                        <div className="import-item-row" key={item.key}>
                          <input
                            type="text"
                            placeholder="Item name"
                            value={item.name}
                            onChange={(e) => updateItem(draft.key, item.key, { name: e.target.value })}
                          />
                          <input
                            type="number"
                            min={0}
                            placeholder="Qty"
                            value={item.needed}
                            onChange={(e) => updateItem(draft.key, item.key, { needed: e.target.value })}
                          />
                          <button type="button" onClick={() => removeItemRow(draft.key, item.key)}>
                            ✕
                          </button>
                        </div>
                      ))}
                      <button type="button" className="import-add-item" onClick={() => addItemRow(draft.key)}>
                        + Add item
                      </button>
                    </div>
                    <details className="import-raw-text">
                      <summary>Raw OCR text (for diagnosing a bad parse)</summary>
                      <pre>{draft.sourceText}</pre>
                    </details>
                  </div>
                </div>
                {compareTarget && (
                  <div className="import-compare">
                    <div className="import-compare-col">
                      <div className="import-compare-label">Your draft</div>
                      <div className="import-compare-title">{draft.title.trim() || '(no title)'}</div>
                      <div className="import-compare-meta">
                        {draft.level ? `Level ${draft.level}` : 'No level'} · {draft.repeatable ? 'Repeatable' : 'Weekly'}
                      </div>
                      <div className="import-compare-rewards">
                        {draft.currency || draft.tokens || draft.xp
                          ? `₵${draft.currency || '?'} · ${draft.tokens || '?'} ${draft.repeatable ? 'RP' : 'LP'} · +${draft.xp || '?'} XP`
                          : 'No reward info'}
                      </div>
                      <ul className="import-compare-items">
                        {draft.items.map((i) => (
                          <li key={i.key}>
                            {i.name.trim() || '(blank)'} × {i.needed || '0'}
                          </li>
                        ))}
                      </ul>
                    </div>
                    <div className="import-compare-col">
                      <div className="import-compare-label">
                        {compareIsAuto ? (info.isExact ? 'Currently tracked' : 'Might be this') : 'Comparing to'}
                      </div>
                      <div className="import-compare-title">{compareTarget.title}</div>
                      <div className="import-compare-meta">
                        {compareTarget.level ? `Level ${compareTarget.level}` : 'No level'} ·{' '}
                        {compareTarget.repeatable ? 'Repeatable' : 'Weekly'}
                      </div>
                      <div className="import-compare-rewards">{formatRewards(compareTarget.rewards)}</div>
                      <ul className="import-compare-items">
                        {compareTarget.items.map((i) => (
                          <li key={i.id}>
                            {i.name} × {i.needed}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                )}
              </div>
            )
          })}
          {drafts.length === 0 && visibleImages.length === 0 && (
            <div className="empty-state">Choose one or more screenshots above to get started.</div>
          )}
        </div>

        <div className="import-footer">
          <button type="button" className="manage-btn" onClick={handleImport} disabled={drafts.length === 0}>
            Import selected
          </button>
        </div>
      </div>
    </div>
  )
}
