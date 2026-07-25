import { useShipPlannerStore } from '../features/shipPlanner/store'
import BuildSelectorBar from '../features/shipPlanner/components/BuildSelectorBar'
import PartCatalog from '../features/shipPlanner/components/PartCatalog'
import ShipTotalsPanel from '../features/shipPlanner/components/ShipTotalsPanel'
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
        Pick any combination of Hull, Engine, Weapon, Shield, Cockpit, and other ship parts and see the combined stats, ship performance, and build
        cost — using the same rollup formulas the game itself uses, verified against the game's own data files.
      </div>

      <div className="plan-panel">
        <div className="plan-panel-header">
          <div className="plan-section-label">Ship Build</div>
          <BuildSelectorBar />
        </div>
        <ShipTotalsPanel />
      </div>

      <PartCatalog />
    </div>
  )
}
