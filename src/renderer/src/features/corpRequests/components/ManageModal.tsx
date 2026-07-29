import { useState } from 'react'
import { LOCATIONS } from '../data'
import { useCorpRequestsStore, useAllRequests, useIsActive, useLocationsFor } from '../store'
import type { CorpRequestDef } from '../types'
import { confirmDialog } from '../../../lib/nativeDialogs'
import EditRequestModal from './EditRequestModal'
import { useEscapeKey } from '../../../lib/useEscapeKey'

function ManageRow({ req, onEdit }: { req: CorpRequestDef; onEdit: () => void }): React.JSX.Element {
  const toggleActive = useCorpRequestsStore((s) => s.toggleActive)
  const toggleLocation = useCorpRequestsStore((s) => s.toggleLocation)
  const flash = useCorpRequestsStore((s) => s.flash)
  const removeRequest = useCorpRequestsStore((s) => s.removeRequest)

  const active = useIsActive(req.id)
  const currentLocs = useLocationsFor(req.id)
  const custom = useCorpRequestsStore((s) => s.state.customRequests.some((r) => r.id === req.id))
  const edited = useCorpRequestsStore((s) => !!s.state.requestOverrides?.[req.id])

  return (
    <div className="modal-row">
      <div className="modal-row-top">
        <div className="modal-row-info">
          <span className="modal-dot" style={{ background: req.color }} />
          <span className="modal-row-title">{req.title}</span>
          <span className={`modal-row-status ${active ? 'active' : 'inactive'}`}>
            {active ? 'Active' : 'Inactive'}
          </span>
          {custom && <span className="modal-row-status imported">Imported</span>}
          {edited && <span className="modal-row-status imported">Edited</span>}
        </div>
        <div className="modal-row-actions">
          <button className="toggle-btn" type="button" onClick={onEdit}>
            Edit
          </button>
          <button
            className="toggle-btn to-inactive"
            type="button"
            onClick={async () => {
              // Bundled requests are removable too, and the warning has to be blunter for them:
              // an imported one can be re-imported from the same screenshot, but a bundled one
              // only comes back by resetting the tool's stored data.
              const warning = custom
                ? `Remove the imported request "${req.title}"? This can't be undone.`
                : `Remove "${req.title}"? This deletes it from the tool along with any delivery progress, and it won't come back on its own.`
              if (await confirmDialog(warning)) removeRequest(req.id)
            }}
          >
            Remove
          </button>
          <button
            className={`toggle-btn ${active ? 'to-inactive' : 'to-active'}`}
            type="button"
            onClick={() => toggleActive(req.id)}
          >
            {active ? 'Deactivate' : 'Activate'}
          </button>
        </div>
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
  const requests = useAllRequests()
  const weekly = requests.filter((r) => !r.repeatable)
  const repeatable = requests.filter((r) => r.repeatable)

  const [editingId, setEditingId] = useState<string | null>(null)
  // Resolved from the live list rather than held as an object, so the form re-opens against the
  // current definition and closes by itself if the request is removed while the editor is up.
  const editing = requests.find((r) => r.id === editingId) ?? null

  // Gated on `open` because this modal is always mounted and toggles a class,
  // rather than unmounting — an ungated hook would swallow Escape app-wide.
  // The nested edit form pushes its own handler on top, so Escape there closes
  // the form and leaves this list up.
  useEscapeKey(onClose, open)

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
            <ManageRow key={req.id} req={req} onEdit={() => setEditingId(req.id)} />
          ))}
          <div className="modal-section-title">Repeatable Requests</div>
          {repeatable.map((req) => (
            <ManageRow key={req.id} req={req} onEdit={() => setEditingId(req.id)} />
          ))}
        </div>
      </div>
      {editing && <EditRequestModal key={editing.id} req={editing} onClose={() => setEditingId(null)} />}
    </div>
  )
}
