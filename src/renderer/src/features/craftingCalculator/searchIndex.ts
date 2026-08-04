import { ITEMS } from './data'
import { isItemVisible } from './dataAccess'

// Mirrors the legacy tool's per-card `data-search` attribute: item name plus
// every recipe's input material names, lowercased once up front so
// per-keystroke filtering over ~300 items stays cheap. Built once from every
// item regardless of hidden status -- visibility is checked at query time
// (see matchesSearch) so it stays correct if the "Show unobtainable items"
// toggle changes without needing to rebuild this index.
const searchIndex: Record<string, string> = {}
Object.keys(ITEMS).forEach((name) => {
  const item = ITEMS[name]
  const inputNames = item.recipes.flatMap((r) => Object.keys(r.inputs))
  searchIndex[name] = (name + ' ' + inputNames.join(' ')).toLowerCase()
})

export function matchesSearch(name: string, query: string): boolean {
  if (!query) return false
  if (!isItemVisible(name)) return false
  return searchIndex[name]?.includes(query) ?? false
}
