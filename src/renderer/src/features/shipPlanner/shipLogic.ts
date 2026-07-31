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
): { powerGenerationSolar: number; powerGenerationGenerators: number; powerUsageMiningLasers: number } {
  for (const [statKey, value] of Object.entries(statsBag)) {
    if (!active && !ALWAYS_ON_STATS.has(statKey)) continue
    if (MAX_AGGREGATED_STATS.has(statKey)) {
      raw[statKey] = raw[statKey] === undefined ? value : Math.max(raw[statKey], value)
    } else {
      raw[statKey] = (raw[statKey] ?? 0) + value * qty
    }
    if (statKey === 'thrust') for (let i = 0; i < qty; i++) thrustValues.push(value)
    if (statKey === 'boostThrust') for (let i = 0; i < qty; i++) boostThrustValues.push(value)
  }
  let powerGenerationSolar = 0
  let powerGenerationGenerators = 0
  const powerGen = active ? statsBag.powerGeneration : undefined
  if (powerGen) {
    if (category === 'Power Tools') powerGenerationSolar = powerGen * qty
    else if (category === 'Power Generator') powerGenerationGenerators = powerGen * qty
  }
  const powerUsageMiningLasers = active && category === 'Mining Laser' && statsBag.powerUsage ? statsBag.powerUsage * qty : 0
  return { powerGenerationSolar, powerGenerationGenerators, powerUsageMiningLasers }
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

  powerGenerationSolar: number
  powerGenerationGenerators: number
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
   */
  powerUsage: number
  /** Engine category's baseline draw (CDB `EngineConsumption`) — was previously omitted from `powerUsage` entirely. */
  powerUsageEngines: number
  /** Booster + Engine boost-mode draw (CDB `BoostConsumption`) — was previously omitted from `powerUsage` entirely. */
  powerUsageBoost: number
  /** Mining Laser category's slice of the shared `powerUsage` stat key — split out by category, not a distinct CDB attribute. */
  powerUsageMiningLasers: number
  /** Every other category sharing the `powerUsage` key (Light, Cockpit, Shield, Weapon, Tool Special, Heat Module, Heat Tools, Radar) — `raw.powerUsage` minus the Mining Laser slice. */
  powerUsageOtherModules: number
  /** Shield category's regen-only draw (CDB `RegenPowerConsumption`) — was previously omitted from `powerUsage` entirely. */
  powerUsageShieldRegen: number
  powerStorage: number

  engineForce: number
  /** After the multi-engine diminishing-returns rule — compare against raw.thrust (the naive linear sum) to see the effect. */
  attenuatedThrust: number
  attenuatedBoostThrust: number
  maxSpeed: number
  maxBoostSpeed: number
  maneuverability: number
  isUnderpowered: boolean

  decorationCapacity: number
  decorationPointsUsed: number
  /** Hull module slots available — 1 per hull piece with System Support > 0 (see shipValidity.checkModuleSlots). */
  moduleSlotCapacity: number
  /** Hull module slots consumed — 1 per internal module placed (see shipValidity.INTERNAL_MODULE_CATEGORIES). */
  moduleSlotsUsed: number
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
  inMotion = false
): ShipTotals {
  const raw: Record<string, number> = {}
  let totalPieceCount = 0
  let noStatsPieceCount = 0
  let noCostDataPieceCount = 0
  let totalCraftValue = 0
  let totalCraftWeight = 0
  const materialsNeeded: Record<string, number> = {}
  const thrustValues: number[] = []
  const boostThrustValues: number[] = []
  let powerGenerationSolar = 0
  let powerGenerationGenerators = 0
  let powerUsageMiningLasers = 0
  let cockpitCount = 0
  let moduleSlotCapacity = 0
  let moduleSlotsUsed = 0
  const installOnceCounts: Record<string, number> = {}

  for (const [key, qty] of Object.entries(parts)) {
    if (qty <= 0) continue
    const resolved = resolvePart(key, modeOverrides[key] ?? DEFAULT_DUAL_MODE)
    if (!resolved) continue // stale key (catalog changed since this build was saved)

    totalPieceCount += qty
    totalCraftValue += itemValue(resolved.itemName) * qty
    totalCraftWeight += itemCraftWeight(resolved.itemName) * qty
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
    // Only a hasActiveSkill part can ever be inactive -- everything else always counts in full,
    // regardless of any stale/irrelevant activeOverrides entry that might exist for its key.
    const active = !resolved.hasActiveSkill || (activeOverrides[key] ?? true)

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
      for (const { patchKeys, effectiveQty } of effectiveAllocations) {
        if (effectiveQty <= 0) continue
        const patchedBag = { ...resolved.statsBag }
        if (patchKeys.length > 0) applyPatches(patchedBag, patchKeys)
        const power = accumulateStatsGroup(raw, patchedBag, effectiveQty, resolved.category, thrustValues, boostThrustValues, active)
        powerGenerationSolar += power.powerGenerationSolar
        powerGenerationGenerators += power.powerGenerationGenerators
        powerUsageMiningLasers += power.powerUsageMiningLasers
      }
      if (unallocatedQty > 0) {
        const power = accumulateStatsGroup(raw, resolved.statsBag, unallocatedQty, resolved.category, thrustValues, boostThrustValues, active)
        powerGenerationSolar += power.powerGenerationSolar
        powerGenerationGenerators += power.powerGenerationGenerators
        powerUsageMiningLasers += power.powerUsageMiningLasers
      }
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
  const heatSim = simulateShipHeat({
    environment,
    heatCapacity: raw.heatCapacity ?? 0,
    heatInterface,
    heatGeneration: raw.heatGeneration ?? 0,
    heatDissipation: raw.heatDissipation ?? 0,
    engineHeatDissipation: raw.engineHeatDissipation ?? 0,
    activeToolHeat: raw.activeHeatGeneration ?? 0,
    externalTempC: environmentTempC,
    inMotion,
    systemEfficiency: efficiency
  })
  // True total draw, hoisted because both the returned totals and the
  // storage-covers-usage check below need it. See ShipTotals.powerUsage.
  const totalPowerUsage =
    (raw.powerConsumption ?? 0) + (raw.boostPowerConsumption ?? 0) + (raw.regenPowerConsumption ?? 0) + (raw.powerUsage ?? 0)
  const validityIssues: ShipValidityIssue[] = [
    checkCockpitCount(cockpitCount),
    ...checkInstallOnceCounts(installOnceCounts),
    checkPowerProduction(totalPowerGeneration),
    checkPowerStorage(powerStorage),
    checkPowerStorageCoversUsage(powerStorage, totalPowerUsage),
    checkEngineForce(weight, engineForce),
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
    heatChangePerSecond: heatSim.heatChangePerSecond,
    temperatureChangePerSecond: heatSim.temperatureChangePerSecond,
    timeToOverheatSeconds: heatSim.timeToOverheatSeconds,
    timeToCriticalHeatSeconds: heatSim.timeToCriticalHeatSeconds,
    timeToColdSeconds: heatSim.timeToColdSeconds,
    timeToCriticalColdSeconds: heatSim.timeToCriticalColdSeconds,

    powerGenerationSolar,
    powerGenerationGenerators,
    powerUsage: totalPowerUsage,
    powerUsageEngines: raw.powerConsumption ?? 0,
    powerUsageBoost: raw.boostPowerConsumption ?? 0,
    powerUsageMiningLasers,
    powerUsageOtherModules: (raw.powerUsage ?? 0) - powerUsageMiningLasers,
    powerUsageShieldRegen: raw.regenPowerConsumption ?? 0,
    powerStorage,

    engineForce,
    attenuatedThrust: thrustTotal,
    attenuatedBoostThrust: boostThrustTotal,
    maxSpeed: speed,
    maxBoostSpeed: maxBoostSpeed(speed, boostThrustTotal, weight),
    maneuverability: maneuverability(raw.steeringStrength ?? 0, weight),
    isUnderpowered: isUnderpowered(weight, engineForce),

    decorationCapacity,
    decorationPointsUsed,
    moduleSlotCapacity,
    moduleSlotsUsed,
    validityIssues
  }
}
