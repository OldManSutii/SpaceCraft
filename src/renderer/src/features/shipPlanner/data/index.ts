import hullFramesJson from './hullFrames.json'
import shipPartsJson from './shipParts.json'
import patchesJson from './patches.json'
import type { HullFrameDef, ShipPartDef, PatchDef } from '../types'

// Extracted from the user's SpaceCraft Google Sheet "Ship Frames" table, then
// corrected and completed against an external reference tool (independently
// confirmed to be generated from / kept in tight sync with the game's own
// data), and cross-verified against a direct CastleDB export of the game's
// actual data files. See docs/V2-ROADMAP.md Item 1 for full provenance and
// the handful of documented discrepancies/anomalies.
export const HULL_FRAMES = hullFramesJson as HullFrameDef[]

export const HULL_FRAMES_BY_KEY: Record<string, HullFrameDef> = Object.fromEntries(
  HULL_FRAMES.map((f) => [f.key, f])
)

// Every other Ship Parts category (Engine, Weapon, Shield, Cockpit, FTL
// Module, and so on). Same provenance as HULL_FRAMES. A handful of items
// (Ammunition, Module, a few others) have an empty `stats` object — that's
// a confirmed fact from the game's own data (no function/combat stats
// exist for them), not a collection gap.
export const SHIP_PARTS = shipPartsJson as ShipPartDef[]

export const SHIP_PARTS_BY_KEY: Record<string, ShipPartDef> = Object.fromEntries(
  SHIP_PARTS.map((p) => [p.key, p])
)

export const SHIP_PART_CATEGORIES: string[] = Array.from(new Set(SHIP_PARTS.map((p) => p.category)))

// Patch items attachable to equipped modules with PatchSlots — see PatchDef's
// doc comment and docs/V2-ROADMAP.md for scope/provenance. All 62 real Patch
// items are covered, across 10 families including "Laser" (the Mining Tier/
// Power/Last Yield/Increased Output/Rare Find family, gated on the Mining
// Laser category's miningTier/miningPower stats).
export const PATCHES = patchesJson as PatchDef[]

export const PATCHES_BY_KEY: Record<string, PatchDef> = Object.fromEntries(PATCHES.map((p) => [p.key, p]))

export function patchesForFamily(family: string): PatchDef[] {
  return PATCHES.filter((p) => p.family === family).sort((a, b) => a.tier - b.tier)
}
