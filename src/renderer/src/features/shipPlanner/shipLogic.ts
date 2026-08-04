import { HULL_FRAMES_BY_KEY, SHIP_PARTS_BY_KEY, PATCHES_BY_KEY } from './data'
import { itemValue, itemCraftWeight, itemExists, bestRecipeInputs } from '../../data/itemInfo'
import {
  systemEfficiency,
  integrityPercent,
  effectiveHull,
  shipPoints,
  heatInterfaceShip,
  attenuatedThrust,
  attenuatedBoostThrust,
  maxSpeed,
  maxBoostSpeed,
  maxCombatSpeed,
  agility,
  accelerationTime,
  maneuverability,
  isUnderpowered,
  simulateShipHeat,
  resolveExternalTempC,
  DEFAULT_SHIP_ENVIRONMENT,
  type ShipEnvironmentId
} from './shipFormulas'
import {
  checkCockpitCount,
  checkInstallOnceCounts,
  checkPowerProduction,
  checkEngineForce,
  checkMinIntegrity,
  checkPowerStorage,
  checkPowerStorageCoversUsage,
  checkDecorationCap,
  checkModuleSlots,
  INTERNAL_MODULE_CATEGORIES,
  type ShipValidityIssue
} from './shipValidity'
import type { PatchAllocation, ShipParts } from './types'

interface ResolvedPart {
  itemName: string
  category: string
  /** Normalized stat bag (see docs/V2-ROADMAP.md for the label->key mapping), or empty when the part genuinely carries no stats in the source data. Dual-mode items resolve to DEFAULT_DUAL_MODE unless overridden — see resolvePart(). */
  statsBag: Record<string, number>
  hasStats: boolean
  /** See ShipPartDef.installOnceTag — undefined for hull frames and every part not subject to the game's "InstallOnce" rule. */
  installOnceTag?: string
  /** See ShipPartDef.hasActiveSkill — false for hull frames and every part without a real, non-combat active skill. */
  hasActiveSkill: boolean
}

/**
 * The 4 dual-mode items (Crude/Simple Mining Laser, 8-Tube/Single-Tube
 * Missile Launcher — see ShipPartDef.modes) default to their `'mining'` mode
 * key, not `'attack'` — the game has no combat implemented yet, confirmed by
 * direct play: a real Simple Mining Laser reads 90 power usage / 900 MW heat
 * generation in-game, matching this item's `modes.mining` bag exactly
 * (`modes.attack` is 250/1350). A previous version of this planner defaulted
 * to `'attack'` unconditionally, which also meant Crude/Simple Mining
 * Laser's `miningTier`/`miningPower` (only present in `modes.mining`) were
 * silently never counted at all — defaulting to `'mining'` fixes that gap
 * as a side effect. `'attack'` is still selectable per placed part key via
 * ShipBuild.modeOverrides (see AddedPartsList.tsx) for whenever combat is
 * eventually modeled — this doesn't literally mean "mining" for a Missile
 * Launcher (there's no in-game mining function for it), it's just the same
 * generic "non-combat" mode-key name the source data reuses across both
 * item types.
 */
export const DEFAULT_DUAL_MODE = 'mining'

function resolvePart(key: string, mode: string): ResolvedPart | null {
  const hull = HULL_FRAMES_BY_KEY[key]
  if (hull) {
    if (!hull.stats) return { itemName: hull.itemName, category: `Hull (${hull.material})`, statsBag: {}, hasStats: false, hasActiveSkill: false }
    const s = hull.stats
    const bag: Record<string, number> = {
      systemSupport: s.sp,
      frame: s.frame,
      weight: s.weight,
      hull: s.hull,
      heatCapacity: s.heatCap,
      partsHeatInterface: s.partsHeatInterface,
      materialHeatConductivity: s.heatCond,
      decorationCapacity: s.deco
    }
    if (s.steering != null) bag.steeringStrength = s.steering
    return { itemName: hull.itemName, category: `Hull (${hull.material})`, statsBag: bag, hasStats: true, hasActiveSkill: false }
  }

  const part = SHIP_PARTS_BY_KEY[key]
  if (part) {
    const bag: Record<string, number> = {}
    for (const [k, sv] of Object.entries(part.stats)) bag[k] = sv.value
    const modeStats = part.modes?.[mode]
    if (modeStats) for (const [k, sv] of Object.entries(modeStats)) bag[k] = sv.value
    return {
      itemName: part.itemName,
      category: part.category,
      statsBag: bag,
      hasStats: Object.keys(bag).length > 0,
      installOnceTag: part.installOnceTag,
      hasActiveSkill: !!part.hasActiveSkill
    }
  }

  return null
}

/**
 * Applies every assigned patch's effects to a part's own stat bag, in place —
 * percent effects multiply the existing value by `(1 + value/100)`, flat
 * effects add `value` directly. An effect whose `statKey` is null (no
 * corresponding tracked stat, e.g. FTL fuel/jump mechanics) is silently
 * skipped, as is a percent effect whose `statKey` isn't present on this
 * part's bag (percent-of-nothing is meaningless): this is what makes a
 * single patch's multiple CDB "hidden" effect variants (e.g. Power
 * Efficiency targeting PowerUsage/BoostConsumption/EngineConsumption/
 * RegenPowerConsumption at once) resolve correctly per part without needing
 * to encode the game's own skill-context graph — whichever keys the part
 * actually has are the ones that apply. A *flat* effect whose `statKey`
 * isn't present is instead initialized from 0 — this is how patch-only
 * stats with no base value anywhere work (Mining Laser loot-bonus patches:
 * no laser has an intrinsic "Increased Output", the patch is the only
 * source of it, and it should still sum across every patched laser and its
 * quantity like any other stat). See docs/V2-ROADMAP.md.
 */
