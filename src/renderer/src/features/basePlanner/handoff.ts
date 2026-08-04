import { useAppShell } from '../../store/appShell'
import { useBasePlannerStore } from './store'
import { computeMaterialsTotals } from './layoutLogic'
import { alertDialog } from '../../lib/nativeDialogs'

/**
 * Hands the active layout's material totals off to the Crafting Calculator
 * as a new plan (one flagged item per material, target = amount needed).
 * Replaces the legacy base64-URL-param/popup hand-off with a direct call
 * into the shared app-shell store (see docs/TOOLS-HANDOVER.md §5).
 *
 * `selectedIds`, when given a non-empty set, restricts the sent totals to
 * just those placed instances — the same multi-selection the side panels
 * filter to (see layoutLogic.ts's computeSummary doc comment) — rather than
 * the whole layout, so "send what I selected" and "see what I selected"
 * agree with each other.
 */
export function useSendToCraftingPlan(selectedIds?: Set<number> | null): () => void {
  const activeLayout = useBasePlannerStore((s) => s.activeLayout)
  const layoutsState = useBasePlannerStore((s) => s.layoutsState)
  const sendMaterialsToCraftingPlan = useAppShell((s) => s.sendMaterialsToCraftingPlan)

  return () => {
    const layout = activeLayout()
    const hasSelection = !!selectedIds && selectedIds.size > 0
    const mats = computeMaterialsTotals(layout, hasSelection ? selectedIds : null)
    if (Object.keys(mats).length === 0) {
      alertDialog(
        hasSelection
          ? "The selected buildings don't need any materials."
          : "Place some buildings first — there's nothing to send yet."
      )
      return
    }
    const current = layoutsState.layouts.find((l) => l.id === layoutsState.activeLayoutId)
    const label = current ? current.name : 'Base Planner'
    const name = label + (hasSelection ? ` (${selectedIds!.size} selected)` : '') + ' — materials'
    sendMaterialsToCraftingPlan({ name, materials: mats })
  }
}
