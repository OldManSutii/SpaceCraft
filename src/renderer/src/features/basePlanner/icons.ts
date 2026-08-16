import iconManifestJson from './data/iconManifest.json'
import itemIconKeysJson from './data/itemIconKeys.json'

// Every building/variant/material icon this app uses was embedded as a base64
// data URI directly in the legacy tool's ICON_DATA map (see
// docs/TOOLS-HANDOVER.md §2) — decoded once at build time (scripts/decode
// step is not checked in; see assets/icons/*) into real image files so they
// ship as ordinary bundled assets instead of inflating the JS bundle with
// base64 strings, and so the app works fully offline with no CDN dependency.
const iconManifest = iconManifestJson as Record<string, string>

const iconModules = import.meta.glob('./assets/icons/*', { eager: true, query: '?url', import: 'default' }) as Record<
  string,
  string
>

const iconUrls: Record<string, string> = {}
for (const [key, filename] of Object.entries(iconManifest)) {
  const path = `./assets/icons/${filename}`
  if (iconModules[path]) iconUrls[key] = iconModules[path]
}

export function iconUrl(icon: string | undefined | null): string | null {
  if (!icon) return null
  return iconUrls[icon] || null
}

// Per-item icon keys, extracted from the game's own icon sprite sheets + CastleDB colour
// gradients (see docs/V2-ROADMAP.md) -- covers essentially the whole craftingCalculator item
// catalog (crafted items, raw materials, liquids), for the RecipeConfig output icon and the
// Warehouse/Cistern item pickers. A handful of items the game itself ships with no real icon
// (a shared "missing texture" placeholder cell) are deliberately absent here rather than showing
// that placeholder -- iconUrl(null) already falls back to the initials avatar for those.
const itemIconKeys = itemIconKeysJson as Record<string, string>

/** Resolves an item/material display name (e.g. "Iron Ore", "Motor") to its bundled icon key, or null if none exists. */
export function iconKeyForItemName(name: string | undefined | null): string | null {
  if (!name) return null
  return itemIconKeys[name] || null
}