function applyPatches(statsBag: Record<string, number>, patchKeys: string[]): void {
  for (const patchKey of patchKeys) {
    const patch = PATCHES_BY_KEY[patchKey]
    if (!patch) continue // stale key (catalog changed since this build was saved)
    for (const effect of patch.effects) {
      if (effect.statKey === null) continue
      const current = statsBag[effect.statKey]
      if (current === undefined) {
        if (!effect.percent) statsBag[effect.statKey] = effect.value
        continue
      }
      statsBag[effect.statKey] = effect.percent ? current * (1 + effect.value / 100) : current + effect.value
    }
  }
}

/**
 * Stats the game's own `attribute` sheet flags `AggregateByMax` (CDB
 * `props.flags` bit 10) instead of the default sum — confirmed directly
 * against `data.cdb.json`, not inferred: `MiningTier` (id `MiningTier`,
 * flags 1026), `Light Angle` (id `SpotLightAngle`, flags 1025), `Scanning
 * Tier` (id `MaxScanningTier`, flags 1026), and Radar's own `Max Range`
 * (id `RadarRange`, flags 1024, our `maxRange` key — the only category that
 * uses it). Only the single highest contributing part's own value counts,
 * matching the real mechanic (e.g. only one mining laser's Tier applies at
 * a time, not every laser's stacked together) — `qty`/multiple copies of the
 * same part, and every other part contributing the same stat, are irrelevant
 * beyond "is there a higher one". A fifth flagged attribute, `ProjectileSpeed`
 * (`AggregateByPriority`, bit 11: "value comes only from Ammo first, then
 * Skill, then Tools (sum)"), is investigated and intentionally left as a
 * plain sum: every `ProjectileSpeed` value in the CDB (Single/8-Tube Missile
 * Launcher, Small Gun Turret, Gun Turret) is defined at the weapon-item
 * ("Tools") tier only — no `ShipAmmunition` item and no skill's own base
 * `attributes` ever define one, so the Ammo/Skill tiers this rule prioritizes
 * never actually have a value to contribute in the real game data, and this
 * planner doesn't model ammo loadout choice or a player skill tree in the
 * first place. The priority cascade therefore always falls through to its
 * `(sum)` fallback across Tools, which is exactly what the plain linear-sum
 * path below already computes — implementing the full cascade would change
 * no output for any part this planner knows about. It's also `Hidden`
 * (flags bit 0) and absent from every `statCategory` grouping in the CDB, so
 * the real game never surfaces a rolled-up total for it either; this planner
 * has no Combat totals section, so the summed `raw.projectileSpeed` is inert
 * (per-part catalog rows still show each weapon's own value individually,
 * same as any other stat key).
 */
const MAX_AGGREGATED_STATS = new Set(['miningTier', 'lightAngle', 'scanningTier', 'maxRange'])

/**
 * Stats that count even for a part toggled inactive (see
 * ShipBuild.activeOverrides / ShipPartDef.hasActiveSkill) — everything about
 * a module just being *installed*, not currently in use: its System
 * Support/Requirements draw, physical properties (weight/frame/hull), passive
 * heat properties, decoration footprint, and patch slots (a patch can stay
 * fitted to a module you've temporarily switched off). Every other stat a
 * hasActiveSkill part carries (power draw, active-tool heat, and whatever
 * situational bonus its skill grants — Mining Tier/Power, Radar Max Range,
 * Shield Max Charge, Fluid Pumping Speed, etc.) is conditional on the skill
 * actually being used, matching the real game's own module-vs-skill split
 * (CDB `skill` sheet: each skill's `displayAttributes` list is exactly the
 * set of stats that only apply while it's active).
 */
/**
 * Ship systems the planner lets you switch on and off as a whole, from the
 * Power section's toggle row. Each maps to the part categories it covers.
 *
 * Two different things are being modeled here, deliberately under one
 * control:
 *  - `lasers`/`shields` cover categories whose parts carry a real
 *    `hasActiveSkill` (the game genuinely has a "use this skill" state), so
 *    the group buttons are just a bulk edit of the per-part Active toggles
 *    that already existed.
 *  - `generators`/`solar`/`lights` cover categories with no active skill in
 *    the game data at all. There is no in-game per-generator on/off switch;
 *    these are *planner scenario* switches, for answering "what does my
 *    power budget look like at night" or "with the lights off" without
 *    editing the build. They work through the same `activeOverrides` path,
 *    which already skips everything outside ALWAYS_ON_STATS for an inactive
 *    part — so switching generators off drops their `powerGeneration` while
 *    keeping their weight, frame and System Requirements counted, which is
 *    exactly right for a module that's installed but idle.
 */
export const SHIP_SYSTEM_GROUPS = [
  { id: 'lasers', label: 'Mining lasers', categories: ['Mining Laser'] },
  { id: 'shields', label: 'Shields', categories: ['Shield'] },
  { id: 'generators', label: 'Generators', categories: ['Power Generator'] },
  { id: 'solar', label: 'Solar panels', categories: ['Power Tools'] },
  { id: 'lights', label: 'Lights', categories: ['Light'] }
] as const

/**
 * Everything that counts against Auto-Fill's optional "No engine stacking"
 * budget — the player's own framing is "I will attach all engines directly to
 * the hull", which covers thrusters and boosters alike. Boosters matter here
 * as much as Engines do: with Engines capped, an unconstrained Boost Speed
 * search would otherwise just stack Speedsters instead.
 */
export const ENGINE_SLOT_CATEGORIES: ReadonlySet<string> = new Set(['Engine', 'Booster'])

/** Categories the group toggles above can switch even though their parts carry no `hasActiveSkill` — see SHIP_SYSTEM_GROUPS. */
const SCENARIO_TOGGLEABLE_CATEGORIES: ReadonlySet<string> = new Set(['Power Generator', 'Power Tools', 'Light'])

/**
 * Categories whose `heatGeneration` stat is an unconditional operational
 * byproduct rather than a gated cold-weather auto-heater -- see
 * `operationalHeat`'s doc comment on ShipHeatParams in shipFormulas.ts for
 * the full reasoning. `Heat Module` (the two dedicated heater items,
 * literally named "Boiler Heater"/"Electric Heater") is deliberately NOT in
 * this set -- it keeps the bytecode-trace-confirmed gated behavior.
 */
