/**
 * The generic list of stats a player can pick as an Auto-Fill objective or
 * constraint (see shipOptimizer.ts) — every derived/rollup number
 * `computeShipTotals` exposes at the top level of `ShipTotals`, plus every
 * raw per-part stat key this planner tracks at all (see statLabels.ts's
 * `STAT_LABELS`, the same canonical key list `ShipTotalsPanel.tsx` and
 * `PartCatalog.tsx` already read from). Kept in one place so the goal picker
 * UI, the optimizer's objective/constraint evaluation, and any future
 * consumer all agree on exactly the same set of selectable stats and how to
 * read each one off a `ShipTotals`, rather than three copies drifting apart.
 */
import type { ShipTotals } from './shipLogic'
import { STAT_LABELS } from './statLabels'
import { systemEfficiencyUnclamped, integrityFactorUnclamped } from './shipFormulas'

export interface GoalStat {
  key: string
  label: string
  get: (totals: ShipTotals) => number
  /**
   * Only set for stats whose displayed value is clamped/saturating
   * (System Efficiency, Integrity) — an always-monotonic, never-flat
   * reading of the same underlying quantity, used *only* by
   * shipOptimizer.ts's search to steer itself while deep inside the
   * clamp's floor/ceiling, where `get()` alone would show zero gradient
   * between candidate moves and stall the search. Never used for display;
   * `get()` remains the only value ever shown in the UI. Falls back to
   * `get()` for every stat that isn't clamped (see getGoalStatSearchValue).
   */
  getSearchProxy?: (totals: ShipTotals) => number
}

