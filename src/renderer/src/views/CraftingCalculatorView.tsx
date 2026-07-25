import { useEffect, useState } from 'react'
import { useAppShell } from '../store/appShell'
import { useCraftingPlansStore } from '../features/craftingCalculator/store'
import TierGrid from '../features/craftingCalculator/components/TierGrid'
import CraftedLegend from '../features/craftingCalculator/components/CraftedLegend'
import RawMaterialsLegend from '../features/craftingCalculator/components/RawMaterialsLegend'
import PlanSummaryPanel from '../features/craftingCalculator/components/PlanSummaryPanel'
import PlanSelectorBar from '../features/craftingCalculator/components/PlanSelectorBar'
import HideUnownedToggle from '../components/HideUnownedToggle'
import BlueprintManager from '../components/BlueprintManager'
import { syncMachineCountsFromActiveBases } from '../store/machineSync'
import { alertDialog } from '../lib/nativeDialogs'
import '../features/craftingCalculator/craftingCalculator.css'

export default function CraftingCalculatorView(): React.JSX.Element {
  const hydrated = useCraftingPlansStore((s) => s.hydrated)
  const importPlanFromMaterials = useCraftingPlansStore((s) => s.importPlanFromMaterials)
  const flagged = useCraftingPlansStore((s) => s.activeState().flagged)
  const breakdownEnabled = useCraftingPlansStore((s) => s.activeState().breakdownEnabled)
  const setAllBreakdown = useCraftingPlansStore((s) => s.setAllBreakdown)

  // This view stays mounted even while another tab is active (see App.tsx),
  // so the effect must depend on pendingHandoff itself — not just run once
  // on mount — otherwise a hand-off that arrives after the initial mount
  // would never be consumed.
  const pendingHandoff = useAppShell((s) => s.pendingHandoff)
  const consumeHandoff = useAppShell((s) => s.consumeHandoff)

  const [searchQuery, setSearchQuery] = useState('')
  const [revealedCards, setRevealedCards] = useState<Set<string>>(new Set())
  const [blueprintManagerOpen, setBlueprintManagerOpen] = useState(false)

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

  // "All shown" means every flagged (in-plan) item's card is revealed and
  // its breakdown is expanded — the button flips both together, scoped only
  // to plan items, leaving any other manually-revealed card untouched.
  const allPlanCardsShown =
    flagged.length > 0 && flagged.every((name) => revealedCards.has(name) && breakdownEnabled.includes(name))

  function toggleAllPlanCards(): void {
    const show = !allPlanCardsShown
    setRevealedCards((prev) => {
      const next = new Set(prev)
      flagged.forEach((name) => (show ? next.add(name) : next.delete(name)))
      return next
    })
    setAllBreakdown(show)
  }

  function handleSyncFromActiveBases(): void {
    const { synced } = syncMachineCountsFromActiveBases()
    const machines = Object.entries(synced)
    if (machines.length === 0) {
      alertDialog('No active bases with matching crafting machines found — mark a layout "Active base" in the Base Planner first.')
      return
    }
    alertDialog(`Synced machine counts from active bases:\n${machines.map(([m, q]) => `${m}: ${q}`).join('\n')}`)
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
          <button
            type="button"
            className="btn"
            disabled={flagged.length === 0}
            onClick={toggleAllPlanCards}
            title={allPlanCardsShown ? 'Hide every card and breakdown for the current plan' : 'Show every card and breakdown for the current plan'}
          >
            {allPlanCardsShown ? 'Hide all plan cards' : 'Show all plan cards'}
          </button>
          <button
            type="button"
            className="btn"
            onClick={handleSyncFromActiveBases}
            title="Overwrite machine counts here with the buildings placed in Base Planner layouts marked 'Active base'"
          >
            Sync from active bases
          </button>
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
          onChange={(e) => setSearchQuery(e.target.value.toLowerCase())}
        />
      </div>

      <div className="blueprint-toolbar-row">
        <HideUnownedToggle />
        <button type="button" className="btn" onClick={() => setBlueprintManagerOpen(true)}>
          Manage Blueprints
        </button>
      </div>

      <TierGrid searchQuery={searchQuery} revealedCards={revealedCards} onCollapse={handleCollapse} onJump={handleJump} />

      <CraftedLegend revealedCards={revealedCards} onToggle={(name) => (revealedCards.has(name) ? handleCollapse(name) : handleJump(name))} />
      <RawMaterialsLegend />
      {blueprintManagerOpen && <BlueprintManager onClose={() => setBlueprintManagerOpen(false)} />}
    </div>
  )
}