const OPERATIONAL_HEAT_CATEGORIES: ReadonlySet<string> = new Set(['Power Generator', 'Cockpit'])

/** Whether a placed part can be switched off at all — a real in-game active skill, or one of the planner's own scenario-toggleable categories. */
export function isPartToggleable(category: string, hasActiveSkill: boolean): boolean {
  return hasActiveSkill || SCENARIO_TOGGLEABLE_CATEGORIES.has(category)
}

const ALWAYS_ON_STATS = new Set([
  'systemSupport',
  'systemRequirements',
  'systemPenalty',
  'weight',
  'frame',
  'hull',
  'heatCapacity',
  'partsHeatInterface',
  'materialHeatConductivity',
  'decorationCapacity',
  'decorationPointsCost',
  'patchSlots'
])

/**
 * Sums (or, for `MAX_AGGREGATED_STATS`, takes the highest single contributor
 * of) one already-resolved (and possibly patched) stat bag into `raw`, scaled
 * by `qty` — shared between an allocation's patched contribution and the
 * unpatched remainder's base contribution, so both go through the exact same
 * accumulation logic. When `active` is false (a hasActiveSkill part switched
 * off), only `ALWAYS_ON_STATS` are counted — everything else this group would
 * have contributed (power draw, active-tool heat, situational bonus stats)
 * is skipped entirely, not just zeroed after the fact, so a patch targeting
 * one of those stats can't reintroduce it "from zero" on an inactive part
 * either. Returns this group's own power-generation split (by category) and
 * Mining Laser slice of `powerUsage` (see `computeShipTotals`'s power-usage
 * breakdown) so the caller can add them into the running totals; done as a
 * return value rather than a mutable accumulator parameter to keep this
 * function free of side effects beyond `raw`/`thrustValues`/`boostThrustValues`.
 */
function accumulateStatsGroup(
  raw: Record<string, number>,
  statsBag: Record<string, number>,
  qty: number,
  category: string,
  thrustValues: number[],
  boostThrustValues: number[],
  active: boolean
): {
  powerGenerationSolar: number
  powerGenerationGenerators: number
  /** Production from every fitted panel/generator, switched on or not — what the build rule checks, so a scenario toggle can't make a ship report as unbuildable. */
  powerGenerationInstalled: number
  powerUsageMiningLasers: number
  powerUsageShields: number
  /** This group's battery cells, if it carries any — see BatteryCell. All three ship-level battery figures need per-cell detail, so they can't be pre-aggregated here. */
  batteryCell: BatteryCell | null
} {
  for (const [statKey, value] of Object.entries(statsBag)) {
    if (!active && !ALWAYS_ON_STATS.has(statKey)) continue
    if (MAX_AGGREGATED_STATS.has(statKey)) {
      raw[statKey] = raw[statKey] === undefined ? value : Math.max(raw[statKey], value)
    } else {
      raw[statKey] = (raw[statKey] ?? 0) + value * qty
    }
    if (statKey === 'heatGeneration' && OPERATIONAL_HEAT_CATEGORIES.has(category)) {
      raw.operationalHeatGeneration = (raw.operationalHeatGeneration ?? 0) + value * qty
    }
    if (statKey === 'thrust') for (let i = 0; i < qty; i++) thrustValues.push(value)
    if (statKey === 'boostThrust') for (let i = 0; i < qty; i++) boostThrustValues.push(value)
  }
  let powerGenerationSolar = 0
  let powerGenerationGenerators = 0
  let powerGenerationInstalled = 0
  const powerGen = statsBag.powerGeneration
  if (powerGen && (category === 'Power Tools' || category === 'Power Generator')) {
    // Counted whether or not the group is switched on: the game's
    // "a ship needs a Solar Panel or Generator" build rule is about what is
    // *fitted*, and switching the panels off in the planner to see a
    // night-time power budget must not make the ship report as unbuildable.
    powerGenerationInstalled = powerGen * qty
    if (active) {
      if (category === 'Power Tools') powerGenerationSolar = powerGen * qty
      else powerGenerationGenerators = powerGen * qty
    }
  }
  const powerUsageMiningLasers = active && category === 'Mining Laser' && statsBag.powerUsage ? statsBag.powerUsage * qty : 0
  // The Shield category's own baseline draw, split out of the shared
  // `powerUsage` key the same way Mining Lasers are — it is the shield just
  // being switched on, distinct from `regenPowerConsumption` (the extra draw
  // while it is actively regenerating), and the two are reported as one
  // "Shield / Regen" pair rather than the baseline vanishing into "Other
  // Modules".
  const powerUsageShields = active && category === 'Shield' && statsBag.powerUsage ? statsBag.powerUsage * qty : 0
  // Battery characteristics are per-cell properties that combine at ship
  // level in three different ways (see aggregateBatteries), none of them a
  // plain sum — so the cells are collected here and resolved once the whole
  // build is known. `powerStorage` is the post-patch value, which is what
  // every one of the three weightings is defined against.
  const storage = statsBag.powerStorage ?? 0
  const hasBatteryStats =
    storage > 0 &&
    (statsBag.theoreticalEfficiency !== undefined || statsBag.selfDischarge !== undefined || statsBag.maxChargeSpeed !== undefined)
  return {
    powerGenerationSolar,
    powerGenerationGenerators,
    powerGenerationInstalled,
    powerUsageMiningLasers,
    powerUsageShields,
    batteryCell: hasBatteryStats
      ? {
          qty,
          storage,
          chargeSpeed: statsBag.maxChargeSpeed ?? 0,
          efficiency: statsBag.theoreticalEfficiency ?? 0,
          selfDischarge: statsBag.selfDischarge ?? 0
        }
      : null
  }
}

/** One battery type's per-unit characteristics, plus how many of it are fitted. `storage` is the post-patch Power Storage of a *single* unit. */
interface BatteryCell {
  qty: number
  storage: number
  chargeSpeed: number
  efficiency: number
  selfDischarge: number
}

