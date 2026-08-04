import { useState } from 'react'
import { useBasePlannerStore } from '../store'
import { computeCombinedSummary, computeLayoutInputRates, computeLayoutOutputRates } from '../layoutLogic'
import { fmt } from '../../craftingCalculator/format'
import { useEscapeKey } from '../../../lib/useEscapeKey'

/**
 * Combined totals across active bases + "feeds into" links between layouts
 * (roadmap Item 2b). Mirrors BlueprintManager/SettingsDialog's overlay/panel
 * chrome rather than introducing new modal styling.
 */
export default function CombinedOutputView({ onClose }: { onClose: () => void }): React.JSX.Element {
  const layouts = useBasePlannerStore((s) => s.layoutsState.layouts)
  const layoutLinks = useBasePlannerStore((s) => s.layoutsState.layoutLinks)
  const addLayoutLink = useBasePlannerStore((s) => s.addLayoutLink)
  const removeLayoutLink = useBasePlannerStore((s) => s.removeLayoutLink)

  const activeLayouts = layouts.filter((l) => l.active)
  const combined = computeCombinedSummary(activeLayouts)

  const [fromId, setFromId] = useState(layouts[0]?.id ?? '')
  const [toId, setToId] = useState(layouts[0]?.id ?? '')
  const [note, setNote] = useState('')

  function layoutName(id: string): string {
    return layouts.find((l) => l.id === id)?.name ?? '(deleted layout)'
  }

  function handleAddLink(): void {
    if (!fromId || !toId) return
    addLayoutLink(fromId, toId, note.trim() || undefined)
    setNote('')
  }

  useEscapeKey(onClose)
  return (
    <div
      className="prompt-dialog-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="prompt-dialog-panel combined-output-panel">
        <div className="prompt-dialog-title">Combined Production Rates & Links</div>

        <details className="combined-output-section combined-collapsible" open>
          <summary className="combined-output-heading">
            Combined output across active bases
            <span className="sub"> — {activeLayouts.length === 0 ? 'none marked active' : activeLayouts.map((l) => l.name).join(', ')}</span>
          </summary>
          {activeLayouts.length === 0 ? (
            <div className="no-results">Mark a layout &quot;Active base&quot; (next to the layout selector) to include it here.</div>
          ) : Object.keys(combined.outputRates).length === 0 ? (
            <div className="no-results">No recipe-designated output across active bases yet.</div>
          ) : (
            <div className="combined-output-grid">
              {Object.entries(combined.outputRates)
                .sort((a, b) => a[0].localeCompare(b[0], undefined, { sensitivity: 'base' }))
                .map(([name, perHour]) => (
                  <div className="row" key={name}>
                    <span>{name}</span>
                    <span>{fmt(perHour)}/hr</span>
                  </div>
                ))}
            </div>
          )}
        </details>

        <details className="combined-output-section combined-collapsible" open>
          <summary className="combined-output-heading">
            Combined input across active bases
            <span className="sub"> — {activeLayouts.length === 0 ? 'none marked active' : activeLayouts.map((l) => l.name).join(', ')}</span>
          </summary>
          {activeLayouts.length === 0 ? (
            <div className="no-results">Mark a layout &quot;Active base&quot; (next to the layout selector) to include it here.</div>
          ) : Object.keys(combined.inputRates).length === 0 ? (
            <div className="no-results">No recipe-designated input across active bases yet.</div>
          ) : (
            <div className="combined-output-grid">
              {Object.entries(combined.inputRates)
                .sort((a, b) => a[0].localeCompare(b[0], undefined, { sensitivity: 'base' }))
                .map(([name, perHour]) => (
                  <div className="row" key={name}>
                    <span>{name}</span>
                    <span>{fmt(perHour)}/hr</span>
                  </div>
                ))}
            </div>
          )}
        </details>

        <div className="combined-output-section">
          <div className="combined-output-heading">Feeds into</div>
          {layoutLinks.length === 0 && <div className="no-results">No links declared yet.</div>}
          {layoutLinks.map((link) => {
            const fromLayout = layouts.find((l) => l.id === link.fromLayoutId)
            const toLayout = layouts.find((l) => l.id === link.toLayoutId)
            const outputRates = fromLayout ? computeLayoutOutputRates(fromLayout.data) : {}
            const inputRates = toLayout ? computeLayoutInputRates(toLayout.data) : {}
            return (
              <div className="layout-link-row" key={link.id}>
                <div className="layout-link-header">
                  <span>
                    <b>{layoutName(link.fromLayoutId)}</b> → <b>{layoutName(link.toLayoutId)}</b>
                    {link.note && <span className="sub"> — {link.note}</span>}
                  </span>
                  <button type="button" className="danger" onClick={() => removeLayoutLink(link.id)}>
                    ✕
                  </button>
                </div>
                <div className="layout-link-compare">
                  <div>
                    <div className="sub">{layoutName(link.fromLayoutId)} produces</div>
                    {Object.keys(outputRates).length === 0 ? (
                      <div className="sub">no recipe-designated output</div>
                    ) : (
                      Object.entries(outputRates)
                        .sort((a, b) => b[1] - a[1])
                        .map(([name, perHour]) => (
                          <div className="row" key={name}>
                            <span>{name}</span>
                            <span>{fmt(perHour)}/hr</span>
                          </div>
                        ))
                    )}
                  </div>
                  <div>
                    <div className="sub">{layoutName(link.toLayoutId)} consumes</div>
                    {Object.keys(inputRates).length === 0 ? (
                      <div className="sub">no recipe-designated input</div>
                    ) : (
                      Object.entries(inputRates)
                        .sort((a, b) => b[1] - a[1])
                        .map(([name, perHour]) => (
                          <div className="row" key={name}>
                            <span>{name}</span>
                            <span>{fmt(perHour)}/hr</span>
                          </div>
                        ))
                    )}
                  </div>
                </div>
              </div>
            )
          })}

          <div className="layout-link-add-row">
            <select value={fromId} onChange={(e) => setFromId(e.target.value)} aria-label="From layout">
              {layouts.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
            <span className="layout-link-arrow">feeds into</span>
            <select value={toId} onChange={(e) => setToId(e.target.value)} aria-label="To layout">
              {layouts.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
            <input type="text" placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
            <button type="button" className="btn" onClick={handleAddLink}>
              Add link
            </button>
          </div>
        </div>

        <div className="prompt-dialog-actions">
          <button type="button" className="prompt-dialog-btn prompt-dialog-btn--primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  )
}
