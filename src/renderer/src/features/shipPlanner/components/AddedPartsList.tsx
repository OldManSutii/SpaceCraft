import { Fragment, useMemo, useState } from 'react'
import { HULL_FRAMES_BY_KEY, PATCHES_BY_KEY, SHIP_PARTS_BY_KEY } from '../data'
import { useShipPlannerStore } from '../store'
import { DEFAULT_DUAL_MODE } from '../shipLogic'
import { compatiblePatchesForKey, familyMateOf, patchSlotsForKey, withPatchAssigned } from '../patchLogic'
import { statLabel } from '../statLabels'
import type { PatchAllocation, PatchEffect, ShipParts } from '../types'

export function displayNameFor(key: string): string {
  const frame = HULL_FRAMES_BY_KEY[key]
  if (frame) return `${frame.material} ${frame.variant}`
  const part = SHIP_PARTS_BY_KEY[key]
  if (part) return part.itemName
  return key
}

/** A null statKey means FTL fuel/jump range — the only remaining mechanic this planner doesn't model at all (mining loot-table odds now have real tracked stats — see statLabels.ts). */
function describeEffect(e: PatchEffect): string {
  if (e.statKey === null) return 'No effect on any stat this planner tracks (FTL fuel/jump range isn’t modeled here, not a bug)'
  const sign = e.value > 0 ? '+' : ''
  return `${statLabel(e.statKey)}: ${sign}${e.value}${e.unit}`
}

/**
 * One patch loadout covering `allocation.qty` of the part's total quantity —
 * see PatchAllocation's doc comment. Multiple allocations let different
 * quantities of the same part key carry different patches (e.g. 5 of 10
 * Simple Mining Lasers patched with "Increased Output III", the other 5
 * with "Increased Output II").
 */
function AllocationRow({
  name,
  allocation,
  maxQty,
  slots,
  compatible,
  onChangeQty,
  onTogglePatch,
  onRemove
}: {
  name: string
  allocation: PatchAllocation
  /** This allocation's own qty plus however much unallocated headroom currently exists — the ceiling its qty input can grow to. */
  maxQty: number
  slots: number
  compatible: ReturnType<typeof compatiblePatchesForKey>
  onChangeQty: (qty: number) => void
  onTogglePatch: (patchKey: string, checked: boolean) => void
  onRemove: () => void
}): React.JSX.Element {
  const byFamily = new Map<string, typeof compatible>()
  for (const patch of compatible) {
    if (!byFamily.has(patch.family)) byFamily.set(patch.family, [])
    byFamily.get(patch.family)!.push(patch)
  }

  return (
    <div className="patch-allocation">
      <div className="patch-allocation-header">
        <input
          type="number"
          min={1}
          max={maxQty}
          value={allocation.qty}
          aria-label={`Quantity of ${name} in this patch group`}
          onChange={(e) => {
            const v = parseInt(e.target.value, 10)
            onChangeQty(Number.isNaN(v) ? 1 : Math.min(Math.max(v, 1), maxQty))
          }}
        />
        <span className="patch-allocation-label">of {name}</span>
        <button type="button" className="btn plan-remove-btn" onClick={onRemove}>
          Remove group
        </button>
      </div>
      <div className="patch-allocation-slots">{allocation.patchKeys.length} / {slots} slots used</div>
      {[...byFamily.entries()].map(([family, patches]) => (
        <div className="patch-family-group" key={family}>
          {patches.map((patch) => {
            const isAssigned = allocation.patchKeys.includes(patch.key)
            // A patch whose family is already represented stays enabled: ticking
            // it swaps the tier (see withPatchAssigned). Only a genuinely new
            // family can run out of slots.
            const replaces = familyMateOf(allocation.patchKeys, patch.key)
            const atCap = !isAssigned && !replaces && allocation.patchKeys.length >= slots
            return (
              <label className={`patch-row${atCap ? ' patch-row--disabled' : ''}`} key={patch.key}>
                <input type="checkbox" checked={isAssigned} disabled={atCap} onChange={(e) => onTogglePatch(patch.key, e.target.checked)} />
                <span className="patch-name">{patch.itemName}</span>
                <span className="patch-effects">{patch.effects.map(describeEffect).join(' · ')}</span>
                {replaces && <span className="patch-replaces">replaces {PATCHES_BY_KEY[replaces]?.itemName}</span>}
              </label>
            )
          })}
        </div>
      ))}
    </div>
  )
}