/**
 * The three ship-level battery figures, each combining its cells by a
 * different rule — all three confirmed against a bytecode disassembly of the
 * game's own `calcStats`, and each reproduces a real in-game reading to the
 * decimal place the game displays.
 *
 * **Max Charge Speed** is a sum with a per-cell attenuation exponent:
 * `Σ speed × (speed / maxSpeed)^(1 − storage / totalStorage)`. A cell slower
 * than the pack's fastest is penalised, and the penalty shrinks the more of
 * the pack's total charge that cell holds — so a slow cell that *is* most of
 * the pack contributes nearly its full rating, while a slow cell alongside a
 * much larger fast one contributes close to its attenuated one. This is why
 * the naive sum was wrong by a stubborn 9.99%: on the reference ship
 * (4× BESS at 1000 MA / 80,000 MAs, 2× Flywheel at 500 MA / 500 MAs) the two
 * tiny flywheels are almost fully attenuated, giving 4,500.5401 against the
 * game's own 4,500.54, where a plain sum gives 5,000.
 *
 * **Theoretical Efficiency** is weighted by `chargeSpeed × storage`, not
 * storage alone — a distinction one observation can't detect (70.05% vs
 * 70.09% on that ship, both displaying as 70%) but which diverges on packs
 * mixing cells with varied speed-to-storage ratios.
 *
 * **Self-Discharge** is weighted by storage alone.
 *
 * Returns nulls for a ship with no batteries: "no figure" rather than a
 * misleading zero.
 */
export function aggregateBatteries(cells: BatteryCell[]): {
  chargeSpeed: number
  efficiency: number | null
  selfDischarge: number | null
} {
  const totalStorage = cells.reduce((sum, c) => sum + c.storage * c.qty, 0)
  if (totalStorage <= 0) return { chargeSpeed: 0, efficiency: null, selfDischarge: null }
  const maxChargeSpeed = cells.reduce((best, c) => Math.max(best, c.chargeSpeed), 0)

  let chargeSpeed = 0
  let effWeighted = 0
  let effWeight = 0
  let dischargeWeighted = 0
  for (const cell of cells) {
    // Guarded rather than assumed: the Paradoxical Battery genuinely has a
    // Max Charge Speed of 0, so a pack made only of those has no ratio to
    // raise to a power in the first place.
    if (maxChargeSpeed > 0 && cell.chargeSpeed > 0) {
      chargeSpeed += cell.qty * cell.chargeSpeed * Math.pow(cell.chargeSpeed / maxChargeSpeed, 1 - cell.storage / totalStorage)
    }
    const w = cell.chargeSpeed * cell.storage * cell.qty
    effWeighted += w * cell.efficiency
    effWeight += w
    dischargeWeighted += cell.storage * cell.qty * cell.selfDischarge
  }
  return {
    chargeSpeed,
    // A pack of nothing but zero-charge-speed cells has no speed×storage
    // weight to average over; fall back to plain capacity weighting there.
    efficiency: effWeight > 0 ? effWeighted / effWeight : cells.reduce((s, c) => s + c.storage * c.qty * c.efficiency, 0) / totalStorage,
    selfDischarge: dischargeWeighted / totalStorage
  }
}

export interface ShipTotals {
  /** Every numeric stat, linearly summed across every selected part — the game's own default rule — except the handful in `MAX_AGGREGATED_STATS` (see its doc comment), which take the single highest contributor instead. Normalized keys, see docs/V2-ROADMAP.md. */
  raw: Record<string, number>

  totalPieceCount: number
  /** Placed pieces whose stats bag is empty — a confirmed fact for some items (Ammunition, Module, ...), not a data gap. Their build cost still counts. */
  noStatsPieceCount: number
  /** Placed pieces whose item has no crafting-cost data yet (a discovered item not yet in our crafting database). */
  noCostDataPieceCount: number
  totalCraftValue: number
  totalCraftWeight: number
  materialsNeeded: Record<string, number>
  /**
   * itemName -> qty, one entry per equipped part and per applied patch (a patch is its own
   * craftable consumable item, not a variant of the part it's applied to). This is the
   * "what to craft" list — the intended final items — as opposed to `materialsNeeded`'s flattened
   * one-level-down raw-input breakdown. Feeds the "Crafting Plan" hand-off (see handoff.ts): the
   * Crafting Calculator's own breakdown then reveals whatever raw materials are actually needed,
   * rather than the ship planner pre-flattening that itself.
   */
  craftItemsNeeded: Record<string, number>

  systemSupport: number
  systemRequirements: number
  systemEfficiency: number
  integrityPercent: number
  effectiveHull: number
  hullRaw: number
  shipPoints: number
  heatInterfaceShip: number
  /**
   * `raw.heatGeneration` (CDB `HeatGeneration`, auto-activating cold-weather
   * heaters) plus `raw.activeHeatGeneration` (CDB `ActiveHeatGeneration`,
   * "for activated tools" — mining lasers, weapons, etc.) — a combined
   * display total only. The heat simulation itself consumes the two
   * separately (they're different game mechanisms with different gating and
   * efficiency scaling — see shipFormulas.ts's ShipHeatParams), so this
   * combined figure must never be fed back into simulateShipHeat().
   */
  heatGeneration: number
  heatDissipation: number
  engineHeatDissipation: number
  boostHeatGeneration: number
  netHeat: number
  /** Which environment this simulation ran against — see ShipBuild.environment / shipFormulas.ts's SHIP_ENVIRONMENTS. */
  heatEnvironment: ShipEnvironmentId
  /** The external temperature (display °C) actually simulated against — the build's own override when set, else the environment band's midpoint. Null for Space, which has no external temperature. */
  heatEnvironmentTempC: number | null
  /** Whether this simulation assumed the ship was under thrust — see ShipBuild.inMotion. Engine dissipation only counts when true. */
  heatInMotion: boolean
  /** Whether this simulation assumed the boosters were firing — see ShipBuild.boosting. Booster heat only counts toward Term B when true. */
  heatBoosting: boolean
  /** Instantaneous heat change per second at the environment's own equilibrium starting point — see simulateShipHeat(). */
  heatChangePerSecond: number
  /** Instantaneous display-°C change per second, same starting point as heatChangePerSecond. */
  temperatureChangePerSecond: number
  /** Forward-simulated time to cross the Overheat threshold, or null ("Never") within the simulated horizon — see simulateShipHeat(). */
  timeToOverheatSeconds: number | null
  /** Past Overheat -- the game's more severe Critical Heat tier. See simulateShipHeat(). */
  timeToCriticalHeatSeconds: number | null
  /** Mirror of timeToOverheatSeconds for the cold side. Note: with this planner's 5 environments, only Frozen ever reaches Cold at all (instantly, 0s) — see simulateShipHeat()'s own doc comment. */
  timeToColdSeconds: number | null
  /** Past Cold -- the game's more severe Critical Cold tier. Currently unreachable by any build given this planner's 5 environments (none has a cold enough resting point) — see simulateShipHeat()'s own doc comment. */
  timeToCriticalColdSeconds: number | null
  /** The display °C this ship eventually settles at in the selected environment — see shipFormulas.settleHeat(). Null when heat rises without bound. */
  settleTemperatureC: number | null

