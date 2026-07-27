import { useAppShell } from '../../store/appShell'
import { useShipPlannerStore } from './store'
import { computeShipTotals } from './shipLogic'
import { alertDialog } from '../../lib/nativeDialogs'

/**
 * Hands the active build's aggregated materials off to the Crafting
 * Calculator as a new plan — same one-shot handoff pattern basePlanner
 * already uses (see docs/TOOLS-HANDOVER.md §5), not a new mechanism.
 */
export function useSendToCraftingPlan(): () => void {
  const activeBuild = useShipPlannerStore((s) => s.activeBuild)
  const sendMaterialsToCraftingPlan = useAppShell((s) => s.sendMaterialsToCraftingPlan)

  return () => {
    const build = activeBuild()
    const totals = computeShipTotals(build.parts, build.patches ?? {}, build.modeOverrides ?? {}, build.activeOverrides ?? {})
    if (Object.keys(totals.materialsNeeded).length === 0) {
      alertDialog("Add some parts first — there's nothing to send yet.")
      return
    }
    sendMaterialsToCraftingPlan({ name: build.name + ' — materials', materials: totals.materialsNeeded })
  }
}
