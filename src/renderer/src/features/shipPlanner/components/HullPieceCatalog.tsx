import { useMemo } from 'react'
import { HULL_FRAMES } from '../data'
import { useShipPlannerStore } from '../store'
import type { HullFrameDef } from '../types'

export default function HullPieceCatalog(): React.JSX.Element {
  const activeBuild = useShipPlannerStore((s) => s.activeBuild())
  const setPieceQty = useShipPlannerStore((s) => s.setPieceQty)

  const byMaterial = useMemo(() => {
    const groups: Record<string, HullFrameDef[]> = {}
    HULL_FRAMES.forEach((f) => {
      ;(groups[f.material] = groups[f.material] || []).push(f)
    })
    return groups
  }, [])

  return (
    <div className="hull-catalog">
      {Object.entries(byMaterial).map(([material, frames]) => (
        <div className="hull-material-group" key={material}>
          <div className="plan-section-label">{material}</div>
          <div className="hull-frame-table">
            {frames.map((frame) => (
              <div className="hull-frame-row" key={frame.key}>
                <span className="hull-frame-variant">
                  {frame.variant}
                  {!frame.stats && (
                    <span className="hull-frame-badge" title="No stat data sourced yet for this piece — it's still a real craftable item, just not included in the totals below">
                      Stats pending
                    </span>
                  )}
                </span>
                {frame.stats ? (
                  <span className="hull-frame-stats">
                    SP {frame.stats.sp} · Frame {frame.stats.frame} · Wt {frame.stats.weight} · Hull {frame.stats.hull} · Heat {frame.stats.heatCap}/{frame.stats.heatCond} · Deco {frame.stats.deco}
                  </span>
                ) : (
                  <span className="hull-frame-stats hull-frame-stats--pending">—</span>
                )}
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={activeBuild.pieces[frame.key] ?? 0}
                  aria-label={`Quantity of ${frame.itemName}`}
                  onChange={(e) => {
                    const v = parseInt(e.target.value, 10)
                    setPieceQty(frame.key, Number.isNaN(v) || v < 0 ? 0 : v)
                  }}
                />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}