  powerGenerationSolar: number
  powerGenerationGenerators: number
  /** Production from every fitted panel and generator, switched on or not — what the game's "a ship needs a Solar Panel or Generator" build rule is checked against, so switching them off to model a night-time budget can't make the ship report as unbuildable. */
  powerGenerationInstalled: number
  /**
   * `nightPowerConsumption` (CDB `EngineConsumptionReductionInDark`) is
   * deliberately excluded from every total below — its CDB flags are
   * `IsPercent`/`DisplayNegative`, not `IsPowerContributor` like the four
   * stats that follow. It's a discount percentage applied to Engine
   * Consumption in darkness, not an independent draw to add in — this
   * planner doesn't model day/night state, so the key stays informational-only.
   *
   * True total power draw — `powerUsageEngines + powerUsageBoost +
   * powerUsageShieldRegen + raw.powerUsage` (the last already covers both
   * `powerUsageMiningLasers` and `powerUsageOtherModules`, see their own doc
   * comments). Previously just `raw.powerUsage` alone, silently missing
   * Engine/Booster/Shield-regen draw entirely — see docs/V2-ROADMAP.md for
   * the CDB confirmation (`IsPowerContributor` flag) that all of these are
   * meant to count toward the same overall total.
   *
   * Scenario-dependent: Engine and Boost draw drop out while the ship is
   * stationary (see ShipBuild.inMotion). Use `powerUsageAllSystems` for
   * anything that must not move with that switch.
   */
  powerUsage: number
  /** Every draw the build can produce, engines always included — what the game's own storage-covers-usage build rule is checked against, so a scenario switch can never turn an invalid ship valid. */
  powerUsageAllSystems: number
  /** Engine category's baseline draw (CDB `EngineConsumption`) — was previously omitted from `powerUsage` entirely. */
  powerUsageEngines: number
  /** Booster + Engine boost-mode draw (CDB `BoostConsumption`) — was previously omitted from `powerUsage` entirely. */
  powerUsageBoost: number
  /** Mining Laser category's slice of the shared `powerUsage` stat key — split out by category, not a distinct CDB attribute. */
  powerUsageMiningLasers: number
  /** Shield category's slice of the shared `powerUsage` key — the shield's baseline draw while switched on, reported next to `powerUsageShieldRegen` rather than folded into Other Modules. */
  powerUsageShields: number
  /** Every remaining category sharing the `powerUsage` key (Light, Cockpit, Weapon, Tool Special, Heat Module, Heat Tools, Radar) — `raw.powerUsage` minus the Mining Laser and Shield slices. */
  powerUsageOtherModules: number
  /** Per-item detail behind `powerUsageOtherModules`, for the breakdown panel. Sorted by draw, descending. */
  powerUsageOtherModulesBreakdown: { itemName: string; category: string; qty: number; powerUsage: number }[]
  /** Shield category's regen-only draw (CDB `RegenPowerConsumption`) — was previously omitted from `powerUsage` entirely. */
  powerUsageShieldRegen: number
  powerStorage: number
  /** Ship-level `BatteryChargeSpeed` (MA) — an attenuated sum, not a plain one. See aggregateBatteries(). */
  batteryChargeSpeed: number
  /** Ship-level `BatteryEfficiency` as a 0..1 fraction, weighted by chargeSpeed × storage. Null when the ship carries no batteries. See aggregateBatteries(). */
  batteryEfficiency: number | null
  /** Ship-level `BatteryWastage` (fraction of stored charge lost per second), weighted by storage. Null when the ship carries no batteries. */
  batterySelfDischarge: number | null
  /** Seconds until the batteries run flat at the current production-vs-usage balance. Null when production covers usage (never empties) or there is nothing stored. */
  batteryRuntimeSeconds: number | null
  /** Σ `SolidStorage` (su) — cargo capacity for solid materials. */
  solidStorage: number
  /** Σ `FluidStorage` (L) — the game calls this attribute "Reservoir Size" on the item itself. */
  fluidStorage: number

  engineForce: number
  /** After the multi-engine diminishing-returns rule — compare against raw.thrust (the naive linear sum) to see the effect. */
  attenuatedThrust: number
  attenuatedBoostThrust: number
  maxSpeed: number
  maxBoostSpeed: number
  /** Top speed inside the combat medium — a real stored ship stat, and the input Agility is derived from. */
  maxCombatSpeed: number
  /** Seconds to reach top speed, or null while the engine response curve's integral is uncalibrated — see shipFormulas.accelerationTime(). */
  accelerationTime: number | null
  /** The game's Agility (dodge chance) as its ship-editor panel reports it — routinely negative on a heavy ship, since it is a difference not a score. See shipFormulas.agility(). */
  agility: number
  maneuverability: number
  isUnderpowered: boolean

