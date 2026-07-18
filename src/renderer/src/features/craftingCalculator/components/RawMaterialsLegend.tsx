import { useMemo } from 'react'
import { RAW_INFO } from '../data'

export default function RawMaterialsLegend(): React.JSX.Element {
  const { pending, raw } = useMemo(() => {
    const entries = Object.entries(RAW_INFO)
    return {
      pending: entries.filter(([, v]) => v.pending).sort(([a], [b]) => a.localeCompare(b)),
      raw: entries.filter(([, v]) => !v.pending).sort(([a], [b]) => a.localeCompare(b))
    }
  }, [])

  return (
    <div className="legend-block">
      {pending.length > 0 && (
        <details className="legend-details">
          <summary className="legend-title">Pending ingots ({pending.length})</summary>
          <div className="legend-items">
            {pending.map(([n, v]) => (
              <span className="legend-chip pending" key={n}>
                {n}
                <span className="sub">
                  ₵{v.value} · {v.weight} SU
                </span>
              </span>
            ))}
          </div>
        </details>
      )}
      <details className="legend-details">
        <summary className="legend-title">Raw materials ({raw.length})</summary>
        <div className="legend-items">
          {raw.map(([n, v]) => (
            <span className="legend-chip" key={n}>
              {n}
              <span className="sub">
                {v.category.split('· ')[1]} · ₵{v.value} · {v.weight} SU
              </span>
            </span>
          ))}
        </div>
      </details>
    </div>
  )
}
