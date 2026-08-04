import { useRef, useState } from 'react'
import { planOrderOf, useCraftingPlansStore } from '../store'
import PromptDialog from '../../../components/PromptDialog'
import ReorderModal from '../../../components/ReorderModal'
import { nextRegistryName } from '../../../lib/registryOrder'
import { alertDialog, confirmDialog } from '../../../lib/nativeDialogs'

type PromptAction = 'create' | 'duplicate' | 'rename'

export default function PlanSelectorBar({
  /** Section label for the row, vertically centred against the controls. */
  label
}: {
  label?: string
} = {}): React.JSX.Element {
  const registry = useCraftingPlansStore((s) => s.registry)
  const switchPlan = useCraftingPlansStore((s) => s.switchPlan)
  const createPlan = useCraftingPlansStore((s) => s.createPlan)
  const saveCurrentPlanAs = useCraftingPlansStore((s) => s.saveCurrentPlanAs)
  const renamePlan = useCraftingPlansStore((s) => s.renamePlan)
  const deletePlan = useCraftingPlansStore((s) => s.deletePlan)
  const clearPlan = useCraftingPlansStore((s) => s.clearPlan)
  const movePlanOrder = useCraftingPlansStore((s) => s.movePlanOrder)
  const importPlanData = useCraftingPlansStore((s) => s.importPlanData)
  const activePlan = registry.plans[registry.activePlanId]
  const planOrder = planOrderOf(registry)

  const [promptAction, setPromptAction] = useState<PromptAction | null>(null)
  const [reordering, setReordering] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  function handlePromptSubmit(name: string): void {
    if (promptAction === 'create') createPlan(name)
    else if (promptAction === 'duplicate') saveCurrentPlanAs(name)
    else if (promptAction === 'rename') renamePlan(name)
    setPromptAction(null)
  }

  async function handleDelete(): Promise<void> {
    const isOnlyPlan = Object.keys(registry.plans).length <= 1
    const message = isOnlyPlan
      ? `Delete "${activePlan.name}"? It's your only crafting plan — a fresh blank one will be created in its place.`
      : `Delete the crafting plan "${activePlan.name}"? This can't be undone.`
    if (await confirmDialog(message)) deletePlan()
  }

  async function handleClear(): Promise<void> {
    const s = activePlan.state
    if (s.flagged.length === 0 && Object.keys(s.stock).length === 0 && Object.keys(s.qty).length === 0) return
    if (
      await confirmDialog(
        'Clear the entire crafting plan? This unflags every item and resets quantities, breakdown selections, and stock entries.'
      )
    ) {
      clearPlan()
    }
  }

  function handleExport(): void {
    const blob = new Blob([JSON.stringify({ name: activePlan.name, state: activePlan.state }, null, 2)], {
      type: 'application/json'
    })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    const safeName = activePlan.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
    a.download = `spacecraft-plan-${safeName || 'plan'}.json`
    a.click()
  }

  function handleImportFile(e: React.ChangeEvent<HTMLInputElement>): void {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      try {
        importPlanData(JSON.parse(reader.result as string))
      } catch (err) {
        alertDialog(`Could not read that file: ${(err as Error).message}`)
      }
    }
    reader.readAsText(file)
    e.target.value = ''
  }

  /** Steps through the reconciled plan order — the order shown in the picker. */
  function cyclePlan(direction: 1 | -1): void {
    const idx = planOrder.indexOf(registry.activePlanId)
    if (idx === -1 || planOrder.length === 0) return
    const nextIdx = (idx + direction + planOrder.length) % planOrder.length
    switchPlan(planOrder[nextIdx])
  }

  return (
    <div className="plan-selector-bar">
      {/* Mirrors the Ship Planner's build bar: the section label sits at the
          left with every plan control right-aligned against it, all on one
          row -- Show all plan cards / Sync from active bases used to live
          here as a second row, but they act on the plan's *contents*, not on
          which plan is selected, so they now sit with "Items to craft" in
          PlanSummaryPanel instead, the same relationship Ship Planner's
          Patch Loadout/Auto-Fill buttons have with "Current Status". */}
      <div className="plan-selector-row">
        {label && <div className="plan-section-label">{label}</div>}
        <div className="plan-selector-group">
          <div className="select-stepper">
            <button type="button" title="Previous plan" aria-label="Previous plan" onClick={() => cyclePlan(-1)} disabled={planOrder.length <= 1}>
              ▲
            </button>
            <button type="button" title="Next plan" aria-label="Next plan" onClick={() => cyclePlan(1)} disabled={planOrder.length <= 1}>
              ▼
            </button>
          </div>
          <select value={registry.activePlanId} onChange={(e) => switchPlan(e.target.value)} aria-label="Active crafting plan">
            {planOrder.map((id) => (
              <option key={id} value={id}>
                {registry.plans[id]?.name}
              </option>
            ))}
          </select>
          <button type="button" className="btn" onClick={() => setPromptAction('create')}>
            + New
          </button>
          <button type="button" className="btn" onClick={() => setPromptAction('duplicate')}>
            Duplicate
          </button>
          <button type="button" className="btn" onClick={() => setPromptAction('rename')}>
            Rename
          </button>
          <button type="button" className="btn" onClick={handleDelete}>
            Delete
          </button>
          <button type="button" className="btn" onClick={() => setReordering(true)} disabled={planOrder.length < 2}>
            Reorder
          </button>
          <button type="button" className="btn" onClick={handleClear}>
            Clear
          </button>
          <button type="button" className="btn" onClick={handleExport}>
            Export
          </button>
          <button type="button" className="btn" onClick={() => fileInputRef.current?.click()}>
            Import
          </button>
          <input ref={fileInputRef} type="file" accept="application/json" hidden onChange={handleImportFile} />
        </div>
      </div>

      {reordering && (
        <ReorderModal
          title="Reorder crafting plans"
          items={planOrder.map((id) => ({ id, name: registry.plans[id]?.name ?? '' }))}
          activeId={registry.activePlanId}
          onMove={movePlanOrder}
          onClose={() => setReordering(false)}
        />
      )}
      {promptAction === 'create' && (
        <PromptDialog
          title="New crafting plan"
          confirmLabel="Create"
          defaultValue={nextRegistryName('Crafting Plan', Object.values(registry.plans).map((pl) => pl.name))}
          onSubmit={handlePromptSubmit}
          onCancel={() => setPromptAction(null)}
        />
      )}
      {promptAction === 'duplicate' && (
        <PromptDialog
          title="Duplicate crafting plan"
          confirmLabel="Duplicate"
          defaultValue={activePlan.name + ' (copy)'}
          onSubmit={handlePromptSubmit}
          onCancel={() => setPromptAction(null)}
        />
      )}
      {promptAction === 'rename' && (
        <PromptDialog
          title="Rename crafting plan"
          confirmLabel="Rename"
          defaultValue={activePlan.name}
          onSubmit={handlePromptSubmit}
          onCancel={() => setPromptAction(null)}
        />
      )}
    </div>
  )
}
