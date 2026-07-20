import { useEffect, useMemo, useRef, useState } from 'react'
import { LOCATIONS } from '../features/corpRequests/data'
import { useCorpRequestsStore, useAllRequests, clampDelivered } from '../features/corpRequests/store'
import LocationSection from '../features/corpRequests/components/LocationSection'
import Countdown from '../features/corpRequests/components/Countdown'
import ManageModal from '../features/corpRequests/components/ManageModal'
import ImportRequestsModal from '../features/corpRequests/components/ImportRequestsModal'
import { confirmDialog } from '../lib/nativeDialogs'
import '../features/corpRequests/corpRequests.css'

export default function CorpRequestsView(): React.JSX.Element {
  const hydrated = useCorpRequestsStore((s) => s.hydrated)
  const requests = useAllRequests()
  const activeMap = useCorpRequestsStore((s) => s.state.active)
  const deliveredMap = useCorpRequestsStore((s) => s.state.delivered)
  const resetWeek = useCorpRequestsStore((s) => s.resetWeek)
  const flashMessage = useCorpRequestsStore((s) => s.flashMessage)
  const flash = useCorpRequestsStore((s) => s.flash)

  const [searchQuery, setSearchQuery] = useState('')
  const [manageOpen, setManageOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const sectionRefs = useRef<Record<string, HTMLDivElement | null>>({})
  const toggleUiCollapsed = useCorpRequestsStore((s) => s.toggleUiCollapsed)
  const uiCollapsed = useCorpRequestsStore((s) => s.state.uiCollapsed)

  useEffect(() => {
    if (!flashMessage) return
    const t = setTimeout(() => flash(''), 1800)
    return () => clearTimeout(t)
  }, [flashMessage, flash])

  const { activeReqCount, itemsDone, itemsTotal, reqsDone } = useMemo(() => {
    const activeReqs = requests.filter((r) => activeMap[r.id] && !r.repeatable)
    const items = activeReqs.flatMap((r) => r.items)
    const done = items.filter((i) => clampDelivered(deliveredMap, i.id, i.needed) >= i.needed).length
    const reqsDoneCount = activeReqs.filter((r) => {
      const doneItems = r.items.filter((i) => clampDelivered(deliveredMap, i.id, i.needed) >= i.needed).length
      return doneItems === r.items.length
    }).length
    return { activeReqCount: activeReqs.length, itemsDone: done, itemsTotal: items.length, reqsDone: reqsDoneCount }
  }, [requests, activeMap, deliveredMap])

  function jumpToLocation(locationId: string): void {
    if (uiCollapsed[locationId]) toggleUiCollapsed(locationId)
    sectionRefs.current[locationId]?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  async function handleResetWeek(): Promise<void> {
    if (!(await confirmDialog('Start a new week? This clears all delivered quantities and resets the countdown.'))) return
    resetWeek()
  }

  if (!hydrated) {
    return (
      <div className="corp-requests-view wrap">
        <div className="eyebrow">SPACE CRAFT // LOGISTICS DIVISION</div>
        <h1>Corp Requests</h1>
      </div>
    )
  }

  return (
    <div className="corp-requests-view wrap">
      <div className="eyebrow">SPACE CRAFT // LOGISTICS DIVISION</div>
      <h1>Corp Requests</h1>
      <div className="subtitle">
        Weekly delivery manifest — {activeReqCount} open contract{activeReqCount === 1 ? '' : 's'}
      </div>

      <Countdown />

      <div className="summary">
        <div className="summary-chip">
          <div className="num">
            {reqsDone} / {activeReqCount}
          </div>
          <div className="lbl">Contracts fulfilled</div>
        </div>
        <div className="summary-chip">
          <div className="num">
            {itemsDone} / {itemsTotal}
          </div>
          <div className="lbl">Line items complete</div>
        </div>
      </div>

      <div className="footer-row">
        <button className="manage-btn" type="button" onClick={() => setManageOpen(true)}>
          Manage requests
        </button>
        <button className="reset-btn" type="button" onClick={handleResetWeek}>
          Start new week (reset all progress)
        </button>
        <button className="manage-btn import-btn" type="button" onClick={() => setImportOpen(true)}>
          Import from screenshot…
        </button>
      </div>
      <div className="save-note">{flashMessage}</div>

      <div className="search-row">
        <input
          type="text"
          className="search-input"
          placeholder="Search requests or items…"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value.toLowerCase())}
        />
      </div>

      <div className="location-nav">
        {LOCATIONS.map((loc) => (
          <button key={loc.id} type="button" className="location-nav-btn" onClick={() => jumpToLocation(loc.id)}>
            {loc.label}
          </button>
        ))}
      </div>

      <div>
        {LOCATIONS.map((loc) => (
          <LocationSection
            key={loc.id}
            location={loc}
            searchQuery={searchQuery}
            ref={(el) => {
              sectionRefs.current[loc.id] = el
            }}
          />
        ))}
      </div>

      <ManageModal open={manageOpen} onClose={() => setManageOpen(false)} />
      <ImportRequestsModal open={importOpen} onClose={() => setImportOpen(false)} />
    </div>
  )
}