const DERIVED_STATS: GoalStat[] = [
  {
    key: 'systemEfficiency',
    label: 'System Efficiency (%)',
    get: (t) => t.systemEfficiency * 100,
    getSearchProxy: (t) => systemEfficiencyUnclamped(t.systemSupport, t.systemRequirements) * 100
  },
  {
    key: 'integrityPercent',
    label: 'Integrity (%)',
    get: (t) => t.integrityPercent,
    getSearchProxy: (t) => 100 * integrityFactorUnclamped(t.raw.weight ?? 0, t.raw.frame ?? 0)
  },
  { key: 'effectiveHull', label: 'Effective Hull', get: (t) => t.effectiveHull },
  { key: 'shipPoints', label: 'Ship Points', get: (t) => t.shipPoints },
  { key: 'heatInterfaceShip', label: 'Heat Interface', get: (t) => t.heatInterfaceShip },
  { key: 'netHeat', label: 'Net Heat', get: (t) => t.netHeat },
  { key: 'maxSpeed', label: 'Top Speed', get: (t) => t.maxSpeed },
  { key: 'maxBoostSpeed', label: 'Boost Speed', get: (t) => t.maxBoostSpeed },
  { key: 'maneuverability', label: 'Maneuverability', get: (t) => t.maneuverability },
  { key: 'agility', label: 'Agility', get: (t) => t.agility },
  { key: 'powerUsage', label: 'Power Usage (Total)', get: (t) => t.powerUsage },
  { key: 'powerUsageEngines', label: 'Power Usage (Engines)', get: (t) => t.powerUsageEngines },
  { key: 'powerUsageBoost', label: 'Power Usage (Boost)', get: (t) => t.powerUsageBoost },
  { key: 'powerUsageMiningLasers', label: 'Power Usage (Mining Lasers)', get: (t) => t.powerUsageMiningLasers },
  { key: 'powerUsageOtherModules', label: 'Power Usage (Other Modules)', get: (t) => t.powerUsageOtherModules },
  { key: 'powerUsageShieldRegen', label: 'Power Usage (Shield Regen)', get: (t) => t.powerUsageShieldRegen },
  { key: 'powerGenerationTotal', label: 'Power Generation (Total)', get: (t) => t.powerGenerationSolar + t.powerGenerationGenerators },
  { key: 'powerGenerationSolar', label: 'Power Generation (Solar)', get: (t) => t.powerGenerationSolar },
  { key: 'powerGenerationGenerators', label: 'Power Generation (Generators)', get: (t) => t.powerGenerationGenerators },
  { key: 'powerStorage', label: 'Power Storage', get: (t) => t.powerStorage },
  { key: 'heatGeneration', label: 'Heat Generated', get: (t) => t.heatGeneration },
  { key: 'heatDissipation', label: 'Heat Dissipated', get: (t) => t.heatDissipation },
  { key: 'engineHeatDissipation', label: 'Engine Heat Dissipation', get: (t) => t.engineHeatDissipation },
  { key: 'boostHeatGeneration', label: 'Boost Heat Generation', get: (t) => t.boostHeatGeneration },
  { key: 'heatChangePerSecond', label: 'Heat Change / sec', get: (t) => t.heatChangePerSecond },
  { key: 'temperatureChangePerSecond', label: 'Temperature Change / sec', get: (t) => t.temperatureChangePerSecond },
  {
    // null ("Never") is the best possible outcome for this stat -- bigger is
    // always safer, so it maps to +Infinity rather than 0, meaning it always
    // satisfies a ">=" threshold and only satisfies "<=" against an infinite
    // threshold of its own. See simulateShipHeat() in shipFormulas.ts.
    key: 'timeToOverheatSeconds',
    label: 'Time to Overheat (sec)',
    get: (t) => t.timeToOverheatSeconds ?? Number.POSITIVE_INFINITY
  },
  {
    // Same null->+Infinity convention as timeToOverheatSeconds above.
    key: 'timeToCriticalHeatSeconds',
    label: 'Time to Critical Heat (sec)',
    get: (t) => t.timeToCriticalHeatSeconds ?? Number.POSITIVE_INFINITY
  },
  {
    key: 'timeToColdSeconds',
    label: 'Time to Cold (sec)',
    get: (t) => t.timeToColdSeconds ?? Number.POSITIVE_INFINITY
  },
  {
    // Currently always +Infinity for every build -- see simulateShipHeat()'s
    // own doc comment for why Critical Cold is unreachable given this
    // planner's 5 environments. Still selectable, since a ">=" constraint
    // against it is trivially always satisfied (harmless) and it becomes
    // meaningful the moment a colder environment is ever added.
    key: 'timeToCriticalColdSeconds',
    label: 'Time to Critical Cold (sec)',
    get: (t) => t.timeToCriticalColdSeconds ?? Number.POSITIVE_INFINITY
  },
  { key: 'decorationPointsUsed', label: 'Deco Points Used', get: (t) => t.decorationPointsUsed },
  { key: 'totalCraftValue', label: 'Total Build Value', get: (t) => t.totalCraftValue },
  { key: 'totalCraftWeight', label: 'Total Build Weight', get: (t) => t.totalCraftWeight },
  { key: 'totalPieceCount', label: 'Total Parts Placed', get: (t) => t.totalPieceCount }
]

const RAW_STATS: GoalStat[] = Object.keys(STAT_LABELS)
  .sort((a, b) => STAT_LABELS[a].localeCompare(STAT_LABELS[b]))
  .map((key) => ({ key: `raw.${key}`, label: STAT_LABELS[key], get: (t: ShipTotals) => t.raw[key] ?? 0 }))

/** Every selectable stat, derived rollups first, then every raw per-part stat this planner tracks. */
export const GOAL_STATS: GoalStat[] = [...DERIVED_STATS, ...RAW_STATS]

const GOAL_STATS_BY_KEY: Record<string, GoalStat> = Object.fromEntries(GOAL_STATS.map((s) => [s.key, s]))

export function goalStatLabel(key: string): string {
  return GOAL_STATS_BY_KEY[key]?.label ?? key
}

export function getGoalStatValue(totals: ShipTotals, key: string): number {
  return GOAL_STATS_BY_KEY[key]?.get(totals) ?? 0
}

/** See GoalStat.getSearchProxy's doc comment — shipOptimizer.ts's search should always read a stat through this, not getGoalStatValue, so it never goes gradient-blind inside a clamped stat's floor/ceiling. */
export function getGoalStatSearchValue(totals: ShipTotals, key: string): number {
  const stat = GOAL_STATS_BY_KEY[key]
  return (stat?.getSearchProxy ?? stat?.get)?.(totals) ?? 0
}
