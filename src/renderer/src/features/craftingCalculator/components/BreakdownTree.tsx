import { fmt } from '../format'
import { useCraftingPlansStore } from '../store'
import type { BreakdownNode } from '../types'
import JumpableName from './JumpableName'

function BreakdownNodeView({
  node,
  depth,
  onJump,
  flaggedNames,
  forcedBreakdownNames
}: {
  node: BreakdownNode
  depth: number
  onJump: (name: string) => void
  flaggedNames: Set<string>
  forcedBreakdownNames: Set<string>
}): React.JSX.Element {
  const setCraftOverride = useCraftingPlansStore((s) => s.setCraftOverride)
  const toggleBreakdown = useCraftingPlansStore((s) => s.toggleBreakdown)
  // A flagged item's own recursion here is governed by breakdownEnabled, not craftOverride (see
  // planSummary's ctxForTree doc comment) -- writing through setCraftOverride for one would silently
  // do nothing, since buildCraftsRequired never reads craftOverride for a flagged name.
  const isFlagged = flaggedNames.has(node.name)
  const isForced = forcedBreakdownNames.has(node.name)

  function handleToggle(nextChecked: boolean): void {
    if (isFlagged) toggleBreakdown(node.name)
    else setCraftOverride(node.name, nextChecked)
  }

  let statusEl: React.JSX.Element
  let craftToggleEl: React.JSX.Element | null = null

  if (node.recipe) {
    statusEl = <span className="bd-status craft">craft</span>
    craftToggleEl = (
      <button
        type="button"
        className="bd-craft-toggle active"
        disabled={isForced}
        title={
          isForced
            ? "Covered by stock on its own, but still needed elsewhere in the plan — can't stop breaking this down until that's resolved"
            : 'Stop breaking this down and acquire it directly instead'
        }
        onClick={() => handleToggle(false)}
      >
        break down
      </button>
    )
  } else if (node.acquireOnly) {
    statusEl = <span className="bd-status acquire">acquire {fmt(node.qtyToCraft ?? 0)}×</span>
    craftToggleEl = (
      <button type="button" className="bd-craft-toggle" title="Break this down into its own recipe instead of acquiring it directly" onClick={() => handleToggle(true)}>
        break down
      </button>
    )
  } else {
    const qtyToCraft = node.qtyToCraft ?? 0
    statusEl =
      qtyToCraft <= 0 ? (
        <span className="bd-status covered">covered by stock</span>
      ) : (
        <span className="bd-status acquire">acquire {fmt(qtyToCraft)}×</span>
      )
  }

  return (
    <div className="bd-node" style={{ marginLeft: (depth - 1) * 20 }}>
      <div className="bd-node-row">
        <span className="bd-name">
          <JumpableName name={node.name} onJump={onJump} />
        </span>
        {statusEl}
        {craftToggleEl}
      </div>
      {node.children.length > 0 && (
        <div className="bd-children">
          {node.children.map((c, i) => (
            <BreakdownNodeView key={`${c.name}-${i}`} node={c} depth={depth + 1} onJump={onJump} flaggedNames={flaggedNames} forcedBreakdownNames={forcedBreakdownNames} />
          ))}
        </div>
      )}
    </div>
  )
}

export default function BreakdownTree({
  trees,
  breakdownItemNames,
  flaggedNames,
  forcedBreakdownNames,
  onJump
}: {
  trees: BreakdownNode[]
  breakdownItemNames: string[]
  flaggedNames: Set<string>
  forcedBreakdownNames: Set<string>
  onJump: (name: string) => void
}): React.JSX.Element | null {
  if (breakdownItemNames.length === 0) return null
  return (
    <details className="bd-panel" open>
      <summary className="bd-panel-title">Full breakdown — combined for {breakdownItemNames.join(', ')}</summary>
      {trees.length ? (
        trees.map((t, i) => (
          <BreakdownNodeView key={`${t.name}-${i}`} node={t} depth={1} onJump={onJump} flaggedNames={flaggedNames} forcedBreakdownNames={forcedBreakdownNames} />
        ))
      ) : (
        <div className="plan-empty">No craftable inputs to break down.</div>
      )}
    </details>
  )
}
