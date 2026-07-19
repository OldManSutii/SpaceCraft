import { useState } from 'react'
import { useCraftingPlansStore } from '../store'
import PromptDialog from '../../../components/PromptDialog'
import { confirmDialog } from '../../../lib/nativeDialogs'

type PromptAction = 'create' | 'duplicate' | 'rename'

export default function PlanSelectorBar(): React.JSX.Element {
  const registry = useCraftingPlansStore((s) => s.registry)
  const switchPlan = useCraftingPlansStore((s) => s.switchPlan)
  const createPlan = useCraftingPlansStore((s) => s.createPlan)
  const saveCurrentPlanAs = useCraftingPlansStore((s) => s.saveCurrentPlanAs)
  const renamePlan = useCraftingPlansStore((s) => s.renamePlan)
  const deletePlan = useCraftingPlansStore((s) => s.deletePlan)
  const clearPlan = useCraftingPlansStore((s) => s.clearPlan)
  const activePlan = registry.plans[registry.activePlanId]

  const [promptAction, setPromptAction] = useState<PromptAction | null>(null)

  function handlePromptSubmit(name: string): void {
    if (promptAction === 'create') createPlan(name)
    else if (promptAction === 'duplicate') saveCurrentPlanAs(name)
    else if (promptAction === 'rename') renamePlan(name)
    setPromptAction(null)
  }

  function handleDelete(): void {
    const isOnlyPlan = Object.keys(registry.plans).length <= 1
    const message = isOnlyPlan
      ? `Delete "${activePlan.name}"? It's your only crafting plan — a fresh blank one will be created in its place.`
      : `Delete the crafting plan "${activePlan.name}"? This can't be undone.`
    if (confirmDialog(message)) deletePlan()
  }

  function handleClear(): void {
    const s = activePlan.state
    if (s.flagged.length === 0 && Object.keys(s.stock).length === 0 && Object.keys(s.qty).length === 0) return
    if (
      confirmDialog(
        'Clear the entire crafting plan? This unflags every item and resets quantities, breakdown selections, and stock entries.'
      )
    ) {
      clearPlan()
    }
  }

  return (
    <div className="plan-selector-bar">
      <select value={registry.activePlanId} onChange={(e) => switchPlan(e.target.value)} aria-label="Active crafting plan">
        {Object.entries(registry.plans).map(([id, plan]) => (
          <option key={id} value={id}>
            {plan.name}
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
      <button type="button" className="btn" onClick={handleClear}>
        Clear plan
      </button>

      {promptAction === 'create' && (
        <PromptDialog
          title="New crafting plan"
          confirmLabel="Create"
          defaultValue=""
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
