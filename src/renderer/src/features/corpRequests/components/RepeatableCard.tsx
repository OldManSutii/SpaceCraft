import { LOCATIONS } from '../data'
import { useCorpRequestsStore } from '../store'
import { useSendRequestToCraftingPlan } from '../handoff'
import type { CorpRequestDef } from '../types'
import RewardsRow from './RewardsRow'

export default function RepeatableCard({
  req,
  locationId
}: {
  req: CorpRequestDef
  locationId: string
}): React.JSX.Element {
  const toggleActive = useCorpRequestsStore((s) => s.toggleActive)
  const locations = useCorpRequestsStore((s) => s.getLocations(req.id))
  const sendToCraftingPlan = useSendRequestToCraftingPlan()

  const metaText = req.level ? `Level ${req.level} · Repeatable` : 'Repeatable'
  const others = locations.filter((l) => l !== locationId)
  const labels = others.map((l) => LOCATIONS.find((loc) => loc.id === l)?.label).filter(Boolean)

  return (
    <div className="card">
      <div className="card-accent" style={{ background: req.color }} />
      <div className="card-top">
        <div>
          <div className="card-title">{req.title}</div>
          <div className="card-meta">{metaText}</div>
          {labels.length > 0 && <div className="card-multiloc">Also active in: {labels.join(', ')}</div>}
        </div>
        <div className="card-top-right">
          <button
            className="craft-plan-btn"
            title="Send materials to the Crafting Calculator"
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
        {req.items.map((item) => (
          <div className="item item-static" key={item.id}>
            <div className="item-row">
              <div className="item-name">{item.name}</div>
              <div className="item-frac">×{item.needed.toLocaleString()}</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
