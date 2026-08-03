import { useEffect, useRef, useState } from 'react'
import { BMAP } from '../data'
import { fitsInBounds, collides, buildingTooltip } from '../layoutLogic'
import { iconUrl } from '../icons'
import type { LayoutData } from '../types'
import BuildingIcon from './BuildingIcon'

interface DragMove {
  id: number
  grabDx: number
  grabDy: number
  w: number
  h: number
  icon: string
  startX: number
  startY: number
  moved: boolean
}

interface Ghost {
  col: number
  row: number
  w: number
  h: number
  ok: boolean
  icon: string | null
}

export default function GridCanvas({
  layout,
  zoom,
  armedKey,
  armedRot,
  selectedId,
  multiSelectIds,
  onPlace,
  onSelectBuilding,
  onToggleMultiSelect,
  onClearSelection,
  onMoveBuilding,
  gridRef
}: {
  layout: LayoutData
  zoom: number
  armedKey: string | null
  armedRot: boolean
  selectedId: number | null
  multiSelectIds: Set<number>
  onPlace: (col: number, row: number) => void
  onSelectBuilding: (id: number) => void
  onToggleMultiSelect: (id: number) => void
  onClearSelection: () => void
  onMoveBuilding: (id: number, col: number, row: number) => boolean
  gridRef: React.RefObject<HTMLDivElement | null>
}): React.JSX.Element {
  const [ghost, setGhost] = useState<Ghost | null>(null)
  const dragRef = useRef<DragMove | null>(null)
  const armedDef = armedKey ? BMAP[armedKey] : null

  // The ghost preview is only ever updated by mouse movement while a
  // building is armed — disarming (Escape, re-clicking the palette item,
  // placing it, etc.) doesn't itself touch `ghost`, so without this it would
  // sit there stale until the mouse happened to physically leave the grid.
  useEffect(() => {
    if (!armedKey) setGhost(null)
  }, [armedKey])

  // Escape should also cancel an in-progress drag-to-move, matching the
  // legacy tool's behavior — the drag-tracking state lives in dragRef here,
  // not in BasePlannerView, so it needs its own listener rather than relying
  // on the parent's Escape handler.
  useEffect(() => {
    function handleEscape(e: KeyboardEvent): void {
      if (e.key !== 'Escape' || !dragRef.current) return
      dragRef.current = null
      setGhost(null)
    }
    window.addEventListener('keydown', handleEscape)
    return () => window.removeEventListener('keydown', handleEscape)
  }, [])

  function cellFromEvent(e: { clientX: number; clientY: number }): { col: number; row: number } {
    const grid = gridRef.current
    if (!grid) return { col: 0, row: 0 }
    const rect = grid.getBoundingClientRect()
    const x = (e.clientX - rect.left) / zoom
    const y = (e.clientY - rect.top) / zoom
    return { col: Math.floor(x / layout.cell), row: Math.floor(y / layout.cell) }
  }

  function handleGridMouseMove(e: React.MouseEvent): void {
    if (!armedDef) return
    const { col, row } = cellFromEvent(e)
    const w = armedRot ? armedDef.h : armedDef.w
    const h = armedRot ? armedDef.w : armedDef.h
    const ok = fitsInBounds(layout, col, row, w, h) && !collides(layout, col, row, w, h)
    setGhost({ col, row, w, h, ok, icon: armedDef.icon })
  }

  function handleGridClick(e: React.MouseEvent): void {
    if (armedDef) {
      const { col, row } = cellFromEvent(e)
      onPlace(col, row)
      return
    }
    if (e.target === e.currentTarget) onClearSelection()
  }

  // Drag-to-move an already-placed building. mousedown starts tracking (per-tile);
  // mousemove/mouseup are attached to the window so the drag tracks correctly
  // even if the cursor leaves the grid bounds mid-drag.
  useEffect(() => {
    function handleWindowMouseMove(e: MouseEvent): void {
      const dm = dragRef.current
      if (!dm) return
      const dx = e.clientX - dm.startX
      const dy = e.clientY - dm.startY
      if (!dm.moved && Math.hypot(dx, dy) > 4) dm.moved = true
      if (!dm.moved) return
      const { col, row } = cellFromEvent(e)
      const targetCol = col - dm.grabDx
      const targetRow = row - dm.grabDy
      const ok = fitsInBounds(layout, targetCol, targetRow, dm.w, dm.h) && !collides(layout, targetCol, targetRow, dm.w, dm.h, dm.id)
      setGhost({ col: targetCol, row: targetRow, w: dm.w, h: dm.h, ok, icon: dm.icon })
    }
    function handleWindowMouseUp(e: MouseEvent): void {
      const dm = dragRef.current
      if (!dm) return
      dragRef.current = null
      setGhost(null)
      if (!dm.moved) return
      const { col, row } = cellFromEvent(e)
      onMoveBuilding(dm.id, col - dm.grabDx, row - dm.grabDy)
      // swallow the synthetic click that follows this mouseup so a completed drag
      // doesn't also toggle selection on the tile it started from
      const suppress = (ev: MouseEvent): void => {
        ev.stopPropagation()
        ev.preventDefault()
        window.removeEventListener('click', suppress, true)
      }
      window.addEventListener('click', suppress, true)
    }
    window.addEventListener('mousemove', handleWindowMouseMove)
    window.addEventListener('mouseup', handleWindowMouseUp)
    return () => {
      window.removeEventListener('mousemove', handleWindowMouseMove)
      window.removeEventListener('mouseup', handleWindowMouseUp)
    }
  }, [layout, zoom, gridRef, onMoveBuilding])

  function handleTileMouseDown(e: React.MouseEvent, id: number, w: number, h: number, icon: string): void {
    if (e.button !== 0 || armedDef || e.shiftKey || e.ctrlKey || e.metaKey) return
    const { col, row } = cellFromEvent(e)
    const p = layout.placed.find((x) => x.id === id)
    if (!p) return
    dragRef.current = {
      id,
      grabDx: col - p.col,
      grabDy: row - p.row,
      w,
      h,
      icon,
      startX: e.clientX,
      startY: e.clientY,
      moved: false
    }
  }

  return (
    <div
      id="grid"
      ref={gridRef}
      className={armedKey ? 'armed-hover' : ''}
      style={{
        width: layout.cols * layout.cell,
        height: layout.rows * layout.cell,
        backgroundSize: `${layout.cell}px ${layout.cell}px`
      }}
      onMouseMove={handleGridMouseMove}
      onMouseLeave={() => {
        if (!dragRef.current) setGhost(null)
      }}
      onClick={handleGridClick}
    >
      {layout.placed.map((p) => {
        const def = BMAP[p.key]
        if (!def) return null
        const isSelected = selectedId === p.id
        const isMulti = multiSelectIds.has(p.id)
        const variantVal = def.config?.type === 'variant' ? p.settings?.[def.config.field] || def.config.default : undefined
        return (
          <div
            key={p.id}
            className={`bld${isSelected ? ' selected' : ''}${isMulti ? ' multi-selected' : ''}${dragRef.current?.id === p.id ? ' dragging' : ''}${p.poweredOn === false ? ' powered-off' : ''}`}
            style={{ left: p.col * layout.cell, top: p.row * layout.cell, width: p.w * layout.cell, height: p.h * layout.cell }}
            title={buildingTooltip(p, def)}
            onClick={(e) => {
              e.stopPropagation()
              if (e.shiftKey || e.ctrlKey || e.metaKey) onToggleMultiSelect(p.id)
              else onSelectBuilding(p.id)
            }}
            onMouseDown={(e) => handleTileMouseDown(e, p.id, p.w, p.h, def.icon)}
          >
            <BuildingIcon def={def} variantVal={variantVal} material={p.settings?.material} />
          </div>
        )
      })}

      {ghost && (
        <div
          className={`ghost ${ghost.ok ? 'ok' : 'bad'}`}
          style={{ left: ghost.col * layout.cell, top: ghost.row * layout.cell, width: ghost.w * layout.cell, height: ghost.h * layout.cell }}
        >
          {ghost.icon && iconUrl(ghost.icon) && <img src={iconUrl(ghost.icon)!} alt="" draggable={false} />}
        </div>
      )}
    </div>
  )
}