function PatchPanel({ partKey, name, totalQty }: { partKey: string; name: string; totalQty: number }): React.JSX.Element {
  const build = useShipPlannerStore((s) => s.activeBuild())
  const setPartPatchAllocations = useShipPlannerStore((s) => s.setPartPatchAllocations)
  const slots = patchSlotsForKey(partKey)
  const compatible = compatiblePatchesForKey(partKey)
  const allocations = build.patches?.[partKey] ?? []
  const allocatedQty = allocations.reduce((sum, a) => sum + a.qty, 0)
  const unallocatedQty = totalQty - allocatedQty

  function writeAllocations(next: PatchAllocation[]): void {
    setPartPatchAllocations(partKey, next)
  }

  return (
    <div className="patch-panel">
      {allocations.map((allocation, index) => (
        <AllocationRow
          key={index}
          name={name}
          allocation={allocation}
          maxQty={allocation.qty + unallocatedQty}
          slots={slots}
          compatible={compatible}
          onChangeQty={(qty) => writeAllocations(allocations.map((a, i) => (i === index ? { ...a, qty } : a)))}
          onTogglePatch={(patchKey, checked) =>
            writeAllocations(
              allocations.map((a, i) =>
                i === index
                  ? { ...a, patchKeys: checked ? withPatchAssigned(a.patchKeys, patchKey, slots) : a.patchKeys.filter((k) => k !== patchKey) }
                  : a
              )
            )
          }
          onRemove={() => writeAllocations(allocations.filter((_, i) => i !== index))}
        />
      ))}
      <div className="patch-panel-slots">
        {unallocatedQty} of {totalQty} {name} unpatched
      </div>
      <button
        type="button"
        className="btn"
        disabled={unallocatedQty <= 0}
        onClick={() => writeAllocations([...allocations, { qty: unallocatedQty, patchKeys: [] }])}
      >
        + Add patch group
      </button>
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
 * Also owns per-part-key Patch assignment (see patchLogic.ts, PatchAllocation) — a part
 * key's placed quantity can be split into one or more allocations, each carrying its own
 * patch loadout, since this planner has no per-instance identity (see ShipBuild.patches's
 * doc comment).
 */
export default function AddedPartsList({ parts }: { parts: ShipParts }): React.JSX.Element | null {
  const setPartQty = useShipPlannerStore((s) => s.setPartQty)
  const setPartMode = useShipPlannerStore((s) => s.setPartMode)
  const setPartActive = useShipPlannerStore((s) => s.setPartActive)
  const setPartLocked = useShipPlannerStore((s) => s.setPartLocked)
  const modeOverrides = useShipPlannerStore((s) => s.activeBuild().modeOverrides ?? {})
  const activeOverrides = useShipPlannerStore((s) => s.activeBuild().activeOverrides ?? {})
  const lockedParts = useShipPlannerStore((s) => s.activeBuild().lockedParts ?? {})
  const [expandedKey, setExpandedKey] = useState<string | null>(null)

  const entries = useMemo(
    () =>
      Object.entries(parts)
        .filter(([, qty]) => qty > 0)
        .map(([key, qty]) => ({
          key,
          qty,
          name: displayNameFor(key),
          patchable: compatiblePatchesForKey(key).length > 0,
          // The 4 dual-mode items (Crude/Simple Mining Laser, 8-Tube/Single-Tube Missile
          // Launcher) -- see shipLogic.ts's DEFAULT_DUAL_MODE for why 'mining' (non-combat)
          // is the default and 'attack' has to be opted into per placed part key.
          dualMode: !!SHIP_PARTS_BY_KEY[key]?.modes,
          // Mining Lasers, Radar/resource detectors, Shields, Scanning tools, Missile
          // Launchers' non-combat mode, and fluid intake tools -- see ShipPartDef.hasActiveSkill.
          activeCapable: !!SHIP_PARTS_BY_KEY[key]?.hasActiveSkill,
          group: HULL_FRAMES_BY_KEY[key] ? 'Hull' : 'Other'
        }))
        // Hull first, then Other -- matches PartCatalog's own top-to-bottom convention --
        // alphabetical by name within each group.
        .sort((a, b) => (a.group === b.group ? a.name.localeCompare(b.name) : a.group === 'Hull' ? -1 : 1)),
    [parts]
  )

  if (entries.length === 0) return null

  return (
    <div className="plan-mats-table added-parts-table">
      <div className="plan-row plan-header-row">
        <span className="plan-cell name" />
        <span className="plan-cell qty">Qty</span>
        <span className="plan-cell mode" />
        <span className="plan-cell active" />
        <span className="plan-cell lock" />
        <span className="plan-cell patches" />
        <span className="plan-cell action" />
      </div>
      {entries.map(({ key, qty, name, patchable, dualMode, activeCapable, group }, i) => (
        <Fragment key={key}>
          {(i === 0 || entries[i - 1].group !== group) && <div className="added-parts-group-label">{group}</div>}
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
            <span className="plan-cell mode">
              {dualMode && (
                <label className="toggle-label" title="Combat isn't implemented in the game yet -- non-combat mode is the accurate default. Switch this on only to see this part's stats in its combat mode.">
                  <input
                    type="checkbox"
                    checked={(modeOverrides[key] ?? DEFAULT_DUAL_MODE) === 'attack'}
                    onChange={(e) => setPartMode(key, e.target.checked ? 'attack' : DEFAULT_DUAL_MODE)}
                  />
                  <span>Combat mode</span>
                </label>
              )}
            </span>
            <span className="plan-cell active">
              {activeCapable && (
                <button
                  type="button"
                  className={`toggle-btn${(activeOverrides[key] ?? true) ? ' active' : ''}`}
                  aria-pressed={activeOverrides[key] ?? true}
                  title="Still counts toward System Support and every other 'just installed' stat, but its power draw and bonuses only apply while active."
                  onClick={() => setPartActive(key, !(activeOverrides[key] ?? true))}
                >
                  Active
                </button>
              )}
            </span>
            <span className="plan-cell lock">
              <button
                type="button"
                className={`toggle-btn${lockedParts[key] ? ' active' : ''}`}
                aria-pressed={!!lockedParts[key]}
                title="Locked parts keep their exact quantity when running Auto-Fill (Goal Planner) -- everything else is free for it to add, remove, or adjust."
                onClick={() => setPartLocked(key, !lockedParts[key])}
              >
                Lock
              </button>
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
          {patchable && expandedKey === key && <PatchPanel partKey={key} name={name} totalQty={qty} />}
        </Fragment>
      ))}
    </div>
  )
}
