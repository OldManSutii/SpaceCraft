import { useAppShell } from '../../store/appShell'
import { useBasePlannerStore } from './store'
import { computeMaterialsTotals } from './layoutLogic'
import { alertDialog } from '../../lib/nativeDialogs'

/**
 * Hands the active layout's material totals off to the Crafting Calculator
 * as a new plan (one flagged item per material, target = amount needed).
 * Replaces the legacy base64-URL-param/popup hand-off with a direct call
 * into the shared app-shell store (see docs/TOOLS-HANDOVER.md §5).
 */
export function useSendToCraftingPlan(): () => void {
  const activeLayout = useBasePlannerStore((s) => s.activeLayout)
  const layoutsState = useBasePlannerStore((s) => s.layoutsState)
  const sendMaterialsToCraftingPlan = useAppShell((s) => s.sendMaterialsToCraftingPlan)

  return () => {
    const layout = activeLayout()
    const mats = computeMaterialsTotals(layout)
    if (Object.keys(mats).length === 0) {
      alertDialog("Place some buildings first — there's nothing to send yet.")
      return
    }
    const current = layoutsState.layouts.find((l) => l.id === layoutsState.activeLayoutId)
    const name = (current ? current.name : 'Base Planner') + ' — materials'
    sendMaterialsToCraftingPlan({ name, materials: mats })
  }
}
