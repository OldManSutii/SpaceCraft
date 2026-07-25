import { useShipPlannerStore } from '../features/shipPlanner/store'
import BuildSelectorBar from '../features/shipPlanner/components/BuildSelectorBar'
import HullPieceCatalog from '../features/shipPlanner/components/HullPieceCatalog'
import HullTotalsPanel from '../features/shipPlanner/components/HullTotalsPanel'
import '../features/shipPlanner/shipPlanner.css'

export default function ShipPlannerView(): React.JSX.Element {
  const hydrated = useShipPlannerStore((s) => s.hydrated)

  if (!hydrated) {
    return (
      <div className="ship-planner-view wrap">
        <div className="eyebrow">SPACE CRAFT // SHIPWRIGHT DIVISION</div>
        <h1>Ship Planner</h1>
      </div>
    )
  }

  return (
    <div className="ship-planner-view wrap">
      <div className="eyebrow">SPACE CRAFT // SHIPWRIGHT DIVISION</div>
      <h1>Ship Planner</h1>
      <div className="subtitle">
        Hull assembly &amp; budget calculator — pick a combination of hull frame pieces and see the combined stats and build cost. Other ship systems
        (Engine, Weapon, Shield, Cockpit, and more) are already craftable in the Crafting Calculator; they&apos;ll join this planner once their stats are
        sourced.
      </div>

      <div className="plan-panel">
        <div className="plan-panel-header">
          <div className="plan-section-label">Ship Build</div>
          <BuildSelectorBar />
        </div>
        <HullTotalsPanel />
      </div>

      <HullPieceCatalog />
    </div>
  )
}
