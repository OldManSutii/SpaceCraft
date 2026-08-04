import { useBasePlannerStore } from '../features/basePlanner/store'
import { summedBuildingCountsAcrossActiveLayouts, summedAssignedBuildingCountsAcrossActiveLayouts } from '../features/basePlanner/layoutLogic'
import { BMAP } from '../features/basePlanner/data'
import { BUILDING_TO_MACHINE, MANUAL_OPERATION_MACHINES } from '../data/machineRecipes'
import { useCraftingPlansStore } from '../features/craftingCalculator/store'
import { computePlanSummary } from '../features/craftingCalculator/planSummary'

export interface MachineSyncResult {
  /** Machine name -> count written into the active Crafting Calculator plan. */
  synced: Record<string, number>
}

/**
 * One-shot "Sync from active bases" (roadmap Item 3), mirroring the existing
 * one-shot materials hand-off pattern rather than a continuous/reactive
 * sync. Overwrites the active Crafting Calculator plan's machineCounts for
 * every machine matched (via BUILDING_TO_MACHINE) to at least one building
 * placed in a layout marked `active`; every OTHER machine name is left
 * completely untouched -- so e.g. a manual "Seed Extractor" count isn't
 * wiped just because no Xenic Farm happens to be in an active base right
 * now (per the roadmap's documented sync-conflict default). Manual-operation
 * machines (currently just Seed Extractor) are excluded entirely: they
 * require the player to actively work them, so a building count doesn't
 * represent parallel automated throughput the way it does for every other
 * machine here.
 *
 * `assignedMachinesOnly`, when true, restricts counting to placed instances
 * whose assigned recipe produces an item the active Crafting Calculator plan
 * actually needs (its flagged targets plus every intermediate the plan's own
 * craft tree resolves to) -- so a base with 5 Assemblers where only 1 is set
 * to the recipe this plan cares about syncs as 1, not 5. Machines with no
 * per-instance recipe assignment (bulk overlay counts, or a placed instance
 * with nothing chosen yet) never count in this mode, since there's nothing
 * to compare against the plan.
 */
export function syncMachineCountsFromActiveBases(options?: { assignedMachinesOnly?: boolean }): MachineSyncResult {
  const layouts = useBasePlannerStore.getState().layoutsState.layouts
  const buildingCounts = options?.assignedMachinesOnly
    ? summedAssignedBuildingCountsAcrossActiveLayouts(layouts, computePlanSummary(useCraftingPlansStore.getState().activeState()).planRelevantNames)
    : summedBuildingCountsAcrossActiveLayouts(layouts)

  const synced: Record<string, number> = {}
  for (const [buildingKey, qty] of Object.entries(buildingCounts)) {
    const def = BMAP[buildingKey]
    const machine = def && BUILDING_TO_MACHINE[def.name]
    if (!machine || MANUAL_OPERATION_MACHINES.has(machine)) continue // no automated machine equivalent -- not an error
    synced[machine] = (synced[machine] || 0) + qty
  }

  const setMachineCount = useCraftingPlansStore.getState().setMachineCount
  Object.entries(synced).forEach(([machine, qty]) => setMachineCount(machine, qty))

  return { synced }
}
