import { forwardRef } from 'react'
import { useCorpRequestsStore, useAllRequests, resolveLocations } from '../store'
import type { LocationDef } from '../types'
import RequestCard from './RequestCard'
import RepeatableCard from './RepeatableCard'

function matchesSearch(title: string, itemNames: string[], query: string): boolean {
  if (!query) return true
  const q = query.toLowerCase()
  return title.toLowerCase().includes(q) || itemNames.some((n) => n.toLowerCase().includes(q))
}

const LocationSection = forwardRef<HTMLDivElement, { location: LocationDef; searchQuery: string }>(
  ({ location, searchQuery }, ref) => {
    const requests = useAllRequests()
    const activeMap = useCorpRequestsStore((s) => s.state.active)
    const locationMap = useCorpRequestsStore((s) => s.state.location)
    const toggleUiCollapsed = useCorpRequestsStore((s) => s.toggleUiCollapsed)
    const collapsed = useCorpRequestsStore((s) => !!s.state.uiCollapsed[location.id])

    const isActive = (reqId: string): boolean => !!activeMap[reqId]
    const getLocations = (reqId: string): string[] => resolveLocations(locationMap, requests, reqId)

    const weeklyRequests = requests.filter(
      (r) => isActive(r.id) && !r.repeatable && getLocations(r.id).includes(location.id)
    )
    const repeatableRequests = requests.filter(
      (r) => isActive(r.id) && r.repeatable && getLocations(r.id).includes(location.id)
    )

    const searching = searchQuery.length > 0
    const weeklyVisible = weeklyRequests.filter((r) =>
      matchesSearch(
        r.title,
        r.items.map((i) => i.name),
        searchQuery
      )
    )
    const repeatableVisible = repeatableRequests.filter((r) =>
      matchesSearch(
        r.title,
        r.items.map((i) => i.name),
        searchQuery
      )
    )
    const anyMatch = weeklyVisible.length > 0 || repeatableVisible.length > 0
    const forceOpen = searching && anyMatch

    const activeCount = requests.filter((r) => getLocations(r.id).includes(location.id) && isActive(r.id)).length

    return (
      <div
        ref={ref}
        className={`location-section${collapsed ? ' collapsed' : ''}${forceOpen ? ' search-open' : ''}`}
      >
        <div className="location-header">
          <button className="location-collapse-btn" type="button" onClick={() => toggleUiCollapsed(location.id)}>
            <span className="location-chevron">▾</span>
            <span className="location-title">{location.label}</span>
          </button>
          <div className="location-header-right">
            <span className="location-summary">{activeCount} active</span>
            <button
              className="location-top-btn"
              type="button"
              onClick={(e) => e.currentTarget.closest('.app-content')?.scrollTo({ top: 0, behavior: 'smooth' })}
            >
              ↑ Top
            </button>
          </div>
        </div>
        <div className="location-body">
          <div className="columns">
            <div className="column">
              <div className="column-header">
                <span>Weekly Requests</span>
                <span className="column-count">{weeklyRequests.length} active</span>
              </div>
              <div>
                {weeklyRequests.length === 0 ? (
                  <div className="empty-state">
                    No active weekly requests here.
                    <br />
                    Open <strong>Manage requests</strong> above to turn one on.
                  </div>
                ) : (
                  weeklyRequests.map((req) => (
                    <div key={req.id} style={{ display: weeklyVisible.includes(req) ? undefined : 'none' }}>
                      <RequestCard req={req} locationId={location.id} />
                    </div>
                  ))
                )}
              </div>
            </div>
            <div className="column">
              <div className="column-header">
                <span>Repeatable Requests</span>
                <span className="column-count">{repeatableRequests.length} active</span>
              </div>
              <div>
                {repeatableRequests.length === 0 ? (
                  <div className="empty-state">
                    No active repeatable requests here.
                    <br />
                    Open <strong>Manage requests</strong> above to turn one on.
                  </div>
                ) : (
                  repeatableRequests.map((req) => (
                    <div key={req.id} style={{ display: repeatableVisible.includes(req) ? undefined : 'none' }}>
                      <RepeatableCard req={req} locationId={location.id} />
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    )
  }
)
LocationSection.displayName = 'LocationSection'

export default LocationSection
