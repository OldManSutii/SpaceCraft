import { TIER_COLORS } from '../dataAccess'
import { depthOf } from '../dataAccess'
import { materialDotInfo } from '../planSummary'
import { fmt } from '../format'

export default function MatChip({
  name,
  qty,
  disableLink,
  onJump
}: {
  name: string
  qty: number
  disableLink?: boolean
  onJump?: (name: string) => void
}): React.JSX.Element {
  const { craftable, pending } = materialDotInfo(name)
  const linkable = craftable && !disableLink
  let dotStyle: React.CSSProperties | undefined
  let dotClass = 'raw'
  if (craftable) {
    dotClass = ''
    dotStyle = { background: TIER_COLORS[depthOf(name)] }
  } else if (pending) {
    dotClass = 'pending'
  }

  return (
    <div className="mat-chip">
      <div className={`mat-dot ${dotClass}`} style={dotStyle} />
      <span className="mat-qty">{fmt(qty)}×</span>
      {linkable ? (
        <span className="mat-name linkable" title={name} onClick={() => onJump?.(name)}>
          {name}
        </span>
      ) : (
        <span className="mat-name" title={name}>
          {name}
        </span>
      )}
    </div>
  )
}
