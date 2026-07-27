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
  isUnderpowered
} from './shipFormulas'
import { checkCockpitCount, checkInstallOnceCounts, checkPowerProduction, checkPowerStorage, checkDecorationCap, type ShipValidityIssue } from './shipValidity'
import type { ShipParts } from './types'

interface ResolvedPart {
  itemName: string
  category: string
  /** Normalized stat bag (see docs/V2-ROADMAP.md for the label->key mapping), or empty when the part genuinely carries no stats in the source data. Dual-mode weapons resolve to their "attack" mode — see the module doc comment below. */
  statsBag: Record<string, number>
  hasStats: boolean
  /** See ShipPartDef.installOnceTag — undefined for hull frames and every part not subject to the game's "InstallOnce" rule. */
  installOnceTag?: string
}

/**
 * Weapons with distinct mining/combat fire modes (see ShipPartDef.modes)
 * default to their "attack" mode for ship-total purposes — a documented
 * simplification. This tool doesn't yet have a per-weapon mode selector;
 * revisit if that turns out to matter for a real build.
 *
 * Known consequence for Crude/Simple Mining Laser specifically (the two
 * dual-mode Mining Lasers): their `miningTier`/`miningPower` base stats live
 * only in `modes.mining`, which never gets merged in here, so those two
 * items never contribute to the Mining Tier/Power totals at all, and a
 * "Mining Tier"/"Mining Power" family patch applied to one of them modifies
 * nothing (falls through applyPatches()'s introduce-from-zero branch instead
 * of correctly adding to a base value that isn't visible in this bag). The
 * 3 patch-only loot-bonus stats (Last Yield/Increased Output/Rare Find) are
 * unaffected — they don't exist in either mode, so a patch introduces them
 * the same way regardless. Not fixed here: doing so would mean either a
 * real per-weapon mode selector or merging both modes' stats (which would
 * also change Missile Launchers' already-correct attack-mode-only totals,
 * since they share this same mechanism for a different reason).
 */
const DEFAULT_WEAPON_MODE = 'attack'

function resolvePart(key: string): ResolvedPart | null {
  const hull = HULL_FRAMES_BY_KEY[key]
  if (hull) {
    if (!hull.stats) return { itemName: hull.itemName, category: `Hull (${hull.material})`, statsBag: {}, hasStats: false }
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
    return { itemName: hull.itemName, category: `Hull (${hull.material})`, statsBag: bag, hasStats: true }
  }

  const part = SHIP_PARTS_BY_KEY[key]
  if (part) {
    const bag: Record<string, number> = {}
    for (const [k, sv] of Object.entries(part.stats)) bag[k] = sv.value
    const modeStats = part.modes?.[DEFAULT_WEAPON_MODE]
    if (modeStats) for (const [k, sv] of Object.entries(modeStats)) bag[k] = sv.value
    return { itemName: part.itemName, category: part.category, statsBag: bag, hasStats: Object.keys(bag).length > 0, installOnceTag: part.installOnceTag }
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

export interface ShipTotals {
  /** Every numeric stat, linearly summed across every selected part — the game's own "blanket rule" with no exceptions. Normalized keys, see docs/V2-ROADMAP.md. */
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
  heatGeneration: number
  heatDissipation: number
  engineHeatDissipation: number
  boostHeatGeneration: number
  netHeat: number

  powerGenerationSolar: number
  powerGenerationGenerators: number
  powerUsage: number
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
  /** Real, hard-blocking rules confirmed against the game's own ship-editor validation catalog — see shipValidity.ts. Empty when the build is fully valid. */
  validityIssues: ShipValidityIssue[]
}

export function computeShipTotals(parts: ShipParts, patches: Record<string, string[]> = {}): ShipTotals {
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
  let cockpitCount = 0
  const installOnceCounts: Record<string, number> = {}

  for (const [key, qty] of Object.entries(parts)) {
    if (qty <= 0) continue
    const resolved = resolvePart(key)
    if (!resolved) continue // stale key (catalog changed since this build was saved)

    totalPieceCount += qty
    totalCraftValue += itemValue(resolved.itemName) * qty
    totalCraftWeight += itemCraftWeight(resolved.itemName) * qty
    if (!itemExists(resolved.itemName)) noCostDataPieceCount += qty
    if (resolved.category === 'Cockpit') cockpitCount += qty
    if (resolved.installOnceTag) installOnceCounts[resolved.installOnceTag] = (installOnceCounts[resolved.installOnceTag] ?? 0) + qty

    const patchKeys = patches[key]
    if (patchKeys && patchKeys.length > 0) {
      applyPatches(resolved.statsBag, patchKeys)
      // A patch is a physical consumable applied to every unit of this part
      // key (this planner has no per-instance identity — see
      // ShipBuild.patches), so one is needed per unit, same as the part's
      // own recipe inputs below.
      for (const patchKey of patchKeys) {
        const patch = PATCHES_BY_KEY[patchKey]
        if (!patch) continue
        totalCraftValue += itemValue(patch.itemName) * qty
        totalCraftWeight += itemCraftWeight(patch.itemName) * qty
        const patchInputs = bestRecipeInputs(patch.itemName)
        for (const [material, inputQty] of Object.entries(patchInputs)) {
          materialsNeeded[material] = (materialsNeeded[material] ?? 0) + inputQty * qty
        }
      }
    }

    if (!resolved.hasStats) {
      noStatsPieceCount += qty
    } else {
      for (const [statKey, value] of Object.entries(resolved.statsBag)) {
        raw[statKey] = (raw[statKey] ?? 0) + value * qty
        if (statKey === 'thrust') for (let i = 0; i < qty; i++) thrustValues.push(value)
        if (statKey === 'boostThrust') for (let i = 0; i < qty; i++) boostThrustValues.push(value)
      }
      const powerGen = resolved.statsBag.powerGeneration
      if (powerGen) {
        if (resolved.category === 'Power Tools') powerGenerationSolar += powerGen * qty
        else if (resolved.category === 'Power Generator') powerGenerationGenerators += powerGen * qty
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
  const validityIssues: ShipValidityIssue[] = [
    checkCockpitCount(cockpitCount),
    ...checkInstallOnceCounts(installOnceCounts),
    checkPowerProduction(totalPowerGeneration),
    checkPowerStorage(powerStorage),
    checkDecorationCap(decorationPointsUsed, decorationCapacity)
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
    heatInterfaceShip: heatInterfaceShip(raw.partsHeatInterface ?? 0),
    heatGeneration: raw.heatGeneration ?? 0,
    heatDissipation: raw.heatDissipation ?? 0,
    engineHeatDissipation: raw.engineHeatDissipation ?? 0,
    boostHeatGeneration: raw.boostHeatGeneration ?? 0,
    netHeat: (raw.heatGeneration ?? 0) - (raw.heatDissipation ?? 0),

    powerGenerationSolar,
    powerGenerationGenerators,
    powerUsage: raw.powerUsage ?? 0,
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
    validityIssues
  }
}
