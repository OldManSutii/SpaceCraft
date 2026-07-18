import iconManifestJson from './data/iconManifest.json'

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
