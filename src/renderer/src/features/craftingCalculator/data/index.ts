import itemsJson from './items.json'
import rawInfoJson from './rawInfo.json'
import type { ItemsMap, RawInfoMap } from '../types'

// Extracted programmatically from the legacy recipe-database-preview.html's
// ITEMS/RAW_INFO object literals (see docs/TOOLS-HANDOVER.md §3) rather than
// hand-transcribed, to avoid transcription errors across ~400 records.
export const ITEMS = itemsJson as unknown as ItemsMap
export const RAW_INFO = rawInfoJson as unknown as RawInfoMap
