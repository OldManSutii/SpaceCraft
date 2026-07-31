import { useState } from 'react'
import { useBasePlannerStore } from '../store'
import PromptDialog from '../../../components/PromptDialog'
import { nextRegistryName } from '../../../lib/registryOrder'
import ReorderModal from '../../../components/ReorderModal'
import { alertDialog, confirmDialog } from '../../../lib/nativeDialogs'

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
  const toggleCorp = useBasePlannerStore((s) => s.toggleCorp)
  const moveLayoutOrder = useBasePlannerStore((s) => s.moveLayoutOrder)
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
      <button
        type="button"
        className={`layout-active-toggle${current?.corp ? ' active' : ''}`}
        title="Mark this base as belonging to a corporation — unlocks corp-only buildings and applies any Corp Licence footprint bonuses"
        aria-pressed={!!current?.corp}
        onClick={() => current && toggleCorp(current.id)}
      >
        Corp base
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
      {reorderOpen && (
        <ReorderModal
          title="Reorder layouts"
          items={layouts.map((l) => ({ id: l.id, name: l.name }))}
          activeId={activeLayoutId}
          onMove={moveLayoutOrder}
          onClose={() => setReorderOpen(false)}
        />
      )}

      {promptAction === 'new' && (
        <PromptDialog
          title="New layout"
          confirmLabel="Create"
          defaultValue={nextRegistryName('Base Layout', layouts.map((l) => l.name))}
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
