import { useState } from 'react'
import { useBasePlannerStore } from '../store'
import PromptDialog from '../../../components/PromptDialog'
import { alertDialog, confirmDialog } from '../../../lib/nativeDialogs'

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

type PromptAction = 'new' | 'duplicate' | 'rename'

export default function LayoutBar(): React.JSX.Element {
  const layouts = useBasePlannerStore((s) => s.layoutsState.layouts)
  const activeLayoutId = useBasePlannerStore((s) => s.layoutsState.activeLayoutId)
  const switchLayout = useBasePlannerStore((s) => s.switchLayout)
  const newLayout = useBasePlannerStore((s) => s.newLayout)
  const duplicateLayout = useBasePlannerStore((s) => s.duplicateLayout)
  const renameLayout = useBasePlannerStore((s) => s.renameLayout)
  const deleteLayout = useBasePlannerStore((s) => s.deleteLayout)
  const toggleActive = useBasePlannerStore((s) => s.toggleActive)
  const [reorderOpen, setReorderOpen] = useState(false)
  const [promptAction, setPromptAction] = useState<PromptAction | null>(null)

  const current = layouts.find((l) => l.id === activeLayoutId)

  function handlePromptSubmit(name: string): void {
    if (promptAction === 'new') newLayout(name)
    else if (promptAction === 'duplicate') duplicateLayout(name)
    else if (promptAction === 'rename') renameLayout(name)
    setPromptAction(null)
  }
  async function handleDelete(): Promise<void> {
    if (layouts.length <= 1) {
      await alertDialog("At least one layout has to stick around — use Clear All instead if you want to empty it out.")
      return
    }
    if (!current) return
    if (await confirmDialog(`Delete layout "${current.name}"? This can't be undone.`)) deleteLayout()
  }

  function cycleLayout(direction: 1 | -1): void {
    const idx = layouts.findIndex((l) => l.id === activeLayoutId)
    if (idx === -1 || layouts.length === 0) return
    const nextIdx = (idx + direction + layouts.length) % layouts.length
    switchLayout(layouts[nextIdx].id)
  }

  return (
    <div className="layout-bar">
      <div className="select-stepper">
        <button type="button" title="Previous layout" aria-label="Previous layout" onClick={() => cycleLayout(-1)} disabled={layouts.length <= 1}>
          ▲
        </button>
        <button type="button" title="Next layout" aria-label="Next layout" onClick={() => cycleLayout(1)} disabled={layouts.length <= 1}>
          ▼
        </button>
      </div>
      <select value={activeLayoutId} onChange={(e) => switchLayout(e.target.value)} aria-label="Active layout">
        {layouts.map((l) => (
          <option key={l.id} value={l.id}>
            {l.active ? '★ ' : ''}
            {l.name}
          </option>
        ))}
      </select>
      <button
        type="button"
        className={`layout-active-toggle${current?.active ? ' active' : ''}`}
        title="Mark this layout as an actually-built base — feeds the Crafting Calculator's 'Sync from active bases' machine-count sync"
        aria-pressed={!!current?.active}
        onClick={() => current && toggleActive(current.id)}
      >
        Active base
      </button>
      <button type="button" onClick={() => setPromptAction('new')}>
        + New
      </button>
      <button type="button" onClick={() => setPromptAction('duplicate')}>
        Duplicate
      </button>
      <button type="button" onClick={() => setPromptAction('rename')}>
        Rename
      </button>
      <button type="button" onClick={handleDelete}>
        Delete
      </button>
      <button type="button" onClick={() => setReorderOpen(true)}>
        Reorder
      </button>
      {reorderOpen && <ReorderModal onClose={() => setReorderOpen(false)} />}

      {promptAction === 'new' && (
        <PromptDialog
          title="New layout"
          confirmLabel="Create"
          defaultValue={`Layout ${layouts.length + 1}`}
          onSubmit={handlePromptSubmit}
          onCancel={() => setPromptAction(null)}
        />
      )}
      {promptAction === 'duplicate' && current && (
        <PromptDialog
          title="Duplicate layout"
          confirmLabel="Duplicate"
          defaultValue={`${current.name} copy`}
          onSubmit={handlePromptSubmit}
          onCancel={() => setPromptAction(null)}
        />
      )}
      {promptAction === 'rename' && current && (
        <PromptDialog
          title="Rename layout"
          confirmLabel="Rename"
          defaultValue={current.name}
          onSubmit={handlePromptSubmit}
          onCancel={() => setPromptAction(null)}
        />
      )}
    </div>
  )
}
