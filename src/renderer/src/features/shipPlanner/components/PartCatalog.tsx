import { useMemo } from 'react'
import { HULL_FRAMES, SHIP_PARTS } from '../data'
import { useShipPlannerStore } from '../store'
import { itemExists } from '../../../data/itemInfo'
import { useSettingsStore } from '../../../store/settings'
import { useBlueprintOwnershipStore, isItemOwned } from '../../craftingCalculator/blueprintStore'
import { isRecipeVisible } from '../../../components/useOwnedRecipes'
import OwnershipBadge from '../../../components/OwnershipBadge'
import { statLabel } from '../statLabels'
import type { HullFrameDef, ShipPartDef, StatValue } from '../types'

function formatStatsBag(stats: Record<string, StatValue>): string {
  const entries = Object.entries(stats)
  if (entries.length === 0) return 'No stats exposed for this part in the source data'
  return entries.map(([k, sv]) => `${statLabel(k)}: ${sv.value}${sv.unit ? ' ' + sv.unit : ''}`).join(' · ')
}

export default function PartCatalog(): React.JSX.Element {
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
    HULL_FRAMES.filter((f) => (!f.hidden || showUnobtainable) && itemExists(f.itemName) && isRecipeVisible(isItemOwned(f.itemName), hideUnowned)).forEach((f) => {
      ;(groups[f.material] = groups[f.material] || []).push(f)
    })
    return groups
  }, [showUnobtainable, hideUnowned, ownedRecipeKeys])

  const partGroups = useMemo(() => {
    const groups: Record<string, ShipPartDef[]> = {}
    SHIP_PARTS.filter((p) => (!p.hidden || showUnobtainable) && itemExists(p.itemName) && isRecipeVisible(isItemOwned(p.itemName), hideUnowned)).forEach((p) => {
      ;(groups[p.category] = groups[p.category] || []).push(p)
    })
    return groups
  }, [showUnobtainable, hideUnowned, ownedRecipeKeys])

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

  return (
    <div className="part-catalog">
      <div className="plan-section-label">Hull</div>
      {Object.entries(hullGroups)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([material, frames]) => (
        <details className="part-category-group" key={'hull-' + material}>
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

      <div className="plan-section-label">Other Ship Parts</div>
      {Object.entries(partGroups)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([category, parts]) => (
        <details className="part-category-group" key={'cat-' + category}>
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
