import { useBasePlannerStore } from '../features/basePlanner/store'
import { summedBuildingCountsAcrossActiveLayouts } from '../features/basePlanner/layoutLogic'
import { BMAP } from '../features/basePlanner/data'
import { BUILDING_TO_MACHINE, MANUAL_OPERATION_MACHINES } from '../data/machineRecipes'
import { useCraftingPlansStore } from '../features/craftingCalculator/store'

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
 */
export function syncMachineCountsFromActiveBases(): MachineSyncResult {
  const layouts = useBasePlannerStore.getState().layoutsState.layouts
  const buildingCounts = summedBuildingCountsAcrossActiveLayouts(layouts)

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
