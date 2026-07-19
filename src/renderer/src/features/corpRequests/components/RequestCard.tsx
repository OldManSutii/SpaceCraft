import { LOCATIONS } from '../data'
import { useCorpRequestsStore } from '../store'
import { useSendRequestToCraftingPlan } from '../handoff'
import type { CorpRequestDef } from '../types'
import RewardsRow from './RewardsRow'

function buildMultiLocText(currentLocationId: string, locations: string[]): string | null {
  const others = locations.filter((l) => l !== currentLocationId)
  if (others.length === 0) return null
  const labels = others.map((l) => LOCATIONS.find((loc) => loc.id === l)?.label).filter(Boolean)
  if (labels.length === 0) return null
  return `Also active in: ${labels.join(', ')}`
}

export default function RequestCard({
  req,
  locationId
}: {
  req: CorpRequestDef
  locationId: string
}): React.JSX.Element {
  const getDelivered = useCorpRequestsStore((s) => s.getDelivered)
  const requestStatus = useCorpRequestsStore((s) => s.requestStatus)
  const setDelivered = useCorpRequestsStore((s) => s.setDelivered)
  const toggleActive = useCorpRequestsStore((s) => s.toggleActive)
  const locations = useCorpRequestsStore((s) => s.getLocations(req.id))
  const sendToCraftingPlan = useSendRequestToCraftingPlan()

  const status = requestStatus(req)
  const statusLabel = status === 'full' ? 'Fulfilled' : status === 'partial' ? 'In progress' : 'Open'
  const metaText = req.level ? `Level ${req.level} · ${req.items.length} line items` : `${req.items.length} line items`
  const multiLocText = buildMultiLocText(locationId, locations)

  return (
    <div className="card">
      <div className="card-accent" style={{ background: req.color }} />
      <div className="card-top">
        <div>
          <div className="card-title">{req.title}</div>
          <div className="card-meta">{metaText}</div>
          {multiLocText && <div className="card-multiloc">{multiLocText}</div>}
        </div>
        <div className={`stamp ${status}`}>{statusLabel}</div>
        <div className="card-top-right">
          <button
            className="craft-plan-btn"
            title="Send remaining materials to the Crafting Calculator"
            onClick={() => sendToCraftingPlan(req)}
            type="button"
          >
            📦 Crafting Plan
          </button>
          <button className="deactivate-btn" onClick={() => toggleActive(req.id)} type="button">
            Deactivate
          </button>
        </div>
      </div>
      <RewardsRow rewards={req.rewards} />
      <div className="items-holder">
        {req.items.map((item) => {
          const delivered = getDelivered(item.id, item.needed)
          const pct = Math.min(100, (delivered / item.needed) * 100)
          const isDone = delivered >= item.needed
          const elId = `${locationId}-${item.id}`

          return (
            <div className="item" key={item.id}>
              <div className="item-row">
                <div className="item-name">{item.name}</div>
                <div className={`item-frac${isDone ? ' done' : ''}`}>
                  {delivered.toLocaleString()} / {item.needed.toLocaleString()}
                </div>
              </div>
              <div className="gauge">
                <div
                  className="gauge-fill"
                  style={{ width: `${pct}%`, background: isDone ? 'var(--green)' : req.color }}
                />
              </div>
              <div className="controls">
                <input
                  type="number"
                  min={0}
                  max={item.needed}
                  value={delivered}
                  aria-label={`Delivered ${item.name}`}
                  id={`input-${elId}`}
                  onChange={(e) => {
                    let val = parseInt(e.target.value, 10)
                    if (Number.isNaN(val) || val < 0) val = 0
                    if (val > item.needed) val = item.needed
                    setDelivered(item.id, val)
                  }}
                />
                <button className="btn" type="button" onClick={() => setDelivered(item.id, Math.min(item.needed, delivered + 1))}>
                  +1
                </button>
                <button className="btn" type="button" onClick={() => setDelivered(item.id, Math.min(item.needed, delivered + 10))}>
                  +10
                </button>
                <button className="btn" type="button" onClick={() => setDelivered(item.id, Math.min(item.needed, delivered + 100))}>
                  +100
                </button>
                <button className="btn" type="button" onClick={() => setDelivered(item.id, Math.min(item.needed, delivered + 1000))}>
                  +1000
                </button>
                <button className="btn" type="button" onClick={() => setDelivered(item.id, item.needed)}>
                  Max
                </button>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
