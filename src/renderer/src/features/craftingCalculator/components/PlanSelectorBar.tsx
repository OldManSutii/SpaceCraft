import { useCraftingPlansStore } from '../store'

export default function PlanSelectorBar(): React.JSX.Element {
  const registry = useCraftingPlansStore((s) => s.registry)
  const switchPlan = useCraftingPlansStore((s) => s.switchPlan)
  const createPlan = useCraftingPlansStore((s) => s.createPlan)
  const saveCurrentPlanAs = useCraftingPlansStore((s) => s.saveCurrentPlanAs)
  const renamePlan = useCraftingPlansStore((s) => s.renamePlan)
  const deletePlan = useCraftingPlansStore((s) => s.deletePlan)
  const clearPlan = useCraftingPlansStore((s) => s.clearPlan)
  const activePlan = registry.plans[registry.activePlanId]

  function handleCreate(): void {
    const name = window.prompt('Name for the new crafting plan:', '')
    if (name === null) return
    const trimmed = name.trim()
    if (trimmed) createPlan(trimmed)
  }

  function handleSaveAs(): void {
    const name = window.prompt('Save the current plan as a new plan named:', activePlan.name + ' (copy)')
    if (name === null) return
    const trimmed = name.trim()
    if (trimmed) saveCurrentPlanAs(trimmed)
  }

  function handleRename(): void {
    const name = window.prompt('Rename this crafting plan:', activePlan.name)
    if (name === null) return
    const trimmed = name.trim()
    if (trimmed) renamePlan(trimmed)
  }

  function handleDelete(): void {
    const isOnlyPlan = Object.keys(registry.plans).length <= 1
    const message = isOnlyPlan
      ? `Delete "${activePlan.name}"? It's your only crafting plan — a fresh blank one will be created in its place.`
      : `Delete the crafting plan "${activePlan.name}"? This can't be undone.`
    if (window.confirm(message)) deletePlan()
  }

  function handleClear(): void {
    const s = activePlan.state
    if (s.flagged.length === 0 && Object.keys(s.stock).length === 0 && Object.keys(s.qty).length === 0) return
    if (
      window.confirm(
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
      <button type="button" className="btn" onClick={handleCreate}>
        + New
      </button>
      <button type="button" className="btn" onClick={handleSaveAs}>
        Save as…
      </button>
      <button type="button" className="btn" onClick={handleRename}>
        Rename
      </button>
      <button type="button" className="btn" onClick={handleDelete}>
        Delete
      </button>
      <button type="button" className="btn" onClick={handleClear}>
        Clear plan
      </button>
    </div>
  )
}