  decorationCapacity: number
  decorationPointsUsed: number
  /** Hull module slots available — 1 per hull piece with System Support > 0 (see shipValidity.checkModuleSlots). */
  moduleSlotCapacity: number
  /** Hull module slots consumed — 1 per internal module placed (see shipValidity.INTERNAL_MODULE_CATEGORIES). */
  moduleSlotsUsed: number
  /**
   * Engines and boosters placed (see ENGINE_SLOT_CATEGORIES). Paired with `engineSlotCapacity` for Auto-Fill's optional
   * "No engine stacking" rule, which asks for one hull piece per engine.
   *
   * Deliberately a *separate* budget from module slots rather than engines
   * consuming them: the game itself imposes no such limit — an unconstrained
   * search maximising Boost Speed will happily return 4,000 thrusters, which
   * is technically buildable and useless as a plan — so this is a planner-side
   * sanity rule, and it must not make engines compete with Batteries and FTL
   * drives for the slots the game really does ration. Never a validity issue
   * for the same reason: those are the game's rules, this one is ours.
   */
  engineSlotsUsed: number
  /** Engine slots available — the same "1 per hull piece with System Support" rule that supplies module slots. See engineSlotsUsed. */
  engineSlotCapacity: number
  /** Real, hard-blocking rules confirmed against the game's own ship-editor validation catalog — see shipValidity.ts. Empty when the build is fully valid. */
  validityIssues: ShipValidityIssue[]
}

