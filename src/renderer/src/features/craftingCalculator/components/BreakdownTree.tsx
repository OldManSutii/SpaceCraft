import { fmt } from '../format'
import { useCraftingPlansStore } from '../store'
import type { BreakdownNode } from '../types'
import JumpableName from './JumpableName'

function BreakdownNodeView({
  node,
  depth,
  onJump
}: {
  node: BreakdownNode
  depth: number
  onJump: (name: string) => void
}): React.JSX.Element {
  const setCraftOverride = useCraftingPlansStore((s) => s.setCraftOverride)

  let statusEl: React.JSX.Element
  let craftToggleEl: React.JSX.Element | null = null

  if (node.recipe) {
    statusEl = <span className="bd-status craft">craft</span>
    craftToggleEl = (
      <label className="bd-craft-toggle">
        <input type="checkbox" checked onChange={(e) => setCraftOverride(node.name, e.target.checked)} />
        <span>break down</span>
      </label>
    )
  } else if (node.acquireOnly) {
    statusEl = <span className="bd-status acquire">acquire {fmt(node.qtyToCraft ?? 0)}×</span>
    craftToggleEl = (
      <label className="bd-craft-toggle">
        <input type="checkbox" checked={false} onChange={(e) => setCraftOverride(node.name, e.target.checked)} />
        <span>break down</span>
      </label>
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
        <span className="bd-need">need {fmt(node.qtyNeeded)}×</span>
        {statusEl}
        {craftToggleEl}
      </div>
      {node.children.length > 0 && (
        <div className="bd-children">
          {node.children.map((c, i) => (
            <BreakdownNodeView key={`${c.name}-${i}`} node={c} depth={depth + 1} onJump={onJump} />
          ))}
        </div>
      )}
    </div>
  )
}

export default function BreakdownTree({
  trees,
  breakdownItemNames,
  onJump
}: {
  trees: BreakdownNode[]
  breakdownItemNames: string[]
  onJump: (name: string) => void
}): React.JSX.Element | null {
  if (breakdownItemNames.length === 0) return null
  return (
    <details className="bd-panel" open>
      <summary className="bd-panel-title">Full breakdown — combined for {breakdownItemNames.join(', ')}</summary>
      {trees.length ? (
        trees.map((t, i) => <BreakdownNodeView key={`${t.name}-${i}`} node={t} depth={1} onJump={onJump} />)
      ) : (
        <div className="plan-empty">No craftable inputs to break down.</div>
      )}
    </details>
  )
}
