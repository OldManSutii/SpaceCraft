import { useMemo } from 'react'
import { useShipPlannerStore } from '../store'
import { computeHullTotals } from '../shipLogic'
import { useSendToCraftingPlan } from '../handoff'
import { fmt } from '../../craftingCalculator/format'

export default function HullTotalsPanel(): React.JSX.Element {
  const activeBuild = useShipPlannerStore((s) => s.activeBuild())
  const sendToCraftingPlan = useSendToCraftingPlan()

  const totals = useMemo(() => computeHullTotals(activeBuild.pieces), [activeBuild.pieces])

  if (totals.totalPieceCount === 0) {
    return <div className="plan-empty">No hull pieces added yet — set a quantity on any piece below to start budgeting a build.</div>
  }

  return (
    <div className="hull-totals">
      <div className="hull-totals-grid">
        <div className="hull-stat">
          <span className="hull-stat-label">SP</span>
          <span className="hull-stat-value">{fmt(totals.sp)}</span>
        </div>
        <div className="hull-stat">
          <span className="hull-stat-label">Frame</span>
          <span className="hull-stat-value">{fmt(totals.frame)}</span>
        </div>
        <div className="hull-stat">
          <span className="hull-stat-label">Weight</span>
          <span className="hull-stat-value">{fmt(totals.weight)}</span>
        </div>
        <div className="hull-stat">
          <span className="hull-stat-label">Hull</span>
          <span className="hull-stat-value">{fmt(totals.hull)}</span>
        </div>
        <div className="hull-stat">
          <span className="hull-stat-label">Heat Cap</span>
          <span className="hull-stat-value">{fmt(totals.heatCap)}</span>
        </div>
        <div className="hull-stat">
          <span className="hull-stat-label">Heat Cond.</span>
          <span className="hull-stat-value">{fmt(totals.heatCond)}</span>
        </div>
        <div className="hull-stat">
          <span className="hull-stat-label">Deco</span>
          <span className="hull-stat-value">{fmt(totals.deco)}</span>
        </div>
        <div className="hull-stat">
          <span className="hull-stat-label">Pieces</span>
          <span className="hull-stat-value">{fmt(totals.totalPieceCount)}</span>
        </div>
      </div>

      {totals.statsPendingPieceCount > 0 && (
        <div className="hull-pending-note">
          {totals.statsPendingPieceCount} of {totals.totalPieceCount} placed pieces have no stat data yet — the totals above don't include their
          contribution (their build cost below still does).
        </div>
      )}

      <div className="plan-section-label">Build cost</div>
      <div className="hull-cost-row">
        <span>
          ₵{fmt(totals.totalCraftValue)} value · {fmt(totals.totalCraftWeight)} SU
        </span>
        <button type="button" className="btn" onClick={sendToCraftingPlan}>
          Send materials to Crafting Plan
        </button>
      </div>
      <div className="hull-materials-list">
        {Object.entries(totals.materialsNeeded).map(([name, qty]) => (
          <div className="hull-materials-row" key={name}>
            <span>{name}</span>
            <span>{fmt(qty)}×</span>
          </div>
        ))}
      </div>
    </div>
  )
}
