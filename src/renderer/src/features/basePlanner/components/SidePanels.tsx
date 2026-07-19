import { useMemo, useState } from 'react'
import { BMAP } from '../data'
import { computeSummary } from '../layoutLogic'
import type { LayoutData } from '../types'

export function SummaryPanel({ layout }: { layout: LayoutData }): React.JSX.Element {
  const summary = useMemo(() => computeSummary(layout), [layout])

  return (
    <div className="summary-panel">
      <div className="panel-toggle panel-toggle--static">
        <div className="panel-toggle-main">
          <span>Summary</span>
        </div>
        <div className="panel-toggle-stats">
          <span className={summary.powerUsed <= summary.powerAvail ? 'pos' : 'neg'}>
            Power {summary.powerUsed}/{summary.powerAvail} ({summary.netPower >= 0 ? '+' : ''}
            {summary.netPower})
          </span>
          <span className={summary.fpUsed <= summary.fpAvail ? 'pos' : 'neg'}>
            Footprint {summary.fpUsed}/{summary.fpAvail} ({summary.netFootprint >= 0 ? '+' : ''}
            {summary.netFootprint})
          </span>
        </div>
      </div>
    </div>
  )
}

export function MaterialsPanel({ layout }: { layout: LayoutData }): React.JSX.Element {
  const [collapsed, setCollapsed] = useState(false)
  const summary = useMemo(() => computeSummary(layout), [layout])
  const matEntries = Object.entries(summary.materials).sort((a, b) => b[1] - a[1])

  return (
    <div className={`materials-panel${collapsed ? ' collapsed' : ''}`}>
      <div className="panel-toggle" onClick={() => setCollapsed((c) => !c)}>
        <div className="panel-toggle-main">
          <span className="chevron">{collapsed ? '▸' : '▾'}</span>
          <span>Materials required</span>
        </div>
      </div>
      {!collapsed && (
        <div className="panel-body">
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

export function PowerBreakdownPanel({ layout }: { layout: LayoutData }): React.JSX.Element {
  const [collapsed, setCollapsed] = useState(true)
  const summary = useMemo(() => computeSummary(layout), [layout])
  const entries = Object.entries(summary.powerByType)
    .filter(([, pw]) => pw !== 0)
    .map(([key, pw]) => [BMAP[key]?.name || key, pw] as [string, number])
    .sort((a, b) => (a[1] < 0 ? 0 : 1) - (b[1] < 0 ? 0 : 1) || a[0].localeCompare(b[0]))

  return (
    <div className={`power-panel${collapsed ? ' collapsed' : ''}`}>
      <div className="panel-toggle" onClick={() => setCollapsed((c) => !c)}>
        <div className="panel-toggle-main">
          <span className="chevron">{collapsed ? '▸' : '▾'}</span>
          <span>Power breakdown</span>
        </div>
      </div>
      {!collapsed && (
        <div className="panel-body">
          {entries.length === 0 ? (
            <div className="row">
              <span>—</span>
              <span>place buildings to see power usage</span>
            </div>
          ) : (
            <>
              {entries.map(([name, pw]) => (
                <div className="row" key={name}>
                  <span>{name}</span>
                  <span className={pw < 0 ? 'gen' : 'use'}>{pw < 0 ? `+${-pw}` : `-${pw}`}</span>
                </div>
              ))}
              <div className="row total">
                <span>Net power</span>
                <span className={summary.netPower >= 0 ? 'gen' : 'use'}>
                  {summary.netPower >= 0 ? '+' : ''}
                  {summary.netPower}
                </span>
              </div>
            </>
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
    .sort((a, b) => a[0].localeCompare(b[0]))
  const total = entries.reduce((sum, [, q]) => sum + q, 0)

  return (
    <div className={`counts-panel${collapsed ? ' collapsed' : ''}`}>
      <div className="panel-toggle" onClick={() => setCollapsed((c) => !c)}>
        <div className="panel-toggle-main">
          <span className="chevron">{collapsed ? '▸' : '▾'}</span>
          <span>Building counts</span>
        </div>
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
