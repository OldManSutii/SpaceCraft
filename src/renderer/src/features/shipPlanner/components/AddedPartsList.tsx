import { useMemo } from 'react'
import { HULL_FRAMES_BY_KEY, SHIP_PARTS_BY_KEY } from '../data'
import { useShipPlannerStore } from '../store'
import type { ShipParts } from '../types'

function displayNameFor(key: string): string {
  const frame = HULL_FRAMES_BY_KEY[key]
  if (frame) return `${frame.material} ${frame.variant}`
  const part = SHIP_PARTS_BY_KEY[key]
  if (part) return part.itemName
  return key
}

/**
 * Editable summary of every part currently placed in the active build — separate from
 * PartCatalog's per-row quantity inputs (which are scoped to whichever <details> category
 * happens to be expanded) so the user has one place to see, adjust, or remove everything
 * they've already added without hunting through the full catalog. Rendered inside a
 * <details> section by ShipTotalsPanel (which owns the collapsible header); this component
 * only renders the table itself, using the same plan-mats-table/plan-row/plan-cell classes
 * as the Crafting Calculator's materials table for a consistent look across tools.
 */
export default function AddedPartsList({ parts }: { parts: ShipParts }): React.JSX.Element | null {
  const setPartQty = useShipPlannerStore((s) => s.setPartQty)

  const entries = useMemo(
    () =>
      Object.entries(parts)
        .filter(([, qty]) => qty > 0)
        .map(([key, qty]) => ({ key, qty, name: displayNameFor(key) }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [parts]
  )

  if (entries.length === 0) return null

  return (
    <div className="plan-mats-table added-parts-table">
      <div className="plan-row plan-header-row">
        <span className="plan-cell name" />
        <span className="plan-cell qty">Qty</span>
        <span className="plan-cell action" />
      </div>
      {entries.map(({ key, qty, name }) => (
        <div className="plan-row" key={key}>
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
          <span className="plan-cell action">
            <button type="button" className="btn plan-remove-btn" aria-label={`Remove ${name}`} onClick={() => setPartQty(key, 0)}>
              Remove
            </button>
          </span>
        </div>
      ))}
    </div>
  )
}
