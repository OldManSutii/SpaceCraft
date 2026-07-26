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
 * they've already added without hunting through the full catalog. Sits between the stats
 * panel and the build-cost section in ShipTotalsPanel.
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
    <div className="added-parts-list">
      <div className="plan-section-label">Added Parts</div>
      {entries.map(({ key, qty, name }) => (
        <div className="added-parts-row" key={key}>
          <span className="added-parts-name">{name}</span>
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
          <button
            type="button"
            className="btn added-parts-remove-btn"
            aria-label={`Remove ${name}`}
            onClick={() => setPartQty(key, 0)}
          >
            Remove
          </button>
        </div>
      ))}
    </div>
  )
}
