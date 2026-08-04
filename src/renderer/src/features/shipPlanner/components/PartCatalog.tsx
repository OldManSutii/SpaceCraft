import { useMemo, useState } from 'react'
import { HULL_FRAMES, SHIP_PARTS } from '../data'
import { useShipPlannerStore } from '../store'
import { itemExists } from '../../../data/itemInfo'
import { useSettingsStore } from '../../../store/settings'
import { useBlueprintOwnershipStore, isItemOwned } from '../../craftingCalculator/blueprintStore'
import { isRecipeVisible } from '../../../components/useOwnedRecipes'
import OwnershipBadge from '../../../components/OwnershipBadge'
import { statDisplayValue, statLabel } from '../statLabels'
import type { HullFrameDef, ShipPartDef, StatValue } from '../types'

function formatStatsBag(stats: Record<string, StatValue>): string {
  const entries = Object.entries(stats)
  if (entries.length === 0) return 'No stats exposed for this part in the source data'
  return entries
    .map(([k, sv]) => `${statLabel(k)}: ${statDisplayValue(k, sv.value)}${sv.unit ? ' ' + sv.unit : ''}`)
    .join(' · ')
}

/**
 * Whether any of a part's identifying text contains the query. Matches on the
 * part's own name plus the group heading it sits under (material for hull,
 * category for everything else) -- searching "Levinium" or "Booster" should
 * both work, and the group name is the only thing distinguishing e.g. two
 * hull variants that share a size label.
 *
 * Deliberately not matched against the stats string: every part exposes a
 * long one, so "10" or "heat" would hit nearly everything.
 */
function matchesQuery(query: string, ...fields: string[]): boolean {
  return !query || fields.some((f) => f.toLowerCase().includes(query))
}

export default function PartCatalog(): React.JSX.Element {
  const [query, setQuery] = useState('')
  const q = query.trim().toLowerCase()
  const activeBuild = useShipPlannerStore((s) => s.activeBuild())
  const setPartQty = useShipPlannerStore((s) => s.setPartQty)
  const showUnobtainable = useSettingsStore((s) => s.showUnobtainable)
  const hideUnowned = useSettingsStore((s) => s.hideUnownedRecipes)
  // Re-read on every ownership change (Blueprint Manager, now reachable from any
  // tool via the app's top bar) -- isItemOwned() itself reads the store's current
  // state directly, so this is only here to make the memos below re-run then.
  const ownedRecipeKeys = useBlueprintOwnershipStore((s) => s.ownedRecipeKeys)

  const hullGroups = useMemo(() => {
    const groups: Record<string, HullFrameDef[]> = {}
    HULL_FRAMES.filter(
      (f) =>
        (!f.hidden || showUnobtainable) &&
        itemExists(f.itemName) &&
        isRecipeVisible(isItemOwned(f.itemName), hideUnowned) &&
        matchesQuery(q, f.variant, f.material, f.itemName)
    ).forEach((f) => {
      ;(groups[f.material] = groups[f.material] || []).push(f)
    })
    return groups
  }, [showUnobtainable, hideUnowned, ownedRecipeKeys, q])

  const partGroups = useMemo(() => {
    const groups: Record<string, ShipPartDef[]> = {}
    SHIP_PARTS.filter(
      (p) =>
        (!p.hidden || showUnobtainable) &&
        itemExists(p.itemName) &&
        isRecipeVisible(isItemOwned(p.itemName), hideUnowned) &&
        matchesQuery(q, p.itemName, p.category)
    ).forEach((p) => {
      ;(groups[p.category] = groups[p.category] || []).push(p)
    })
    return groups
  }, [showUnobtainable, hideUnowned, ownedRecipeKeys, q])

  function qtyInput(key: string, itemName: string): React.JSX.Element {
    return (
      <input
        type="number"
        min={0}
        step={1}
        value={activeBuild.parts[key] ?? 0}
        aria-label={`Quantity of ${itemName}`}
        onChange={(e) => {
          const v = parseInt(e.target.value, 10)
          setPartQty(key, Number.isNaN(v) || v < 0 ? 0 : v)
        }}
      />
    )
  }

  // With no query both headings always render, even in the (unreachable in
  // practice) case of every part being filtered out by the ownership toggles.
  const hullEmpty = Object.keys(hullGroups).length === 0
  const partsEmpty = Object.keys(partGroups).length === 0
  const noMatches = !!q && hullEmpty && partsEmpty
  const showHull = !q || !hullEmpty
  const showParts = !q || !partsEmpty

  return (
    <div className="part-catalog">
      <div className="search-row">
        <input
          type="text"
          className="search-input"
          placeholder="Search parts by name or category…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      {noMatches && <div className="no-results">No parts match your search.</div>}

      {/* While filtering, a section with nothing in it is dropped entirely
          rather than shown empty -- most searches are for one part, so keeping
          both headings would leave an empty box under one of them every time. */}
      {showHull && <div className="plan-section-label">Hull</div>}
      {Object.entries(hullGroups)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([material, frames]) => (
        // Expanded while searching -- a filtered result the user still has to
        // go and open isn't a search result. Clearing the box collapses them
        // again, which is also how the catalog starts out.
        <details className="part-category-group" key={'hull-' + material} open={!!q}>
          <summary>
            {material} <span className="part-category-count">({frames.length})</span>
          </summary>
          <div className="part-table">
            {frames.map((frame) => (
              <div className="part-row" key={frame.key}>
                <span className="part-name">
                  {frame.variant} <OwnershipBadge owned={isItemOwned(frame.itemName)} />
                </span>
                <span className="part-stats">
                  {frame.stats
                    ? `System Support: ${frame.stats.sp} SP · Frame: ${frame.stats.frame} · Weight: ${frame.stats.weight} t · Hull: ${frame.stats.hull} · Heat Capacity: ${frame.stats.heatCap} MJ/K · Parts Heat Interface: ${frame.stats.partsHeatInterface} · Material Heat Conductivity: ${frame.stats.heatCond} W/aK · Decoration Capacity: ${frame.stats.deco} DP`
                    : 'No stats exposed for this part in the source data'}
                </span>
                {qtyInput(frame.key, frame.itemName)}
              </div>
            ))}
          </div>
        </details>
      ))}

      {showParts && <div className="plan-section-label">Other Ship Parts</div>}
      {Object.entries(partGroups)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([category, parts]) => (
        <details className="part-category-group" key={'cat-' + category} open={!!q}>
          <summary>
            {category} <span className="part-category-count">({parts.length})</span>
          </summary>
          <div className="part-table">
            {parts.map((part) => {
              const displayStats = part.modes?.attack ? { ...part.stats, ...part.modes.attack } : part.stats
              return (
                <div className="part-row" key={part.key}>
                  <span className="part-name">
                    {part.itemName} <OwnershipBadge owned={isItemOwned(part.itemName)} />
                  </span>
                  <span className="part-stats">
                    {formatStatsBag(displayStats)}
                    {part.modes && (
                      <span className="part-modes-note"> (shown: Attack mode — a Mining mode also exists but isn't selectable in this build yet)</span>
                    )}
                  </span>
                  {qtyInput(part.key, part.itemName)}
                </div>
              )
            })}
          </div>
        </details>
      ))}
    </div>
  )
}
