import { useEffect, useRef, useState } from 'react'
import { useBasePlannerStore } from '../store'
import { useSendToCraftingPlan } from '../handoff'
import type { LayoutData } from '../types'
import { alertDialog, confirmDialog } from '../../../lib/nativeDialogs'

export default function GridControls({
  layout,
  zoomMode,
  currentZoom,
  onZoomChange,
  multiSelectIds
}: {
  layout: LayoutData
  zoomMode: 'auto' | 'manual'
  currentZoom: number
  onZoomChange: (mode: 'auto' | 'manual', pct?: number) => void
  multiSelectIds: Set<number>
}): React.JSX.Element {
  const resizeGrid = useBasePlannerStore((s) => s.resizeGrid)
  const setCellSize = useBasePlannerStore((s) => s.setCellSize)
  const clearLayout = useBasePlannerStore((s) => s.clearLayout)
  const importLayoutData = useBasePlannerStore((s) => s.importLayoutData)
  const layoutsState = useBasePlannerStore((s) => s.layoutsState)
  const sendToCraftingPlan = useSendToCraftingPlan(multiSelectIds)

  const [cols, setCols] = useState(layout.cols)
  const [rows, setRows] = useState(layout.rows)
  const [cellPx, setCellPx] = useState(layout.cell)
  const fileInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    setCols(layout.cols)
    setRows(layout.rows)
    setCellPx(layout.cell)
  }, [layout.cols, layout.rows, layout.cell])

  function handleExport(): void {
    const current = layoutsState.layouts.find((l) => l.id === layoutsState.activeLayoutId)
    const blob = new Blob([JSON.stringify(layout, null, 2)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    const safeName = (current ? current.name : 'layout')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
    a.download = `spacecraft-base-${safeName || 'layout'}.json`
    a.click()
  }

  function handleImportFile(e: React.ChangeEvent<HTMLInputElement>): void {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      try {
        const parsed = JSON.parse(reader.result as string)
        importLayoutData({ ...layout, ...parsed })
      } catch (err) {
        alertDialog(`Could not read that file: ${(err as Error).message}`)
      }
    }
    reader.readAsText(file)
    e.target.value = ''
  }

  return (
    <div className="grid-controls">
      <label>
        Cols
        <input
          type="number"
          value={cols}
          min={4}
          max={80}
          onChange={(e) => setCols(parseInt(e.target.value, 10) || 25)}
        />
      </label>
      <label>
        Rows
        <input
          type="number"
          value={rows}
          min={4}
          max={80}
          onChange={(e) => setRows(parseInt(e.target.value, 10) || 25)}
        />
      </label>
      <button type="button" onClick={() => resizeGrid(Math.max(4, Math.min(80, cols)), Math.max(4, Math.min(80, rows)))}>
        Resize
      </button>
      <label>
        Cell px
        <input
          type="number"
          value={cellPx}
          min={20}
          max={90}
          onChange={(e) => setCellPx(parseInt(e.target.value, 10) || 54)}
          onBlur={() => setCellSize(Math.max(20, Math.min(90, cellPx)))}
        />
      </label>

      <span className="sep" />

      <button type="button" onClick={() => onZoomChange('manual', Math.max(10, Math.round((currentZoom * 100) / 10) * 10 - 10))}>
        −
      </button>
      <input
        type="number"
        className="zoom-input"
        value={Math.round(currentZoom * 100)}
        onChange={(e) => onZoomChange('manual', Math.max(10, Math.min(400, parseInt(e.target.value, 10) || 100)))}
      />
      <button type="button" onClick={() => onZoomChange('manual', Math.min(400, Math.round((currentZoom * 100) / 10) * 10 + 10))}>
        +
      </button>
      <button type="button" className={zoomMode === 'auto' ? 'primary' : ''} onClick={() => onZoomChange('auto')}>
        Fit
      </button>

      {/* Grouped and pushed right, rather than four loose siblings after a
          separator: these are the layout-level actions, and a group keeps
          them together when the toolbar wraps on a narrow window. */}
      <div className="grid-controls-actions">
        <button
          type="button"
          className="danger"
          onClick={async () => {
            if (await confirmDialog('Clear the entire base layout?')) clearLayout()
          }}
        >
          Clear
        </button>
        <button type="button" onClick={handleExport}>
          Export
        </button>
        <button type="button" onClick={() => fileInputRef.current?.click()}>
          Import
        </button>
        <input ref={fileInputRef} type="file" accept="application/json" hidden onChange={handleImportFile} />
        <button type="button" onClick={sendToCraftingPlan} title={multiSelectIds.size > 0 ? 'Sends materials for the selected buildings only' : undefined}>
          📦 Crafting Plan{multiSelectIds.size > 0 ? ` (${multiSelectIds.size} selected)` : ''}
        </button>
      </div>
    </div>
  )
}
