import { useEffect, useMemo, useRef, useState } from 'react'
import { storableItemNames } from '../../../data/storableItems'
import { iconKeyForItemName } from '../icons'
import { IconImg } from './IconImg'
import { useEscapeKey } from '../../../lib/useEscapeKey'

/**
 * Item/liquid-selection popup for the Warehouse and Cistern's `itemPicker`
 * config (see types.ts's ItemPickerConfig doc comment) — same shared-popup
 * shape as RecipePickerModal.tsx (search field + scrollable row list), since
 * Warehouse alone offers ~390 candidates, an even longer list than the
 * Assembler's recipe picker that motivated building that pattern in the
 * first place. Reuses its `.recipe-picker-*`/`.prompt-dialog-*` CSS rather
 * than introducing near-duplicate styling for what is, structurally, the
 * same picker.
 */
export default function ItemPickerModal({
  liquidOnly,
  selectedName,
  onSelect,
  onClose
}: {
  liquidOnly: boolean
  selectedName: string
  onSelect: (name: string) => void
  onClose: () => void
}): React.JSX.Element {
  const [query, setQuery] = useState('')
  const filterRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    filterRef.current?.focus()
  }, [])

  const names = useMemo(() => storableItemNames(liquidOnly ? 'liquidOnly' : 'excludeLiquids'), [liquidOnly])
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return q ? names.filter((n) => n.toLowerCase().includes(q)) : names
  }, [names, query])

  const noun = liquidOnly ? 'liquid' : 'item'

  useEscapeKey(onClose)
  return (
    <div
      className="prompt-dialog-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="prompt-dialog-panel recipe-picker-panel">
        <div className="prompt-dialog-title">Choose a {noun}</div>
        <div className="recipe-picker-list">
          {filtered.length === 0 && (
            <div className="text-muted">{query.trim() ? `No ${noun}s match “${query.trim()}”.` : `No ${noun}s available.`}</div>
          )}
          {filtered.map((name) => (
            <button
              type="button"
              key={name}
              className={`recipe-picker-row${name === selectedName ? ' recipe-picker-row--selected' : ''}`}
              onClick={() => {
                onSelect(name)
                onClose()
              }}
            >
              <span className="recipe-picker-output item-picker-output">
                <span className="item-picker-icon">
                  <IconImg icon={iconKeyForItemName(name)} name={name} />
                </span>
                {name}
              </span>
            </button>
          ))}
        </div>
        <div className="prompt-dialog-actions recipe-picker-actions">
          <input
            ref={filterRef}
            type="text"
            className="search-input recipe-picker-filter"
            placeholder={`Filter ${noun}s…`}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button type="button" className="prompt-dialog-btn" onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  )
}
