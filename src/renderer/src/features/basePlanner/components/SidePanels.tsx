import { useMemo, useState } from 'react'
import { BMAP } from '../data'
import { computeLayoutInputRates, computeLayoutOutputRates, computeSummary } from '../layoutLogic'
import { fmt } from '../../craftingCalculator/format'
import type { LayoutData } from '../types'

export function SummaryPanel({ layout, bonusFootprint = 0 }: { layout: LayoutData; bonusFootprint?: number }): React.JSX.Element {
  const summary = useMemo(() => computeSummary(layout, bonusFootprint), [layout, bonusFootprint])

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

export function MaterialsPanel({ layout, selectedIds }: { layout: LayoutData; selectedIds?: Set<number> | null }): React.JSX.Element {
  const [collapsed, setCollapsed] = useState(true)
  const hasSelection = !!selectedIds && selectedIds.size > 0
  const summary = useMemo(() => computeSummary(layout, 0, hasSelection ? selectedIds : null), [layout, hasSelection, selectedIds])
  const matEntries = Object.entries(summary.materials).sort((a, b) => a[0].localeCompare(b[0], undefined, { sensitivity: 'base' }))

  return (
    <div className={`materials-panel${collapsed ? ' collapsed' : ''}`}>
      <div className="panel-toggle" onClick={() => setCollapsed((c) => !c)}>
        <div className="panel-toggle-main">
          <span className="chevron">{collapsed ? '▸' : '▾'}</span>
          <span>Materials required</span>
        </div>
        {hasSelection && (
          <div className="panel-toggle-stats">
            <span className="panel-toggle-badge">{selectedIds!.size} selected</span>
          </div>
        )}
      </div>
      {!collapsed && (
        <div className="panel-body">
          {matEntries.length === 0 ? (
            <div className="row">
              <span>—</span>
              <span>{hasSelection ? 'selected buildings need no materials' : 'place buildings to see totals'}</span>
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

export function PowerBreakdownPanel({ layout, selectedIds }: { layout: LayoutData; selectedIds?: Set<number> | null }): React.JSX.Element {
  const [collapsed, setCollapsed] = useState(true)
  const hasSelection = !!selectedIds && selectedIds.size > 0
  const summary = useMemo(() => computeSummary(layout, 0, hasSelection ? selectedIds : null), [layout, hasSelection, selectedIds])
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
        {hasSelection && (
          <div className="panel-toggle-stats">
            <span className="panel-toggle-badge">{selectedIds!.size} selected</span>
          </div>
        )}
      </div>
      {!collapsed && (
        <div className="panel-body">
          {entries.length === 0 ? (
            <div className="row">
              <span>—</span>
              <span>{hasSelection ? 'selected buildings use no power' : 'place buildings to see power usage'}</span>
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

export function CountsPanel({ layout, selectedIds }: { layout: LayoutData; selectedIds?: Set<number> | null }): React.JSX.Element {
  const [collapsed, setCollapsed] = useState(true)
  const hasSelection = !!selectedIds && selectedIds.size > 0
  const summary = useMemo(() => computeSummary(layout, 0, hasSelection ? selectedIds : null), [layout, hasSelection, selectedIds])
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
        {hasSelection && (
          <div className="panel-toggle-stats">
            <span className="panel-toggle-badge">{selectedIds!.size} selected</span>
          </div>
        )}
      </div>
      {!collapsed && (
        <div className="panel-body">
          {entries.length === 0 ? (
            <div className="row">
              <span>—</span>
              <span>{hasSelection ? 'no selected buildings' : 'place buildings to see counts'}</span>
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

/**
 * What this one base consumes and produces per hour, from the recipes its
 * machines are set to.
 *
 * Deliberately per-layout, unlike the Combined Output view which sums every
 * active base: the question this answers is "is *this* base self-consistent"
 * — whether a smelter here is being fed by an extractor here. It reuses the
 * same `computeLayoutOutputRates`/`computeLayoutInputRates` pair that view
 * builds its totals from, so the two can never disagree about one base.
 *
 * Net is shown per material rather than only the two sides, because that is
 * the number a player acts on: a positive net is exportable surplus, a
 * negative one is a shortfall this base has to import.
 */
export function ProductionRatesPanel({ layout, selectedIds }: { layout: LayoutData; selectedIds?: Set<number> | null }): React.JSX.Element {
  const [collapsed, setCollapsed] = useState(true)
  const hasSelection = !!selectedIds && selectedIds.size > 0
  const onlyIds = hasSelection ? selectedIds : null
  const outputs = useMemo(() => computeLayoutOutputRates(layout, onlyIds), [layout, onlyIds])
  const inputs = useMemo(() => computeLayoutInputRates(layout, onlyIds), [layout, onlyIds])

  const rows = useMemo(() => {
    const names = [...new Set([...Object.keys(outputs), ...Object.keys(inputs)])]
    // Positive net (surplus) > neutral (net 0) > negative (shortfall), alphabetical within each group
    // -- grouping by sign is the useful signal here, magnitude within a group isn't.
    const signGroup = (net: number): number => (net > 0 ? 0 : net < 0 ? 2 : 1)
    return names
      .map((name) => {
        const made = outputs[name] || 0
        const used = inputs[name] || 0
        return { name, made, used, net: made - used }
      })
      .sort((a, b) => signGroup(a.net) - signGroup(b.net) || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
  }, [outputs, inputs])

  return (
    <div className={`production-rates-panel${collapsed ? ' collapsed' : ''}`}>
      <div className="panel-toggle" onClick={() => setCollapsed((c) => !c)}>
        <div className="panel-toggle-main">
          <span className="chevron">{collapsed ? '▸' : '▾'}</span>
          <span>Production rates</span>
        </div>
        {hasSelection && (
          <div className="panel-toggle-stats">
            <span className="panel-toggle-badge">{selectedIds!.size} selected</span>
          </div>
        )}
      </div>
      {!collapsed && (
        <div className="panel-body">
          {rows.length === 0 ? (
            <div className="row">
              <span>—</span>
              <span>{hasSelection ? 'no recipes set on selected machines' : "set recipes on this base's machines to see rates"}</span>
            </div>
          ) : (
            <>
              <div className="row rates-head">
                <span>Material</span>
                <span>Made /hr</span>
                <span>Used /hr</span>
                <span>Net /hr</span>
              </div>
              {rows.map((r) => (
                <div className="row rates-row" key={r.name}>
                  <span>{r.name}</span>
                  <span>{r.made ? fmt(r.made) : '—'}</span>
                  <span>{r.used ? fmt(r.used) : '—'}</span>
                  <span className={r.net > 0 ? 'pos' : r.net < 0 ? 'neg' : undefined}>
                    {r.net > 0 ? '+' : ''}
                    {fmt(r.net)}
                  </span>
                </div>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  )
}
