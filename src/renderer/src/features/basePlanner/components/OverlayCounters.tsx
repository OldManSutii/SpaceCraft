import { BUILDINGS } from '../data'
import { useBasePlannerStore } from '../store'
import { IconImg } from './IconImg'

export default function OverlayCounters(): React.JSX.Element {
  const overlayCounts = useBasePlannerStore((s) => s.activeLayout().overlayCounts)
  const changeOverlayCount = useBasePlannerStore((s) => s.changeOverlayCount)
  const items = BUILDINGS.filter((b) => b.overlay)

  return (
    <div id="overlayCounters">
      {items.map((b) => (
        <div className="counter-item" key={b.key}>
          <div className="ic">
            <IconImg icon={b.icon} name={b.name} />
          </div>
          <div className="meta">
            <div className="nm">{b.name}</div>
          </div>
          <div className="stats">
            <div className={`pw${b.power < 0 ? ' gen' : b.power > 0 ? ' use' : ''}`}>
              {b.power === 0 ? ' ' : b.power < 0 ? `⚡+${-b.power}` : `⚡-${b.power}`}
            </div>
            <div className={`fp${b.footprint < 0 ? ' gen' : b.footprint > 0 ? ' use' : ''}`}>
              {b.footprint === 0 ? '' : b.footprint < 0 ? `▦+${-b.footprint}` : `▦-${b.footprint}`}
            </div>
          </div>
          <div className="stepper">
            <button type="button" onClick={() => changeOverlayCount(b.key, -1)}>
              −
            </button>
            <span className="count">{overlayCounts[b.key] || 0}</span>
            <button type="button" onClick={() => changeOverlayCount(b.key, 1)}>
              +
            </button>
          </div>
        </div>
      ))}
    </div>
  )
}
