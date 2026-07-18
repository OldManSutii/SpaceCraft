import buildingsJson from './buildings.json'
import type { BuildingDef } from '../types'

export const BUILDINGS = buildingsJson as unknown as BuildingDef[]
export const BMAP: Record<string, BuildingDef> = Object.fromEntries(BUILDINGS.map((b) => [b.key, b]))
export const CATEGORY_ORDER = ['Command', 'Base Building', 'Power', 'Storage', 'Crafting', 'Extraction', 'Logistics', 'Pylon']
