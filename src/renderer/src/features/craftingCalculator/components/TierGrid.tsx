import { useMemo } from 'react'
import { ITEMS } from '../data'
import { TIER_COLORS, depthOf, isItemVisible } from '../dataAccess'
import { useSettingsStore } from '../../../store/settings'
import { matchesSearch } from '../searchIndex'
import ItemCard from './ItemCard'

export default function TierGrid({
  searchQuery,
  revealedCards,
  onCollapse,
  onJump
}: {
  searchQuery: string
  revealedCards: Set<string>
  onCollapse: (name: string) => void
  onJump: (name: string) => void
}): React.JSX.Element {
  const showUnobtainable = useSettingsStore((s) => s.showUnobtainable)

  const byDepth = useMemo(() => {
    const groups: Record<number, string[]> = {}
    Object.keys(ITEMS)
      .filter(isItemVisible)
      .forEach((name) => {
        const d = depthOf(name)
        ;(groups[d] = groups[d] || []).push(name)
      })
    Object.values(groups).forEach((names) => names.sort())
    return groups
  }, [showUnobtainable])

  const searching = searchQuery.length > 0
  const depths = Object.keys(byDepth)
    .map(Number)
    .sort((a, b) => a - b)

  let anyVisible = false

  const blocks = depths.map((d) => {
    const names = byDepth[d]
    const visibleNames = names.filter((n) => (searching ? matchesSearch(n, searchQuery) : revealedCards.has(n)))
    if (visibleNames.length > 0) anyVisible = true
    if (visibleNames.length === 0) return null

    return (
      <div className="tier-block" key={d}>
        <div className="tier-heading">
          <span className="tier-dot" style={{ background: TIER_COLORS[d] }} />
          Crafting depth {d} {d === 1 ? '— built directly from raw or pending materials' : `— depends on depth ${d - 1} components`}
        </div>
        <div className="grid">
          {visibleNames.map((name) => (
            <ItemCard key={name} name={name} revealed onCollapse={() => onCollapse(name)} onJump={onJump} />
          ))}
        </div>
      </div>
    )
  })

  return (
    <div>
      {blocks}
      {!anyVisible && (
        <div className="no-results">
          {searching
            ? 'No items match your search.'
            : 'Search above, or use the Crafted Items list below, to bring up item cards.'}
        </div>
      )}
    </div>
  )
}
