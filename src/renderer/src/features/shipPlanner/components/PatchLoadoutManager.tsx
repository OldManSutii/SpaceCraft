import { useMemo, useState } from 'react'
import { SHIP_PARTS } from '../data'
import { itemExists } from '../../../data/itemInfo'
import { useSettingsStore } from '../../../store/settings'
import { isItemOwned, useBlueprintOwnershipStore } from '../../craftingCalculator/blueprintStore'
import { isRecipeVisible } from '../../../components/useOwnedRecipes'
import OwnershipBadge from '../../../components/OwnershipBadge'
import { compatiblePatchesForKey, conflictingPatchFor, isPatchAvailable, patchSlotsForKey } from '../patchLogic'
import { usePatchLoadoutStore } from '../patchLoadoutStore'
import { PATCHES_BY_KEY } from '../data'
import { describeEffect } from '../patchEffects'
import type { ShipPartDef } from '../types'
import { useEscapeKey } from '../../../lib/useEscapeKey'

/**
 * Preferred patch loadout — the default patches to fit whenever a given part
 * is placed, so a build (or Auto-Fill) doesn't have to be patched by hand
 * every time.
 *
 * Lists only parts that actually have patch slots (40 of the catalog's 115),
 * and honours the same two global filters every other catalog does: "Show
 * unobtainable items" for `hidden` parts, and "Hide unowned recipes" for
 * ownership. With hiding off, an unowned part or patch is *flagged* rather
 * than dropped — the app-wide "flag, don't gate" convention (see
 * PartCatalog.tsx), which this panel originally got wrong by filtering
 * unavailable patches unconditionally and never filtering parts at all.
 */
export default function PatchLoadoutManager({ onClose }: { onClose: () => void }): React.JSX.Element {
  const [query, setQuery] = useState('')
  const loadout = usePatchLoadoutStore((s) => s.loadout)
  const hideUnowned = useSettingsStore((s) => s.hideUnownedRecipes)
  // Re-read on any ownership change so the memos below re-run -- isItemOwned
  // and isPatchAvailable both read their stores' current state directly.
  const ownedRecipeKeys = useBlueprintOwnershipStore((s) => s.ownedRecipeKeys)
  const ownedDropPatches = useBlueprintOwnershipStore((s) => s.ownedDropPatches)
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
        isRecipeVisible(isItemOwned(p.itemName), hideUnowned) &&
        (!q || p.itemName.toLowerCase().includes(q) || p.category.toLowerCase().includes(q))
    ).sort((a, b) => a.category.localeCompare(b.category) || a.itemName.localeCompare(b.itemName))
  }, [query, showUnobtainable, hideUnowned, ownedRecipeKeys])

  const configured = Object.keys(loadout).length

  useEscapeKey(onClose)
  return (
    <div
      className="prompt-dialog-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="prompt-dialog-panel blueprint-manager-panel">
        <div className="prompt-dialog-title">Preferred Patch Loadout</div>
        <div className="prompt-dialog-message">
          The patches to fit by default whenever one of these parts is placed. Auto-Fill applies them when &quot;Use my
          preferred patches&quot; is on. Only one patch per family fits a module, however many slots it has. Parts and
          patches you don&apos;t own are flagged, or hidden entirely with &quot;Hide unowned recipes&quot; on.
        </div>

        <div className="blueprint-manager-bulk-row">
          <button type="button" className="btn" onClick={clearAll} disabled={configured === 0}>
            Clear all defaults
          </button>
          <span className="settings-toggle-desc">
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
            <PartRow
              key={part.key}
              part={part}
              assigned={loadout[part.key] ?? []}
              onToggle={setPatch}
              hideUnowned={hideUnowned}
              ownershipEpoch={ownedDropPatches}
            />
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
  onToggle,
  hideUnowned,
  ownershipEpoch
}: {
  part: ShipPartDef
  assigned: string[]
  onToggle: (partKey: string, patchKey: string, on: boolean) => void
  hideUnowned: boolean
  /** Only here to re-run the memo when drop-patch ownership changes; isPatchAvailable reads the store itself. */
  ownershipEpoch: ReadonlySet<string>
}): React.JSX.Element {
  const slots = patchSlotsForKey(part.key)
  const options = useMemo(
    () =>
      compatiblePatchesForKey(part.key)
        .filter((p) => isRecipeVisible(isPatchAvailable(p), hideUnowned))
        // Flat alphabetical rather than compatiblePatchesForKey's own family-then-tier grouping --
        // this menu shows every patch in one undivided list with no family headers, so a
        // family-order grouping just makes a given patch harder to find by name.
        .sort((a, b) => a.itemName.localeCompare(b.itemName, undefined, { sensitivity: 'base' })),
    [part.key, hideUnowned, ownershipEpoch]
  )

  return (
    <details className="patch-loadout-part">
      <summary>
        <span className="blueprint-manager-item-name">
          {part.itemName} <span className="sub">· {part.category}</span> <OwnershipBadge owned={isItemOwned(part.itemName)} />
        </span>
        <span className="sub patch-loadout-summary">
          {assigned.length > 0 ? assigned.map((k) => PATCHES_BY_KEY[k]?.itemName ?? k).join(', ') : 'No default patches'}
          {` · ${assigned.length}/${slots} slots`}
        </span>
      </summary>
      <div className="patch-loadout-options">
        {options.length === 0 && <div className="sub">No patches available for this part yet.</div>}
        {options.map((patch) => {
          const isAssigned = assigned.includes(patch.key)
          const replaces = conflictingPatchFor(assigned, patch.key)
          const atCap = !isAssigned && !replaces && assigned.length >= slots
          return (
            <label className={`patch-row${atCap ? ' patch-row--disabled' : ''}`} key={patch.key}>
              <input
                type="checkbox"
                checked={isAssigned}
                disabled={atCap}
                onChange={(e) => onToggle(part.key, patch.key, e.target.checked)}
              />
              <span className="patch-name">
                {patch.itemName} <OwnershipBadge owned={isPatchAvailable(patch)} />
              </span>
              <span className="patch-effects">{patch.effects.map(describeEffect).join(' · ')}</span>
              {replaces && <span className="patch-replaces">replaces {PATCHES_BY_KEY[replaces]?.itemName}</span>}
            </label>
          )
        })}
      </div>
    </details>
  )
}
