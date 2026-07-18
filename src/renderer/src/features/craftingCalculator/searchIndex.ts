import { ITEMS } from './data'

// Mirrors the legacy tool's per-card `data-search` attribute: item name plus
// every recipe's input material names, lowercased once up front so
// per-keystroke filtering over ~300 items stays cheap.
const searchIndex: Record<string, string> = {}
Object.keys(ITEMS).forEach((name) => {
  const item = ITEMS[name]
  const inputNames = item.recipes.flatMap((r) => Object.keys(r.inputs))
  searchIndex[name] = (name + ' ' + inputNames.join(' ')).toLowerCase()
})

export function matchesSearch(name: string, query: string): boolean {
  if (!query) return false
  return searchIndex[name]?.includes(query) ?? false
}
