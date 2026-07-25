import { useMemo } from 'react'
import { ITEMS } from '../data'
import { isItemVisible, isRecipeAvailable } from '../dataAccess'
import { useSettingsStore } from '../../../store/settings'

export default function CraftedLegend({
  revealedCards,
  onToggle
}: {
  revealedCards: Set<string>
  onToggle: (name: string) => void
}): React.JSX.Element {
  const showUnobtainable = useSettingsStore((s) => s.showUnobtainable)

  const visibleNames = useMemo(() => Object.keys(ITEMS).filter(isItemVisible), [showUnobtainable])

  const groups = useMemo(() => {
    const g: Record<string, string[]> = {}
    visibleNames
      .slice()
      .sort()
      .forEach((name) => {
        const item = ITEMS[name]
        const topCat = item.category.includes('·') ? item.category.split('·')[0].trim() : item.category
        ;(g[topCat] = g[topCat] || []).push(name)
      })
    return g
  }, [visibleNames])

  return (
    <div className="legend-block">
      <div className="plan-section-label">Crafted items ({visibleNames.length})</div>
      {Object.keys(groups)
        .sort()
        .map((g) => (
          <details className="legend-details legend-subgroup" key={g}>
            <summary className="legend-title legend-subtitle">
              {g} <span className="sub">({groups[g].length})</span>
            </summary>
            <div className="legend-items">
              {groups[g].map((name) => {
                const item = ITEMS[name]
                const catShort = item.category.includes('· ') ? item.category.split('· ')[1] : item.category
                const rc = item.recipes.filter(isRecipeAvailable).length
                return (
                  <span
                    key={name}
                    className={`legend-chip crafted-chip${revealedCards.has(name) ? ' revealed' : ''}`}
                    tabIndex={0}
                    role="button"
                    onClick={() => onToggle(name)}
                  >
                    {name}
                    <span className="sub">
                      {catShort} · {rc} recipe{rc > 1 ? 's' : ''}
                    </span>
                  </span>
                )
              })}
            </div>
          </details>
        ))}
    </div>
  )
}
