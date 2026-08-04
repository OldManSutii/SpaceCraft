import { useAppShell } from '../../store/appShell'
import { useShipPlannerStore } from './store'
import { computeShipTotals } from './shipLogic'
import { alertDialog } from '../../lib/nativeDialogs'

/**
 * Hands the active build's equipped parts and applied patches off to the
 * Crafting Calculator as a new plan — same one-shot handoff pattern
 * basePlanner already uses (see docs/TOOLS-HANDOVER.md §5), not a new
 * mechanism. Sends `craftItemsNeeded` (the parts/patches themselves — the
 * intended final craft items) rather than `materialsNeeded` (their flattened
 * raw-input breakdown): the Crafting Calculator's own breakdown tree already
 * reveals whatever raw materials are needed, so pre-flattening here would
 * just throw away the "what am I actually building" information a
 * crafting-plan entry is supposed to carry.
 */
export function useSendToCraftingPlan(): () => void {
  const activeBuild = useShipPlannerStore((s) => s.activeBuild)
  const sendMaterialsToCraftingPlan = useAppShell((s) => s.sendMaterialsToCraftingPlan)

  return () => {
    const build = activeBuild()
    const totals = computeShipTotals(build.parts, build.patches ?? {}, build.modeOverrides ?? {}, build.activeOverrides ?? {})
    if (Object.keys(totals.craftItemsNeeded).length === 0) {
      alertDialog("Add some parts first — there's nothing to send yet.")
      return
    }
    sendMaterialsToCraftingPlan({ name: build.name + ' — parts', materials: totals.craftItemsNeeded })
  }
}
