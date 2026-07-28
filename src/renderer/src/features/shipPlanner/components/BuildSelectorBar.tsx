import { useRef, useState } from 'react'
import { useShipPlannerStore } from '../store'
import { computeShipTotals } from '../shipLogic'
import { DEFAULT_SHIP_ENVIRONMENT } from '../shipFormulas'
import PromptDialog from '../../../components/PromptDialog'
import { alertDialog, confirmDialog } from '../../../lib/nativeDialogs'
import type { ShipBuild } from '../types'

type PromptAction = 'create' | 'duplicate' | 'rename'

/**
 * Drag-or-arrows reorder list, mirroring the Base Planner's LayoutBar modal
 * (same `#reorderModal` chrome and `.reorder-row` classes) so the two
 * registries behave identically rather than each inventing their own.
 */
function ReorderModal({
  builds,
  buildOrder,
  activeBuildId,
  onMove,
  onClose
}: {
  builds: Record<string, ShipBuild>
  buildOrder: string[]
  activeBuildId: string
  onMove: (from: number, to: number) => void
  onClose: () => void
}): React.JSX.Element {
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
          <span>Reorder ship builds</span>
          <button type="button" onClick={onClose}>
            ✕
          </button>
        </div>
        <div id="reorderList">
          {buildOrder.map((id, idx) => (
            <div
              key={id}
              className={`reorder-row${id === activeBuildId ? ' active' : ''}${draggingIdx === idx ? ' dragging' : ''}`}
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
              <span className="nm">{builds[id]?.name}</span>
              <div className="reorder-btns">
                <button type="button" title="Move up" disabled={idx === 0} onClick={() => onMove(idx, idx - 1)}>
                  ▲
                </button>
                <button type="button" title="Move down" disabled={idx === buildOrder.length - 1} onClick={() => onMove(idx, idx + 1)}>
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

export default function BuildSelectorBar(): React.JSX.Element {
  const builds = useShipPlannerStore((s) => s.builds)
  const activeBuildId = useShipPlannerStore((s) => s.activeBuildId)
  const switchBuild = useShipPlannerStore((s) => s.switchBuild)
  const createBuild = useShipPlannerStore((s) => s.createBuild)
  const duplicateBuild = useShipPlannerStore((s) => s.duplicateBuild)
  const buildOrder = useShipPlannerStore((s) => s.buildOrder)
  const moveBuildOrder = useShipPlannerStore((s) => s.moveBuildOrder)
  const renameBuild = useShipPlannerStore((s) => s.renameBuild)
  const deleteBuild = useShipPlannerStore((s) => s.deleteBuild)
  const clearBuild = useShipPlannerStore((s) => s.clearBuild)
  const importBuildData = useShipPlannerStore((s) => s.importBuildData)
  const activeBuild = builds[activeBuildId]

  const [promptAction, setPromptAction] = useState<PromptAction | null>(null)
  const [reordering, setReordering] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  function handlePromptSubmit(name: string): void {
    if (promptAction === 'create') createBuild(name)
    else if (promptAction === 'duplicate') duplicateBuild(name)
    else if (promptAction === 'rename') renameBuild(name)
    setPromptAction(null)
  }

  async function handleDelete(): Promise<void> {
    const isOnly = Object.keys(builds).length <= 1
    const message = isOnly
      ? `Delete "${activeBuild.name}"? It's your only ship build — a fresh blank one will be created in its place.`
      : `Delete the ship build "${activeBuild.name}"? This can't be undone.`
    if (await confirmDialog(message)) deleteBuild()
  }

  async function handleClear(): Promise<void> {
    if (Object.keys(activeBuild.parts).length === 0) return
    if (await confirmDialog('Clear every part from this build?')) clearBuild()
  }

  function handleExport(): void {
    // computedTotals is a read-only snapshot for reference (e.g. sharing a build
    // for troubleshooting) -- ignored on import, which only ever re-derives from
    // name/parts/patches/modeOverrides/activeOverrides/lockedParts/environment.
    const exported = {
      name: activeBuild.name,
      parts: activeBuild.parts,
      patches: activeBuild.patches ?? {},
      modeOverrides: activeBuild.modeOverrides ?? {},
      activeOverrides: activeBuild.activeOverrides ?? {},
      lockedParts: activeBuild.lockedParts ?? {},
      environment: activeBuild.environment ?? DEFAULT_SHIP_ENVIRONMENT,
      computedTotals: computeShipTotals(
        activeBuild.parts,
        activeBuild.patches ?? {},
        activeBuild.modeOverrides ?? {},
        activeBuild.activeOverrides ?? {},
        activeBuild.environment ?? DEFAULT_SHIP_ENVIRONMENT
      )
    }
    const blob = new Blob([JSON.stringify(exported, null, 2)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    const safeName = activeBuild.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
    a.download = `spacecraft-ship-${safeName || 'build'}.json`
    a.click()
  }

  function handleImportFile(e: React.ChangeEvent<HTMLInputElement>): void {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      try {
        const parsed = JSON.parse(reader.result as string)
        importBuildData(parsed)
      } catch (err) {
        alertDialog(`Could not read that file: ${(err as Error).message}`)
      }
    }
    reader.readAsText(file)
    e.target.value = ''
  }

  return (
    <div className="ship-selector-bar">
      <select value={activeBuildId} onChange={(e) => switchBuild(e.target.value)} aria-label="Active ship build">
        {buildOrder.map((id) => (
          <option key={id} value={id}>
            {builds[id]?.name}
          </option>
        ))}
      </select>
      <button type="button" className="btn" onClick={() => setPromptAction('create')}>
        + New
      </button>
      <button type="button" className="btn" onClick={() => setPromptAction('duplicate')}>
        Duplicate
      </button>
      <button type="button" className="btn" onClick={() => setReordering(true)} disabled={buildOrder.length < 2}>
        Reorder
      </button>
      <button type="button" className="btn" onClick={() => setPromptAction('rename')}>
        Rename
      </button>
      <button type="button" className="btn" onClick={handleDelete}>
        Delete
      </button>
      <button type="button" className="btn" onClick={handleClear}>
        Clear build
      </button>
      <button type="button" className="btn" onClick={handleExport}>
        Export
      </button>
      <button type="button" className="btn" onClick={() => fileInputRef.current?.click()}>
        Import
      </button>
      <input ref={fileInputRef} type="file" accept="application/json" hidden onChange={handleImportFile} />

      {reordering && (
        <ReorderModal
          builds={builds}
          buildOrder={buildOrder}
          activeBuildId={activeBuildId}
          onMove={moveBuildOrder}
          onClose={() => setReordering(false)}
        />
      )}
      {promptAction === 'create' && (
        <PromptDialog title="New ship build" confirmLabel="Create" defaultValue="" onSubmit={handlePromptSubmit} onCancel={() => setPromptAction(null)} />
      )}
      {promptAction === 'duplicate' && (
        <PromptDialog
          title="Duplicate ship build"
          confirmLabel="Duplicate"
          defaultValue={`${activeBuild.name} copy`}
          onSubmit={handlePromptSubmit}
          onCancel={() => setPromptAction(null)}
        />
      )}
      {promptAction === 'rename' && (
        <PromptDialog title="Rename ship build" confirmLabel="Rename" defaultValue={activeBuild.name} onSubmit={handlePromptSubmit} onCancel={() => setPromptAction(null)} />
      )}
    </div>
  )
}
