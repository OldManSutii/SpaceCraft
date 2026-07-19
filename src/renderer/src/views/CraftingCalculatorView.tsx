import { useEffect, useState } from 'react'
import { useAppShell } from '../store/appShell'
import { useCraftingPlansStore } from '../features/craftingCalculator/store'
import TierGrid from '../features/craftingCalculator/components/TierGrid'
import CraftedLegend from '../features/craftingCalculator/components/CraftedLegend'
import RawMaterialsLegend from '../features/craftingCalculator/components/RawMaterialsLegend'
import PlanSummaryPanel from '../features/craftingCalculator/components/PlanSummaryPanel'
import PlanSelectorBar from '../features/craftingCalculator/components/PlanSelectorBar'
import { alertDialog } from '../lib/nativeDialogs'
import '../features/craftingCalculator/craftingCalculator.css'

export default function CraftingCalculatorView(): React.JSX.Element {
  const hydrated = useCraftingPlansStore((s) => s.hydrated)
  const importPlanFromMaterials = useCraftingPlansStore((s) => s.importPlanFromMaterials)

  // This view stays mounted even while another tab is active (see App.tsx),
  // so the effect must depend on pendingHandoff itself — not just run once
  // on mount — otherwise a hand-off that arrives after the initial mount
  // would never be consumed.
  const pendingHandoff = useAppShell((s) => s.pendingHandoff)
  const consumeHandoff = useAppShell((s) => s.consumeHandoff)

  const [searchQuery, setSearchQuery] = useState('')
  const [revealedCards, setRevealedCards] = useState<Set<string>>(new Set())

  useEffect(() => {
    if (!pendingHandoff || !hydrated) return
    const pending = consumeHandoff()
    if (!pending) return
    const { skipped } = importPlanFromMaterials(pending.name, pending.materials)
    if (skipped.length) {
      alertDialog(
        `Plan imported as "${pending.name}", but ${skipped.length} item(s) had no matching recipe-database entry and were skipped:\n${skipped.join(', ')}`
      )
    }
  }, [pendingHandoff, hydrated, consumeHandoff, importPlanFromMaterials])

  function handleJump(name: string): void {
    setRevealedCards((prev) => new Set(prev).add(name))
    // wait a tick for the card to actually mount before scrolling to it
    requestAnimationFrame(() => {
      const el = document.getElementById(`card-${name}`)
      if (!el) return
      el.scrollIntoView({ behavior: 'smooth', block: 'center' })
      el.classList.add('jump-highlight')
      setTimeout(() => el.classList.remove('jump-highlight'), 1400)
    })
  }

  function handleCollapse(name: string): void {
    setRevealedCards((prev) => {
      const next = new Set(prev)
      next.delete(name)
      return next
    })
  }

  if (!hydrated) {
    return (
      <div className="crafting-calculator-view wrap">
        <div className="eyebrow">SPACE CRAFT // FABRICATION DIVISION</div>
        <h1>Crafting Calculator</h1>
      </div>
    )
  }

  return (
    <div className="crafting-calculator-view wrap">
      <div className="eyebrow">SPACE CRAFT // FABRICATION DIVISION</div>
      <h1>Crafting Calculator</h1>
      <div className="subtitle">Recipe database and crafting-plan aggregator</div>

      <div className="plan-panel">
        <div className="plan-panel-header">
          <div className="plan-section-label">Crafting Plan</div>
          <PlanSelectorBar />
        </div>
        <PlanSummaryPanel onJump={handleJump} />
      </div>

      <div className="search-row">
        <input
          type="text"
          className="search-input"
          placeholder="Search items or ingredients…"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value.trim().toLowerCase())}
        />
      </div>

      <TierGrid searchQuery={searchQuery} revealedCards={revealedCards} onCollapse={handleCollapse} onJump={handleJump} />

      <CraftedLegend revealedCards={revealedCards} onToggle={(name) => (revealedCards.has(name) ? handleCollapse(name) : handleJump(name))} />
      <RawMaterialsLegend />
    </div>
  )
}
