import { useState } from 'react'
import { useBasePlannerStore } from '../store'

function ReorderModal({ onClose }: { onClose: () => void }): React.JSX.Element {
  const layouts = useBasePlannerStore((s) => s.layoutsState.layouts)
  const activeLayoutId = useBasePlannerStore((s) => s.layoutsState.activeLayoutId)
  const moveLayoutOrder = useBasePlannerStore((s) => s.moveLayoutOrder)
  const [draggingIdx, setDraggingIdx] = useState<number | null>(null)

  return (
    <div
      id="reorderModal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="reorder-panel">
        <div className="reorder-header">
          <span>Reorder layouts</span>
          <button type="button" onClick={onClose}>
            ✕
          </button>
        </div>
        <div id="reorderList">
          {layouts.map((l, idx) => (
            <div
              key={l.id}
              className={`reorder-row${l.id === activeLayoutId ? ' active' : ''}${draggingIdx === idx ? ' dragging' : ''}`}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData('text/plain', String(idx))
                e.dataTransfer.effectAllowed = 'move'
                setDraggingIdx(idx)
              }}
              onDragEnd={() => setDraggingIdx(null)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault()
                const from = parseInt(e.dataTransfer.getData('text/plain'), 10)
                if (!Number.isNaN(from)) moveLayoutOrder(from, idx)
                setDraggingIdx(null)
              }}
            >
              <span className="nm">{l.name}</span>
              <div className="reorder-btns">
                <button type="button" title="Move up" disabled={idx === 0} onClick={() => moveLayoutOrder(idx, idx - 1)}>
                  ▲
                </button>
                <button
                  type="button"
                  title="Move down"
                  disabled={idx === layouts.length - 1}
                  onClick={() => moveLayoutOrder(idx, idx + 1)}
                >
                  ▼
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

export default function LayoutBar(): React.JSX.Element {
  const layouts = useBasePlannerStore((s) => s.layoutsState.layouts)
  const activeLayoutId = useBasePlannerStore((s) => s.layoutsState.activeLayoutId)
  const switchLayout = useBasePlannerStore((s) => s.switchLayout)
  const newLayout = useBasePlannerStore((s) => s.newLayout)
  const duplicateLayout = useBasePlannerStore((s) => s.duplicateLayout)
  const renameLayout = useBasePlannerStore((s) => s.renameLayout)
  const deleteLayout = useBasePlannerStore((s) => s.deleteLayout)
  const [reorderOpen, setReorderOpen] = useState(false)

  const current = layouts.find((l) => l.id === activeLayoutId)

  function handleNew(): void {
    const name = window.prompt('Name for new layout:', `Layout ${layouts.length + 1}`)
    if (name === null) return
    newLayout(name.trim() || `Layout ${layouts.length + 1}`)
  }
  function handleDuplicate(): void {
    if (!current) return
    const name = window.prompt('Name for duplicated layout:', `${current.name} copy`)
    if (name === null) return
    duplicateLayout(name.trim() || `${current.name} copy`)
  }
  function handleRename(): void {
    if (!current) return
    const name = window.prompt('Rename layout:', current.name)
    if (name === null || !name.trim()) return
    renameLayout(name.trim())
  }
  function handleDelete(): void {
    if (layouts.length <= 1) {
      window.alert("At least one layout has to stick around — use Clear All instead if you want to empty it out.")
      return
    }
    if (!current) return
    if (window.confirm(`Delete layout "${current.name}"? This can't be undone.`)) deleteLayout()
  }

  return (
    <div className="layout-bar">
      <select value={activeLayoutId} onChange={(e) => switchLayout(e.target.value)} aria-label="Active layout">
        {layouts.map((l) => (
          <option key={l.id} value={l.id}>
            {l.name}
          </option>
        ))}
      </select>
      <button type="button" onClick={handleNew}>
        + New
      </button>
      <button type="button" onClick={handleDuplicate}>
        Duplicate
      </button>
      <button type="button" onClick={handleRename}>
        Rename
      </button>
      <button type="button" onClick={handleDelete}>
        Delete
      </button>
      <button type="button" onClick={() => setReorderOpen(true)}>
        Reorder
      </button>
      {reorderOpen && <ReorderModal onClose={() => setReorderOpen(false)} />}
    </div>
  )
}
