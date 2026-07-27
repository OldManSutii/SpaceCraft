import { Fragment, useMemo, useState } from 'react'
import { HULL_FRAMES_BY_KEY, SHIP_PARTS_BY_KEY } from '../data'
import { useShipPlannerStore } from '../store'
import { patchSlotsForKey, compatiblePatchesForKey } from '../patchLogic'
import { statLabel } from '../statLabels'
import type { PatchEffect, ShipParts } from '../types'

function displayNameFor(key: string): string {
  const frame = HULL_FRAMES_BY_KEY[key]
  if (frame) return `${frame.material} ${frame.variant}`
  const part = SHIP_PARTS_BY_KEY[key]
  if (part) return part.itemName
  return key
}

/**
 * A null statKey covers two distinct real mechanics this planner doesn't
 * model at all: FTL fuel/jump range (FTL Engine family) and mining loot-table
 * odds (Laser family's Last Yield/Increased Output/Rare Find) — deliberately
 * generic rather than naming just one of them, since this same helper renders
 * both.
 */
function describeEffect(e: PatchEffect): string {
  if (e.statKey === null) return 'No effect on any stat this planner tracks (a mechanic outside this planner’s scope, not a bug)'
  const sign = e.value > 0 ? '+' : ''
  return `${statLabel(e.statKey)}: ${sign}${e.value}${e.percent ? '%' : ''}`
}

function PatchPanel({ partKey, name }: { partKey: string; name: string }): React.JSX.Element {
  const build = useShipPlannerStore((s) => s.activeBuild())
  const setPartPatches = useShipPlannerStore((s) => s.setPartPatches)
  const slots = patchSlotsForKey(partKey)
  const compatible = compatiblePatchesForKey(partKey)
  const assigned = build.patches?.[partKey] ?? []

  function toggle(patchKey: string, checked: boolean): void {
    const next = checked ? [...assigned, patchKey] : assigned.filter((k) => k !== patchKey)
    setPartPatches(partKey, next)
  }

  const byFamily = new Map<string, typeof compatible>()
  for (const patch of compatible) {
    if (!byFamily.has(patch.family)) byFamily.set(patch.family, [])
    byFamily.get(patch.family)!.push(patch)
  }

  return (
    <div className="patch-panel">
      <div className="patch-panel-slots">
        {assigned.length} / {slots} slots used on every {name}
      </div>
      {[...byFamily.entries()].map(([family, patches]) => (
        <div className="patch-family-group" key={family}>
          {patches.map((patch) => {
            const isAssigned = assigned.includes(patch.key)
            const atCap = assigned.length >= slots && !isAssigned
            return (
              <label className={`patch-row${atCap ? ' patch-row--disabled' : ''}`} key={patch.key}>
                <input type="checkbox" checked={isAssigned} disabled={atCap} onChange={(e) => toggle(patch.key, e.target.checked)} />
                <span className="patch-name">{patch.itemName}</span>
                <span className="patch-effects">{patch.effects.map(describeEffect).join(' · ')}</span>
              </label>
            )
          })}
        </div>
      ))}
    </div>
  )
}

/**
 * Editable summary of every part currently placed in the active build — separate from
 * PartCatalog's per-row quantity inputs (which are scoped to whichever <details> category
 * happens to be expanded) so the user has one place to see, adjust, or remove everything
 * they've already added without hunting through the full catalog. Rendered inside a
 * <details> section by ShipTotalsPanel (which owns the collapsible header); this component
 * only renders the table itself, using the same plan-mats-table/plan-row/plan-cell classes
 * as the Crafting Calculator's materials table for a consistent look across tools.
 *
 * Also owns per-part-key Patch assignment (see patchLogic.ts) — patches apply identically
 * to every unit of a part key, since this planner has no per-instance identity (see
 * ShipBuild.patches's doc comment).
 */
export default function AddedPartsList({ parts }: { parts: ShipParts }): React.JSX.Element | null {
  const setPartQty = useShipPlannerStore((s) => s.setPartQty)
  const [expandedKey, setExpandedKey] = useState<string | null>(null)

  const entries = useMemo(
    () =>
      Object.entries(parts)
        .filter(([, qty]) => qty > 0)
        .map(([key, qty]) => ({ key, qty, name: displayNameFor(key), patchable: compatiblePatchesForKey(key).length > 0 }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [parts]
  )

  if (entries.length === 0) return null

  return (
    <div className="plan-mats-table added-parts-table">
      <div className="plan-row plan-header-row">
        <span className="plan-cell name" />
        <span className="plan-cell qty">Qty</span>
        <span className="plan-cell patches" />
        <span className="plan-cell action" />
      </div>
      {entries.map(({ key, qty, name, patchable }) => (
        <Fragment key={key}>
          <div className="plan-row">
            <span className="plan-cell name">{name}</span>
            <span className="plan-cell qty">
              <input
                type="number"
                min={0}
                step={1}
                value={qty}
                aria-label={`Quantity of ${name}`}
                onChange={(e) => {
                  const v = parseInt(e.target.value, 10)
                  setPartQty(key, Number.isNaN(v) || v < 0 ? 0 : v)
                }}
              />
            </span>
            <span className="plan-cell patches">
              {patchable && (
                <button type="button" className="btn" onClick={() => setExpandedKey(expandedKey === key ? null : key)}>
                  {expandedKey === key ? 'Hide patches' : 'Patches'}
                </button>
              )}
            </span>
            <span className="plan-cell action">
              <button type="button" className="btn plan-remove-btn" aria-label={`Remove ${name}`} onClick={() => setPartQty(key, 0)}>
                Remove
              </button>
            </span>
          </div>
          {patchable && expandedKey === key && <PatchPanel partKey={key} name={name} />}
        </Fragment>
      ))}
    </div>
  )
}
