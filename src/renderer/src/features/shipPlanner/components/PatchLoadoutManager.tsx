import { useMemo, useState } from 'react'
import { SHIP_PARTS } from '../data'
import { itemExists } from '../../../data/itemInfo'
import { useSettingsStore } from '../../../store/settings'
import { compatiblePatchesForKey, familyMateOf, isPatchAvailable, patchSlotsForKey } from '../patchLogic'
import { usePatchLoadoutStore } from '../patchLoadoutStore'
import { PATCHES_BY_KEY } from '../data'
import { describeEffect } from '../patchEffects'
import type { ShipPartDef } from '../types'

/**
 * Preferred patch loadout — the default patches to fit whenever a given part
 * is placed, so a build (or Auto-Fill) doesn't have to be patched by hand
 * every time.
 *
 * Lists only parts that actually have patch slots (40 of the catalog's 115),
 * and within each only patches the player can currently obtain — crafted
 * ones resolve through the Blueprint/Permit Managers, dropped ones through
 * the "obtained as drops" list. An unavailable patch is omitted rather than
 * shown disabled: this panel is about expressing an intent for future
 * builds, and there is no intent to express about a patch you can't fit.
 */
export default function PatchLoadoutManager({ onClose }: { onClose: () => void }): React.JSX.Element {
  const [query, setQuery] = useState('')
  const loadout = usePatchLoadoutStore((s) => s.loadout)
  const setPatch = usePatchLoadoutStore((s) => s.setPatch)
  const clearAll = usePatchLoadoutStore((s) => s.clearAll)
  const showUnobtainable = useSettingsStore((s) => s.showUnobtainable)

  const parts = useMemo(() => {
    const q = query.trim().toLowerCase()
    return SHIP_PARTS.filter(
      (p) =>
        (!p.hidden || showUnobtainable) &&
        itemExists(p.itemName) &&
        patchSlotsForKey(p.key) > 0 &&
        (!q || p.itemName.toLowerCase().includes(q) || p.category.toLowerCase().includes(q))
    ).sort((a, b) => a.category.localeCompare(b.category) || a.itemName.localeCompare(b.itemName))
  }, [query, showUnobtainable])

  const configured = Object.keys(loadout).length

  return (
    <div
      className="prompt-dialog-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose()
      }}
    >
      <div className="prompt-dialog-panel blueprint-manager-panel">
        <div className="prompt-dialog-title">Preferred Patch Loadout</div>
        <div className="prompt-dialog-message">
          The patches to fit by default whenever one of these parts is placed. Auto-Fill applies them when &quot;Use my
          preferred patches&quot; is on. Only patches you can currently obtain are listed, and only one patch per family
          fits a module however many slots it has.
        </div>

        <div className="blueprint-manager-bulk-row">
          <button type="button" className="btn" onClick={clearAll} disabled={configured === 0}>
            Clear all defaults
          </button>
          <span className="sub">
            {configured === 0 ? 'No defaults set' : `${configured} part${configured === 1 ? '' : 's'} configured`}
          </span>
        </div>

        <input
          type="text"
          className="search-input"
          placeholder="Filter by part or category…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />

        <div className="blueprint-manager-list">
          {parts.length === 0 && <div className="no-results">No patch-slotted parts match your filter.</div>}
          {parts.map((part) => (
            <PartRow key={part.key} part={part} assigned={loadout[part.key] ?? []} onToggle={setPatch} />
          ))}
        </div>

        <div className="prompt-dialog-actions">
          <button type="button" className="prompt-dialog-btn prompt-dialog-btn--primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  )
}

function PartRow({
  part,
  assigned,
  onToggle
}: {
  part: ShipPartDef
  assigned: string[]
  onToggle: (partKey: string, patchKey: string, on: boolean) => void
}): React.JSX.Element {
  const slots = patchSlotsForKey(part.key)
  const available = useMemo(() => compatiblePatchesForKey(part.key).filter(isPatchAvailable), [part.key])

  return (
    <details className="patch-loadout-part">
      <summary>
        <span className="blueprint-manager-item-name">
          {part.itemName} <span className="sub">· {part.category}</span>
        </span>
        <span className="sub patch-loadout-summary">
          {assigned.length > 0 ? assigned.map((k) => PATCHES_BY_KEY[k]?.itemName ?? k).join(', ') : 'No default patches'}
          {` · ${assigned.length}/${slots} slots`}
        </span>
      </summary>
      <div className="patch-loadout-options">
        {available.length === 0 && <div className="sub">No patches available for this part yet.</div>}
        {available.map((patch) => {
          const isAssigned = assigned.includes(patch.key)
          const replaces = familyMateOf(assigned, patch.key)
          const atCap = !isAssigned && !replaces && assigned.length >= slots
          return (
            <label className={`patch-row${atCap ? ' patch-row--disabled' : ''}`} key={patch.key}>
              <input
                type="checkbox"
                checked={isAssigned}
                disabled={atCap}
                onChange={(e) => onToggle(part.key, patch.key, e.target.checked)}
              />
              <span className="patch-name">{patch.itemName}</span>
              <span className="patch-effects">{patch.effects.map(describeEffect).join(' · ')}</span>
              {replaces && <span className="patch-replaces">replaces {PATCHES_BY_KEY[replaces]?.itemName}</span>}
            </label>
          )
        })}
      </div>
    </details>
  )
}
