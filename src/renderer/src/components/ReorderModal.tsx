import { useState } from 'react'
import { useEscapeKey } from '../lib/useEscapeKey'

export interface ReorderItem {
  id: string
  /** Row label. A string rather than a node so every registry's rows read the same. */
  name: string
}

/**
 * Drag-or-arrows reorder list, shared by every registry that has an order:
 * base layouts, ship builds and crafting plans.
 *
 * It started as one copy per feature. That is how the Ship Planner's version
 * shipped completely unstyled — the chrome lived in `basePlanner.css` scoped
 * to `.base-planner-view`, so the markup matched and nothing else did. The
 * styles now sit unscoped in theme.css alongside this component, which is the
 * only thing that makes three call sites genuinely identical rather than
 * merely similar.
 */
export default function ReorderModal({
  title,
  items,
  activeId,
  onMove,
  onClose
}: {
  title: string
  items: ReorderItem[]
  activeId?: string
  onMove: (from: number, to: number) => void
  onClose: () => void
}): React.JSX.Element {
  const [draggingIdx, setDraggingIdx] = useState<number | null>(null)
  useEscapeKey(onClose)

  return (
    <div
      className="reorder-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="reorder-panel">
        <div className="reorder-header">
          <span>{title}</span>
          <button type="button" aria-label="Close" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="reorder-list">
          {items.map((item, idx) => (
            <div
              key={item.id}
              className={`reorder-row${item.id === activeId ? ' active' : ''}${draggingIdx === idx ? ' dragging' : ''}`}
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
                if (!Number.isNaN(from)) onMove(from, idx)
                setDraggingIdx(null)
              }}
            >
              <span className="nm">{item.name}</span>
              <div className="reorder-btns">
                <button type="button" title="Move up" disabled={idx === 0} onClick={() => onMove(idx, idx - 1)}>
                  ▲
                </button>
                <button
                  type="button"
                  title="Move down"
                  disabled={idx === items.length - 1}
                  onClick={() => onMove(idx, idx + 1)}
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
