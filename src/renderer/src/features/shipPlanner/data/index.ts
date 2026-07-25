import hullFramesJson from './hullFrames.json'
import type { HullFrameDef } from '../types'

// Extracted from the user's SpaceCraft Google Sheet "Ship Frames" table,
// cross-checked item-by-item against craftingCalculator's items.json Hull_*
// categories, and verified via the sheet's own SP/Frame/Weight ratio columns
// (see docs/V2-ROADMAP.md Item 1). 24 of 48 items have real stats; the rest
// are real craftable items with no stat coverage yet (`stats: null`).
export const HULL_FRAMES = hullFramesJson as HullFrameDef[]

export const HULL_FRAMES_BY_KEY: Record<string, HullFrameDef> = Object.fromEntries(
  HULL_FRAMES.map((f) => [f.key, f])
)
