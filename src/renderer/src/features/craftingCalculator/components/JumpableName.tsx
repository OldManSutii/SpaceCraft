import { ITEMS } from '../data'

/** An item name that, if craftable, is clickable to reveal + scroll to its card. */
export default function JumpableName({ name, onJump }: { name: string; onJump: (name: string) => void }): React.JSX.Element {
  if (!ITEMS[name]) return <>{name}</>
  return (
    <span className="jump-name" role="button" tabIndex={0} onClick={() => onJump(name)}>
      {name}
    </span>
  )
}
