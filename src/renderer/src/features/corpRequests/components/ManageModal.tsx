import { REQUESTS, LOCATIONS } from '../data'
import { useCorpRequestsStore } from '../store'
import type { CorpRequestDef } from '../types'

function ManageRow({ req }: { req: CorpRequestDef }): React.JSX.Element {
  const isActive = useCorpRequestsStore((s) => s.isActive)
  const getLocations = useCorpRequestsStore((s) => s.getLocations)
  const toggleActive = useCorpRequestsStore((s) => s.toggleActive)
  const toggleLocation = useCorpRequestsStore((s) => s.toggleLocation)
  const flash = useCorpRequestsStore((s) => s.flash)

  const active = isActive(req.id)
  const currentLocs = getLocations(req.id)

  return (
    <div className="modal-row">
      <div className="modal-row-top">
        <div className="modal-row-info">
          <span className="modal-dot" style={{ background: req.color }} />
          <span className="modal-row-title">{req.title}</span>
          <span className={`modal-row-status ${active ? 'active' : 'inactive'}`}>
            {active ? 'Active' : 'Inactive'}
          </span>
        </div>
        <button
          className={`toggle-btn ${active ? 'to-inactive' : 'to-active'}`}
          type="button"
          onClick={() => toggleActive(req.id)}
        >
          {active ? 'Deactivate' : 'Activate'}
        </button>
      </div>
      <div className="modal-row-locations">
        {LOCATIONS.map((loc) => (
          <button
            key={loc.id}
            type="button"
            className={`location-pill${currentLocs.includes(loc.id) ? ' selected' : ''}`}
            onClick={() => {
              const ok = toggleLocation(req.id, loc.id)
              if (!ok) flash('A request must stay active in at least one location')
            }}
          >
            {loc.label}
          </button>
        ))}
      </div>
    </div>
  )
}

export default function ManageModal({ open, onClose }: { open: boolean; onClose: () => void }): React.JSX.Element {
  const weekly = REQUESTS.filter((r) => !r.repeatable)
  const repeatable = REQUESTS.filter((r) => r.repeatable)

  return (
    <div
      className={`modal-backdrop${open ? ' open' : ''}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="modal-panel">
        <div className="modal-header">
          <div className="modal-title">Manage Requests</div>
          <button className="modal-close" aria-label="Close" type="button" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="modal-hint">
          Only active requests appear on the manifest and (for weekly ones) track delivery progress. Toggling a
          request off hides it but keeps any progress you&apos;ve logged. Toggle location pills to control where
          each request appears — a request can be active in multiple locations at once (at least one must stay
          selected).
        </div>
        <div className="modal-list">
          <div className="modal-section-title">Weekly Requests</div>
          {weekly.map((req) => (
            <ManageRow key={req.id} req={req} />
          ))}
          <div className="modal-section-title">Repeatable Requests</div>
          {repeatable.map((req) => (
            <ManageRow key={req.id} req={req} />
          ))}
        </div>
      </div>
    </div>
  )
}