export function computeShipTotals(
  parts: ShipParts,
  patches: Record<string, PatchAllocation[]> = {},
  modeOverrides: Record<string, string> = {},
  activeOverrides: Record<string, boolean> = {},
  environment: ShipEnvironmentId = DEFAULT_SHIP_ENVIRONMENT,
  environmentTempC?: number,
  inMotion = false,
  boosting = false
): ShipTotals {
  const raw: Record<string, number> = {}
  let totalPieceCount = 0
  let noStatsPieceCount = 0
  let noCostDataPieceCount = 0
  let totalCraftValue = 0
  let totalCraftWeight = 0
  const materialsNeeded: Record<string, number> = {}
  /** itemName -> qty, one entry per equipped part and per applied patch (both are their own craftable item) -- see its own doc comment on ShipTotals. */
  const craftItemsNeeded: Record<string, number> = {}
  const thrustValues: number[] = []
  const boostThrustValues: number[] = []
  let powerGenerationSolar = 0
  let powerGenerationGenerators = 0
  let powerGenerationInstalled = 0
  let powerUsageMiningLasers = 0
  let powerUsageShields = 0
  const batteryCells: BatteryCell[] = []
  const otherModuleDraw: Record<string, { itemName: string; category: string; qty: number; powerUsage: number }> = {}
  let cockpitCount = 0
  let moduleSlotCapacity = 0
  let moduleSlotsUsed = 0
  let engineSlotsUsed = 0
  const installOnceCounts: Record<string, number> = {}

  for (const [key, qty] of Object.entries(parts)) {
    if (qty <= 0) continue
    const resolved = resolvePart(key, modeOverrides[key] ?? DEFAULT_DUAL_MODE)
    if (!resolved) continue // stale key (catalog changed since this build was saved)

    totalPieceCount += qty
    totalCraftValue += itemValue(resolved.itemName) * qty
    totalCraftWeight += itemCraftWeight(resolved.itemName) * qty
    craftItemsNeeded[resolved.itemName] = (craftItemsNeeded[resolved.itemName] ?? 0) + qty
    if (!itemExists(resolved.itemName)) noCostDataPieceCount += qty
    if (resolved.category === 'Cockpit') cockpitCount += qty
    if (resolved.installOnceTag) installOnceCounts[resolved.installOnceTag] = (installOnceCounts[resolved.installOnceTag] ?? 0) + qty
    // Module slots: supplied only by hull pieces carrying System Support, and
    // consumed one apiece by internal modules (see shipValidity). Hull is
    // detected from HULL_FRAMES_BY_KEY rather than by parsing resolvePart's
    // "Hull (Material)" category string, so it can't drift if that label
    // changes.
    const hullFrame = HULL_FRAMES_BY_KEY[key]
    if (hullFrame) {
      if ((hullFrame.stats?.sp ?? 0) > 0) moduleSlotCapacity += qty
    } else if (INTERNAL_MODULE_CATEGORIES.has(resolved.category)) {
      moduleSlotsUsed += qty
    }
    if (ENGINE_SLOT_CATEGORIES.has(resolved.category)) engineSlotsUsed += qty
    // Only a toggleable part can ever be inactive -- everything else always counts in full,
    // regardless of any stale/irrelevant activeOverrides entry that might exist for its key.
    const active = !isPartToggleable(resolved.category, resolved.hasActiveSkill) || (activeOverrides[key] ?? true)

    // Allocations let different quantities of the same part key carry
    // different patch loadouts (see ShipBuild.patches). Compute each
    // allocation's *effective* qty once, up front, clamped cumulatively
    // against the part's own actual placed qty — defends against
    // stale/corrupt persisted data (e.g. allocations that together claim
    // more than the part's real qty) without double-counting an
    // over-committed allocation's cost or stats differently from each other.
    const allocations = patches[key] ?? []
    let allocatedQty = 0
    const effectiveAllocations = allocations.map((allocation) => {
      const effectiveQty = Math.min(Math.max(allocation.qty, 0), qty - allocatedQty)
      allocatedQty += Math.max(effectiveQty, 0)
      return { patchKeys: allocation.patchKeys, effectiveQty }
    })
    const unallocatedQty = qty - allocatedQty

    if (resolved.hasStats) {
      const addGroup = (bag: Record<string, number>, groupQty: number): void => {
        const power = accumulateStatsGroup(raw, bag, groupQty, resolved.category, thrustValues, boostThrustValues, active)
        powerGenerationSolar += power.powerGenerationSolar
        powerGenerationGenerators += power.powerGenerationGenerators
        powerGenerationInstalled += power.powerGenerationInstalled
        powerUsageMiningLasers += power.powerUsageMiningLasers
        powerUsageShields += power.powerUsageShields
        if (power.batteryCell) batteryCells.push(power.batteryCell)
        // Everything else on the shared `powerUsage` key, itemised so the
        // Other Modules card can be opened up. Accumulated per item name so
        // allocations of the same part key (different patch loadouts) merge
        // back into one row, which is how the player thinks of them.
        const draw = active ? (bag.powerUsage ?? 0) : 0
        if (draw > 0 && resolved.category !== 'Mining Laser' && resolved.category !== 'Shield') {
          const row = (otherModuleDraw[resolved.itemName] ??= { itemName: resolved.itemName, category: resolved.category, qty: 0, powerUsage: 0 })
          row.qty += groupQty
          row.powerUsage += draw * groupQty
        }
      }
      for (const { patchKeys, effectiveQty } of effectiveAllocations) {
        if (effectiveQty <= 0) continue
        const patchedBag = { ...resolved.statsBag }
        if (patchKeys.length > 0) applyPatches(patchedBag, patchKeys)
        addGroup(patchedBag, effectiveQty)
      }
      if (unallocatedQty > 0) addGroup(resolved.statsBag, unallocatedQty)
    } else {
      noStatsPieceCount += qty
    }

    // A patch is a physical consumable used once per patched unit, so its
    // own cost scales by that allocation's effective qty, not the part's full qty.
    for (const { patchKeys, effectiveQty } of effectiveAllocations) {
      if (effectiveQty <= 0) continue
      for (const patchKey of patchKeys) {
        const patch = PATCHES_BY_KEY[patchKey]
        if (!patch) continue
        totalCraftValue += itemValue(patch.itemName) * effectiveQty
        totalCraftWeight += itemCraftWeight(patch.itemName) * effectiveQty
        craftItemsNeeded[patch.itemName] = (craftItemsNeeded[patch.itemName] ?? 0) + effectiveQty
        const patchInputs = bestRecipeInputs(patch.itemName)
        for (const [material, inputQty] of Object.entries(patchInputs)) {
          materialsNeeded[material] = (materialsNeeded[material] ?? 0) + inputQty * effectiveQty
        }
      }
    }

    const inputs = bestRecipeInputs(resolved.itemName)
    for (const [material, inputQty] of Object.entries(inputs)) {
      materialsNeeded[material] = (materialsNeeded[material] ?? 0) + inputQty * qty
    }
  }

  const support = raw.systemSupport ?? 0
  const requirement = raw.systemRequirements ?? 0
  const weight = raw.weight ?? 0
  const frameSum = raw.frame ?? 0
  const hullRaw = raw.hull ?? 0
  const systemMalus = raw.systemPenalty ?? 0

  const efficiency = systemEfficiency(support, requirement)
  const effHull = effectiveHull(hullRaw, weight, frameSum)
  const points = shipPoints(effHull, requirement, support, systemMalus)

  const engineForce = raw.force ?? 0
  const thrustTotal = attenuatedThrust(thrustValues)
  const boostThrustTotal = attenuatedBoostThrust(boostThrustValues)
  const speed = maxSpeed(thrustTotal, engineForce, weight, efficiency)

  const decorationCapacity = raw.decorationCapacity ?? 0
  const decorationPointsUsed = raw.decorationPointsCost ?? 0
  const totalPowerGeneration = powerGenerationSolar + powerGenerationGenerators
  const powerStorage = raw.powerStorage ?? 0

  const heatInterface = heatInterfaceShip(raw.partsHeatInterface ?? 0)
  // Two genuinely different game mechanisms, confirmed from a full bytecode
  // trace of the game's own heat update (see heatStep()'s doc comment in
  // shipFormulas.ts): `HeatGeneration` (auto-activating heaters, temperature-
  // gated, never efficiency-scaled) and `ActiveHeatGeneration` (running
  // tools like mining lasers -- the per-tick contributor pool, scaled per
  // environment bucket by System Efficiency). They feed the simulation
  // separately; the combined figure below is display-only.
  const combinedHeatGeneration = (raw.heatGeneration ?? 0) + (raw.activeHeatGeneration ?? 0)
  // `raw.heatGeneration` sums every `Heat Module`/`Power Generator`/`Cockpit`
  // item's `HeatGeneration` stat together (see accumulateStatsGroup); only
  // the Heat Module slice is the trace-confirmed gated auto-heater term --
  // `raw.operationalHeatGeneration` is the Power Generator/Cockpit slice
  // already split out by category, fed to the sim unconditionally instead
  // (see `operationalHeat`'s doc comment on ShipHeatParams for why).
  const heatModuleHeatGeneration = (raw.heatGeneration ?? 0) - (raw.operationalHeatGeneration ?? 0)
  const heatSim = simulateShipHeat({
    environment,
    heatCapacity: raw.heatCapacity ?? 0,
    heatInterface,
    heatGeneration: heatModuleHeatGeneration,
    operationalHeat: raw.operationalHeatGeneration ?? 0,
    heatDissipation: raw.heatDissipation ?? 0,
    engineHeatDissipation: raw.engineHeatDissipation ?? 0,
    // Term B is the game's own "heat contributor" sum, which the bytecode
    // trace gives as `Σ(active modules' ActiveHeatGeneration) +
    // EngineHeatGeneration × |thrust| + (boosting ? BoosterHeatGeneration :
    // 0)`. The middle term is always zero (no item in the export carries
    // EngineHeatGeneration), and the boost term was previously always zero
    // too because there was nothing to say whether the ship was boosting.
    // Now there is, so it is modeled rather than merely reported.
    activeToolHeat: (raw.activeHeatGeneration ?? 0) + (boosting ? raw.boostHeatGeneration ?? 0 : 0),
    externalTempC: environmentTempC,
    inMotion,
    systemEfficiency: efficiency
  })
  // Two totals, deliberately.
  //
  // `totalPowerUsageAllSystems` is every draw the build can produce, engines
  // included — the figure the game's own storage-covers-usage build rule is
  // checked against below. That rule decides whether a ship can be saved at
  // all, so it must not move when the player flips a planner-side scenario
  // switch: a build that the game would reject has to keep reporting as
  // invalid whether or not you happen to be looking at the parked numbers.
  //
  // `totalPowerUsage` is the scenario total the Power section reports, where
  // Engine and Boost draw only count while the ship is actually moving (the
  // same `inMotion` switch the heat simulation uses). A ship parked to mine
  // isn't spending 510 MA on engines it isn't running, and counting it made
  // every stationary power budget look far worse than it is.
  //
  // Engines and boosters gate independently: the engines can run without the
  // boosters firing, so each drops out of the scenario total on its own
  // switch. (The reverse isn't possible — the store never leaves `boosting`
  // set with `inMotion` clear.)
  const engineDraw = raw.powerConsumption ?? 0
  const boostDraw = raw.boostPowerConsumption ?? 0
  const totalPowerUsageAllSystems = engineDraw + boostDraw + (raw.regenPowerConsumption ?? 0) + (raw.powerUsage ?? 0)
  const totalPowerUsage = totalPowerUsageAllSystems - (inMotion ? 0 : engineDraw) - (boosting ? 0 : boostDraw)
  // How long the batteries last once production stops covering draw. Null
  // when production keeps up (they never empty) — including the trivial case
  // of a ship with nothing running at all.
  const batteries = aggregateBatteries(batteryCells)
  const netDrain = totalPowerUsage - totalPowerGeneration
  const batteryRuntime = netDrain > 0 && powerStorage > 0 ? powerStorage / netDrain : null
  const validityIssues: ShipValidityIssue[] = [
    checkCockpitCount(cockpitCount),
    ...checkInstallOnceCounts(installOnceCounts),
    checkPowerProduction(powerGenerationInstalled),
    checkPowerStorage(powerStorage),
    checkPowerStorageCoversUsage(powerStorage, totalPowerUsageAllSystems),
    checkEngineForce(weight, engineForce),
    checkMinIntegrity(integrityPercent(weight, frameSum), frameSum),
    checkDecorationCap(decorationPointsUsed, decorationCapacity),
    checkModuleSlots(moduleSlotsUsed, moduleSlotCapacity)
  ].filter((issue): issue is ShipValidityIssue => issue !== null)

  return {
    raw,
    totalPieceCount,
    noStatsPieceCount,
    noCostDataPieceCount,
    totalCraftValue,
    totalCraftWeight,
    materialsNeeded,
    craftItemsNeeded,

    systemSupport: support,
    systemRequirements: requirement,
    systemEfficiency: efficiency,
    integrityPercent: integrityPercent(weight, frameSum),
    effectiveHull: effHull,
    hullRaw,
    shipPoints: points,
    heatInterfaceShip: heatInterface,
    heatGeneration: combinedHeatGeneration,
    heatDissipation: raw.heatDissipation ?? 0,
    engineHeatDissipation: raw.engineHeatDissipation ?? 0,
    boostHeatGeneration: raw.boostHeatGeneration ?? 0,
    netHeat: combinedHeatGeneration - (raw.heatDissipation ?? 0),
    heatEnvironment: environment,
    heatEnvironmentTempC: resolveExternalTempC(environment, environmentTempC),
    heatInMotion: inMotion,
    heatBoosting: boosting,
    heatChangePerSecond: heatSim.heatChangePerSecond,
    temperatureChangePerSecond: heatSim.temperatureChangePerSecond,
    timeToOverheatSeconds: heatSim.timeToOverheatSeconds,
    timeToCriticalHeatSeconds: heatSim.timeToCriticalHeatSeconds,
    timeToColdSeconds: heatSim.timeToColdSeconds,
    timeToCriticalColdSeconds: heatSim.timeToCriticalColdSeconds,
    settleTemperatureC: heatSim.settleTemperatureC,

    powerGenerationSolar,
    powerGenerationGenerators,
    powerGenerationInstalled,
    powerUsage: totalPowerUsage,
    powerUsageAllSystems: totalPowerUsageAllSystems,
    powerUsageEngines: raw.powerConsumption ?? 0,
    powerUsageBoost: raw.boostPowerConsumption ?? 0,
    powerUsageMiningLasers,
    powerUsageShields,
    powerUsageOtherModules: (raw.powerUsage ?? 0) - powerUsageMiningLasers - powerUsageShields,
    powerUsageOtherModulesBreakdown: Object.values(otherModuleDraw).sort((a, b) => b.powerUsage - a.powerUsage),
    powerUsageShieldRegen: raw.regenPowerConsumption ?? 0,
    powerStorage,
    batteryChargeSpeed: batteries.chargeSpeed,
    batteryEfficiency: batteries.efficiency,
    batterySelfDischarge: batteries.selfDischarge,
    batteryRuntimeSeconds: batteryRuntime,
    solidStorage: raw.solidStorage ?? 0,
    fluidStorage: raw.reservoirSize ?? 0,

    engineForce,
    attenuatedThrust: thrustTotal,
    attenuatedBoostThrust: boostThrustTotal,
    maxSpeed: speed,
    maxBoostSpeed: maxBoostSpeed(speed, boostThrustTotal, weight),
    maxCombatSpeed: maxCombatSpeed(thrustTotal, engineForce, weight, efficiency),
    agility: agility(thrustTotal, engineForce, weight, efficiency),
    accelerationTime: accelerationTime(thrustTotal, weight),
    maneuverability: maneuverability(raw.steeringStrength ?? 0, weight),
    isUnderpowered: isUnderpowered(weight, engineForce),

    decorationCapacity,
    decorationPointsUsed,
    moduleSlotCapacity,
    moduleSlotsUsed,
    engineSlotsUsed,
    engineSlotCapacity: moduleSlotCapacity,
    validityIssues
  }
}
