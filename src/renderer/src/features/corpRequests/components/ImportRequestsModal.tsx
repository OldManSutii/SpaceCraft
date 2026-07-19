import { useState } from 'react'
import { LOCATIONS } from '../data'
import { useCorpRequestsStore } from '../store'
import {
  findDuplicate,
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
  imageLabel: string
  title: string
  level: string
  currency: string
  tokens: string
  xp: string
  repeatable: boolean
  items: DraftItem[]
  checked: boolean
  sourceText: string
}

interface ImageEntry {
  key: string
  name: string
  status: 'processing' | 'done' | 'error'
  error?: string
  cardCount: number
}

let draftKeyCounter = 0
function nextKey(prefix: string): string {
  draftKeyCounter += 1
  return `${prefix}-${draftKeyCounter}`
}

function draftFromParsed(parsed: ParsedCardDraft, imageLabel: string): Draft {
  return {
    key: nextKey('draft'),
    imageLabel,
    title: parsed.title ?? '',
    level: parsed.level !== null ? String(parsed.level) : '',
    currency: parsed.rewards.currency !== null ? String(parsed.rewards.currency) : '',
    tokens: parsed.rewards.tokens !== null ? String(parsed.rewards.tokens) : '',
    xp: parsed.rewards.xp !== null ? String(parsed.rewards.xp) : '',
    repeatable: false,
    items: parsed.items.map((i) => ({ key: nextKey('item'), name: i.name, needed: String(i.needed) })),
    checked: true,
    sourceText: parsed.sourceText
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

export default function ImportRequestsModal({ open, onClose }: { open: boolean; onClose: () => void }): React.JSX.Element {
  const allRequests = useCorpRequestsStore((s) => s.allRequests)
  const getLocations = useCorpRequestsStore((s) => s.getLocations)
  const importRequests = useCorpRequestsStore((s) => s.importRequests)

  const [images, setImages] = useState<ImageEntry[]>([])
  const [drafts, setDrafts] = useState<Draft[]>([])
  const [locationId, setLocationId] = useState(LOCATIONS[0].id)
  const [resultSummary, setResultSummary] = useState<string | null>(null)

  async function handleFiles(fileList: FileList | null): Promise<void> {
    if (!fileList || fileList.length === 0) return
    setResultSummary(null)
    for (const file of Array.from(fileList)) {
      const imageKey = nextKey('image')
      setImages((cur) => [...cur, { key: imageKey, name: file.name, status: 'processing', cardCount: 0 }])
      try {
        const bytes = new Uint8Array(await file.arrayBuffer())
        const text = await window.ocr.recognize(bytes)
        const blocks = splitIntoCardBlocks(text)
        const parsedDrafts = blocks.map((b) => draftFromParsed(parseCardText(b), file.name))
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

  function duplicateStatus(draft: Draft): { kind: 'new' | 'duplicate' | 'merge' | 'invalid'; match?: CorpRequestDef } {
    if (!draftIsValid(draft)) return { kind: 'invalid' }
    const items = draft.items.filter((i) => i.name.trim() && Number(i.needed) > 0).map((i) => ({ name: i.name.trim(), needed: Number(i.needed) }))
    const match = findDuplicate(allRequests(), {
      repeatable: draft.repeatable,
      level: draft.level !== '' ? Number(draft.level) : undefined,
      items
    })
    if (!match) return { kind: 'new' }
    return { kind: getLocations(match.id).includes(locationId) ? 'duplicate' : 'merge', match }
  }

  function handleImport(): void {
    const existingIds = new Set(allRequests().map((r) => r.id))
    const toImport = drafts.filter((d) => d.checked && draftIsValid(d) && duplicateStatus(d).kind !== 'duplicate')
    const defs = toImport.map((d) => draftToRequestDef(d, locationId, existingIds))
    const result = importRequests(defs, locationId)
    const parts: string[] = []
    if (result.added.length) parts.push(`${result.added.length} new request${result.added.length === 1 ? '' : 's'} added`)
    if (result.merged.length) parts.push(`${result.merged.length} merged into an existing request's locations`)
    if (result.skipped.length) parts.push(`${result.skipped.length} already tracked — skipped`)
    setResultSummary(parts.length ? parts.join(', ') + '.' : 'Nothing selected to import.')
    setDrafts((cur) => cur.filter((d) => !toImport.includes(d)))
  }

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
          parsed card below, fix anything OCR got wrong, mark it Weekly or Repeatable, and pick the location before
          importing. Anything that already matches a tracked request is detected automatically and skipped or
          merged rather than duplicated.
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

        {images.length > 0 && (
          <div className="import-image-list">
            {images.map((im) => (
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
            const status = duplicateStatus(draft)
            return (
              <div key={draft.key} className={`import-draft-row status-${status.kind}`}>
                <div className="import-draft-top">
                  <input
                    type="checkbox"
                    checked={draft.checked}
                    disabled={status.kind === 'duplicate' || status.kind === 'invalid'}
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
                {status.kind === 'duplicate' && (
                  <div className="import-status-note">
                    Already tracked as &quot;{status.match?.title}&quot; in this location — nothing to import.
                  </div>
                )}
                {status.kind === 'merge' && (
                  <div className="import-status-note">
                    Matches existing request &quot;{status.match?.title}&quot; — importing will add this location to
                    it instead of creating a new row.
                  </div>
                )}
                {status.kind === 'invalid' && (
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
                    Tokens
                    <input type="number" min={0} value={draft.tokens} onChange={(e) => updateDraft(draft.key, { tokens: e.target.value })} />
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
              </div>
            )
          })}
          {drafts.length === 0 && images.length === 0 && (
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
