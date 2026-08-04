/** Normalized stat key -> the source's own display label, for rendering. Keep in sync with data/shipParts.json's key choices (see docs/V2-ROADMAP.md). */
export const STAT_LABELS: Record<string, string> = {
  systemSupport: 'System Support',
  systemRequirements: 'System Requirements',
  systemPenalty: 'System Penalty',
  frame: 'Frame',
  weight: 'Weight',
  hull: 'Hull',
  heatCapacity: 'Heat Capacity',
  partsHeatInterface: 'Parts Heat Interface',
  materialHeatConductivity: 'Material Heat Conductivity',
  decorationCapacity: 'Decoration Capacity',
  decorationPointsCost: 'Deco Points',
  powerUsage: 'Power Usage',
  heatGeneration: 'Heat Generation',
  force: 'Force',
  thrust: 'Thrust',
  powerConsumption: 'Power Consumption',
  steeringStrength: 'Steering Strength',
  boostThrust: 'Boost Thrust',
  boostPowerConsumption: 'Boost Power Consumption',
  boostHeatGeneration: 'Boost Heat Generation',
  engineHeatDissipation: 'Engine Heat Dissipation',
  nightPowerConsumption: 'Night Power Consumption',
  liftoffSpeedBonus: 'Liftoff Speed Bonus',
  ammoConsumption: 'Ammo Consumption',
  projectileSpeed: 'Projectile Speed',
  accuracy: 'Accuracy',
  patchSlots: 'Patch Slots',
  structuralDamage: 'Structural Damage',
  burstShotDuration: 'Burst Shot Duration',
  burstShotCount: 'Burst Shot Count',
  reliability: 'Reliability',
  regenPowerConsumption: 'Regen Power Consumption',
  shieldMaxCharge: 'Shield Max Charge',
  damageNegation: 'Damage Negation',
  regenDelay: 'Regen Delay',
  regenSpeed: 'Regen Speed',
  regenSpeedDeactivated: 'Regen Speed (Deactivated)',
  ftlJumpCost: 'FTL Jump Cost',
  ftlWeightCapacity: 'FTL Weight Capacity',
  magPlasmaStorage: 'Mag-Plasma Storage',
  ftlEngineClass: 'FTL Engine Class',
  optimalUpTo: 'Optimal Up To',
  unlockPathPlanning: 'Unlock Path Planning',
  solidStorage: 'Solid Storage',
  reservoirSize: 'Reservoir Size',
  powerStorage: 'Power Storage',
  maxChargeSpeed: 'Max Charge Speed',
  theoreticalEfficiency: 'Theoretical Efficiency',
  selfDischarge: 'Self-Discharge',
  powerGeneration: 'Power Generation',
  fuelConsumption: 'Fuel Consumption',
  maxRange: 'Max Range',
  revealKnownResourcesFromAfar: 'Reveals Known Resources From Afar',
  durability: 'Durability',
  lightAngle: 'Light Angle',
  luminousPower: 'Luminous Power',
  lightRange: 'Light Range',
  scanningPower: 'Scanning Power',
  scanningTier: 'Scanning Tier',
  /** CDB `FluidPumpingSpeed` — the Simple Hose Pump's own skill-scoped stat (FluidGather), only present while the tool is active. */
  fluidPumpingSpeed: 'Fluid Pumping Speed',
  heatDissipation: 'Heat Dissipation',
  shuttleRange: 'Shuttle Range',
  hullImpactDamage: 'Hull Impact Damage',
  ftlCritChance: 'FTL Crit Chance',
  miningTier: 'Mining Tier',
  miningPower: 'Mining Power',
  /** Patch-only stats — no Mining Laser has a base value for these; only a patch introduces them. See applyPatches() in shipLogic.ts. */
  miningLastYield: 'Last Yield',
  miningOutputIncrease: 'Increased Output',
  miningSecondaryChanceIncrease: 'Rare Find Probability',
  /** The game's own attribute name is literally "Heat Generation" too (CDB `attribute` sheet, id ActiveHeatGeneration, note: "For activated tools") — distinct from the passive heatGeneration key used by always-on Heat Module heaters. */
  activeHeatGeneration: 'Heat Generation',
  sustain: 'Sustain'
}

export function statLabel(key: string): string {
  return STAT_LABELS[key] ?? key
}

/**
 * Stats the game stores as a 0–1 ratio but renders multiplied by 100, via the
 * `DisplayBase100` flag (bit 14) on its own `attribute@props` flags enum.
 *
 * Exactly two attributes in the whole CDB carry it: `Maneuvrability` and
 * `BatteryEfficiency`. Maneuverability is a computed ship-level stat and
 * applies its own scale inside `maneuverability()`; `theoreticalEfficiency`
 * (BatteryEfficiency) is a raw per-part value and is scaled here instead, so
 * that `shipParts.json` keeps storing the CDB's own number — 0.7 for a BESS
 * Module, matching the export exactly and keeping the `cdbVerified` audit
 * honest — while the catalog displays the 70 % the game shows.
 */
const DISPLAY_BASE_100 = new Set(['theoreticalEfficiency'])

/** A stat's value as the game itself would print it. */
export function statDisplayValue(key: string, value: number): number {
  return DISPLAY_BASE_100.has(key) ? value * 100 : value
}
