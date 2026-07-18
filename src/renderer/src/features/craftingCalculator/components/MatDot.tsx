import { TIER_COLORS, depthOf } from '../dataAccess'
import { materialDotInfo } from '../planSummary'

/** The bare tier/pending/raw color dot used in the Materials/Byproducts tables (no name or qty). */
export default function MatDot({ name }: { name: string }): React.JSX.Element {
  const { craftable, pending } = materialDotInfo(name)
  let dotClass = 'raw'
  let dotStyle: React.CSSProperties | undefined
  if (craftable) {
    dotClass = ''
    dotStyle = { background: TIER_COLORS[depthOf(name)] }
  } else if (pending) {
    dotClass = 'pending'
  }
  return <span className={`mat-dot ${dotClass}`} style={dotStyle} />
}
