import { useState } from 'react'
import { iconUrl } from '../icons'

function initials(name: string): string {
  return name
    .split(' ')
    .map((w) => w[0])
    .join('')
    .slice(0, 3)
}

/** A single building/material icon, with initials-fallback if the icon key has no bundled image. */
export function IconImg({ icon, name }: { icon?: string | null; name: string }): React.JSX.Element {
  const [failed, setFailed] = useState(false)
  const url = icon ? iconUrl(icon) : null

  return (
    <div className="icon-wrap">
      {url && !failed ? (
        <img src={url} alt={name} draggable={false} onError={() => setFailed(true)} />
      ) : (
        <div className="fallback">{initials(name)}</div>
      )}
    </div>
  )
}

/** Split-tile icon for variant buildings (e.g. Smelter): building icon on the left, chosen material/type icon on the right. */
export function SplitIconImg({
  leftIcon,
  leftName,
  rightIcon,
  rightName
}: {
  leftIcon?: string | null
  leftName: string
  rightIcon?: string | null
  rightName: string
}): React.JSX.Element {
  return (
    <div className="split-icon-wrap">
      <div className="split-half">
        <IconImg icon={leftIcon} name={leftName} />
      </div>
      <div className="split-half">
        <IconImg icon={rightIcon} name={rightName} />
      </div>
    </div>
  )
}
