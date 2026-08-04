import { useMemo, useState } from 'react'
import { useAllRequests, useCorpRequestsStore } from '../store'
import type { CorpRequestDef, CorpRequestItem } from '../types'
import { useEscapeKey } from '../../../lib/useEscapeKey'

/**
 * A form row's working copy of an item. `needed` is held as a string because the input is
 * uncontrolled-in-practice — clearing it mid-typing has to be allowed, and parsing on every
 * keystroke would snap "" back to 0. `id` is empty for a row the user just added; save assigns
 * one then, so an existing item keeps the id its delivered-progress is filed under.
 */
interface ItemRow {
  key: string
  id: string
  name: string
  needed: string
}

let rowKeyCounter = 0
function nextRowKey(): string {
  rowKeyCounter += 1
  return `row-${rowKeyCounter}`
}

function toRows(items: CorpRequestItem[]): ItemRow[] {
  return items.map((i) => ({ key: nextRowKey(), id: i.id, name: i.name, needed: String(i.needed) }))
}

function numOrZero(s: string): number {
  const n = parseInt(s, 10)
  return Number.isFinite(n) && n > 0 ? n : 0
}

/** A fresh item id, unique across every request — item ids key the shared `delivered` map. */
function mintItemId(reqId: string, taken: Set<string>): string {
  let n = 1
  let candidate = `${reqId}-n${n}`
  while (taken.has(candidate)) {
    n += 1
    candidate = `${reqId}-n${n}`
  }
  taken.add(candidate)
  return candidate
}

export default function EditRequestModal({
  req,
  onClose
}: {
  req: CorpRequestDef
  onClose: () => void
}): React.JSX.Element {
  const updateRequest = useCorpRequestsStore((s) => s.updateRequest)
  const allRequests = useAllRequests()

  const [title, setTitle] = useState(req.title)
  const [repeatable, setRepeatable] = useState(!!req.repeatable)
  const [level, setLevel] = useState(req.level === undefined ? '' : String(req.level))
  const [currency, setCurrency] = useState(req.rewards ? String(req.rewards.currency) : '')
  const [tokens, setTokens] = useState(req.rewards ? String(req.rewards.tokens) : '')
  const [xp, setXp] = useState(req.rewards ? String(req.rewards.xp) : '')
  const [items, setItems] = useState<ItemRow[]>(() => toRows(req.items))

  // Every item id in use anywhere, so a newly added row can't collide with one whose delivered
  // count is already being tracked — including ids belonging to other requests entirely.
  const takenIds = useMemo(() => {
    const s = new Set<string>()
    allRequests.forEach((r) => r.items.forEach((i) => s.add(i.id)))
    return s
  }, [allRequests])

  const cleanTitle = title.trim()
  const usableItems = items.filter((i) => i.name.trim() && numOrZero(i.needed) > 0)
  const canSave = cleanTitle.length > 0 && usableItems.length > 0

  function updateItem(key: string, patch: Partial<ItemRow>): void {
    setItems((cur) => cur.map((i) => (i.key === key ? { ...i, ...patch } : i)))
  }

  function save(): void {
    if (!canSave) return
    const minted = new Set(takenIds)
    const hasRewards = currency.trim() !== '' || tokens.trim() !== '' || xp.trim() !== ''
    updateRequest(req.id, {
      ...req,
      title: cleanTitle,
      // Absent rather than 0/false, matching how data.ts and the import modal write these —
      // `level: 0` would render a bogus "Lv 0" chip, and `repeatable: false` would put the
      // request in a different section than an untouched bundled one with the field omitted.
      repeatable: repeatable || undefined,
      level: level.trim() === '' ? undefined : numOrZero(level) || undefined,
      rewards: hasRewards
        ? {
            currency: numOrZero(currency),
            tokens: numOrZero(tokens),
            xp: numOrZero(xp),
            tokenLabel: repeatable ? 'RP' : undefined
          }
        : undefined,
      items: usableItems.map((i) => ({
        id: i.id || mintItemId(req.id, minted),
        name: i.name.trim(),
        needed: numOrZero(i.needed)
      }))
    })
    onClose()
  }

  useEscapeKey(onClose)
  return (
    <div
      className="modal-backdrop open"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="modal-panel edit-request-panel">
        <div className="modal-header">
          <div className="modal-title">Edit Request</div>
          <button className="modal-close" aria-label="Close" type="button" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="modal-hint">
          Delivery progress is kept per item, so renaming a request or adjusting a quantity leaves
          what you&apos;ve already logged intact. Removing an item discards its progress; a new item
          starts at zero.
        </div>
        <div className="modal-list edit-request-form">
          <div className="import-draft-top">
            <input
              className="import-title-input"
              type="text"
              placeholder="Request title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
            <label className="import-repeatable-toggle">
              <input type="checkbox" checked={repeatable} onChange={(e) => setRepeatable(e.target.checked)} />
              Repeatable
            </label>
          </div>
          <div className="import-fields-row">
            <label>
              Level
              <input type="number" min={0} value={level} onChange={(e) => setLevel(e.target.value)} />
            </label>
            <label>
              Currency
              <input type="number" min={0} value={currency} onChange={(e) => setCurrency(e.target.value)} />
            </label>
            <label>
              {repeatable ? 'RP' : 'LP'}
              <input type="number" min={0} value={tokens} onChange={(e) => setTokens(e.target.value)} />
            </label>
            <label>
              XP
              <input type="number" min={0} value={xp} onChange={(e) => setXp(e.target.value)} />
            </label>
          </div>
          <div className="import-items-table">
            {items.map((item) => (
              <div className="import-item-row" key={item.key}>
                <input
                  type="text"
                  placeholder="Item name"
                  value={item.name}
                  onChange={(e) => updateItem(item.key, { name: e.target.value })}
                />
                <input
                  type="number"
                  min={0}
                  placeholder="Qty"
                  value={item.needed}
                  onChange={(e) => updateItem(item.key, { needed: e.target.value })}
                />
                <button
                  type="button"
                  aria-label={`Remove ${item.name || 'item'}`}
                  onClick={() => setItems((cur) => cur.filter((i) => i.key !== item.key))}
                >
                  ✕
                </button>
              </div>
            ))}
            <button
              type="button"
              className="import-add-item"
              onClick={() => setItems((cur) => [...cur, { key: nextRowKey(), id: '', name: '', needed: '' }])}
            >
              + Add item
            </button>
          </div>
        </div>
        <div className="import-footer">
          {!canSave && (
            <div className="edit-request-warning">Needs a title and at least one item with a quantity.</div>
          )}
          <button type="button" className="toggle-btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="toggle-btn to-active" disabled={!canSave} onClick={save}>
            Save changes
          </button>
        </div>
      </div>
    </div>
  )
}
