import { useMemo, useState } from 'react'
import { BMAP } from '../data'
import { computeSummary } from '../layoutLogic'
import type { LayoutData } from '../types'

export function SummaryPanel({ layout }: { layout: LayoutData }): React.JSX.Element {
  const [collapsed, setCollapsed] = useState(false)
  const summary = useMemo(() => computeSummary(layout), [layout])
  const matEntries = Object.entries(summary.materials).sort((a, b) => b[1] - a[1])

  return (
    <div className={`summary-panel${collapsed ? ' collapsed' : ''}`}>
      <div className="panel-toggle" onClick={() => setCollapsed((c) => !c)}>
        <div className="panel-toggle-main">
          <span className="chevron">{collapsed ? '▸' : '▾'}</span>
          <span>Summary</span>
        </div>
        <div className="panel-toggle-stats">
          <span className={summary.powerUsed <= summary.powerAvail ? 'pos' : 'neg'}>
            Power {summary.powerUsed}/{summary.powerAvail}
          </span>
          <span className={summary.fpUsed <= summary.fpAvail ? 'pos' : 'neg'}>
            Footprint {summary.fpUsed}/{summary.fpAvail}
          </span>
        </div>
      </div>
      {!collapsed && (
        <div className="panel-body">
          <div className="row">
            <span>Net power balance</span>
            <span>
              {summary.netPower >= 0 ? '+' : ''}
              {summary.netPower}
            </span>
          </div>
          <div className="row">
            <span>Net footprint balance</span>
            <span>
              {summary.netFootprint >= 0 ? '+' : ''}
              {summary.netFootprint}
            </span>
          </div>
          <h4>Materials required</h4>
          {matEntries.length === 0 ? (
            <div className="row">
              <span>—</span>
              <span>place buildings to see totals</span>
            </div>
          ) : (
            matEntries.map(([m, v]) => (
              <div className="row" key={m}>
                <span>{m}</span>
                <span>{v}</span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  )
}

export function CountsPanel({ layout }: { layout: LayoutData }): React.JSX.Element {
  const [collapsed, setCollapsed] = useState(true)
  const summary = useMemo(() => computeSummary(layout), [layout])
  const entries = Object.entries(summary.counts)
    .filter(([, q]) => q > 0)
    .map(([key, q]) => [BMAP[key]?.name || key, q] as [string, number])
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  const total = entries.reduce((sum, [, q]) => sum + q, 0)

  return (
    <div className={`counts-panel${collapsed ? ' collapsed' : ''}`}>
      <div className="panel-toggle" onClick={() => setCollapsed((c) => !c)}>
        <span className="chevron">{collapsed ? '▸' : '▾'}</span>
        <span>Building counts</span>
      </div>
      {!collapsed && (
        <div className="panel-body">
          {entries.length === 0 ? (
            <div className="row">
              <span>—</span>
              <span>place buildings to see counts</span>
            </div>
          ) : (
            <>
              {entries.map(([name, q]) => (
                <div className="row" key={name}>
                  <span>{name}</span>
                  <span>{q}</span>
                </div>
              ))}
              <div className="row total">
                <span>Total buildings</span>
                <span>{total}</span>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}
