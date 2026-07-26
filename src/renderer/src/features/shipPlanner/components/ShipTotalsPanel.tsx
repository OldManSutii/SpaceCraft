import { useMemo } from 'react'
import { useShipPlannerStore } from '../store'
import { computeShipTotals } from '../shipLogic'
import { useSendToCraftingPlan } from '../handoff'
import { useSettingsStore } from '../../../store/settings'
import { useBlueprintOwnershipStore } from '../../craftingCalculator/blueprintStore'
import { fmt } from '../../craftingCalculator/format'
import AddedPartsList from './AddedPartsList'

function Stat({ label, value }: { label: string; value: string }): React.JSX.Element {
  return (
    <div className="hull-stat">
      <span className="hull-stat-label">{label}</span>
      <span className="hull-stat-value">{value}</span>
    </div>
  )
}

export default function ShipTotalsPanel(): React.JSX.Element {
  const activeBuild = useShipPlannerStore((s) => s.activeBuild())
  const sendToCraftingPlan = useSendToCraftingPlan()
  const showUnobtainable = useSettingsStore((s) => s.showUnobtainable)
  const ownedRecipeKeys = useBlueprintOwnershipStore((s) => s.ownedRecipeKeys)

  // showUnobtainable/ownedRecipeKeys feed computeShipTotals indirectly
  // (materialsNeeded -> bestRecipeInputs -> bestOwnedRecipeIndex reads both
  // stores outside React's data flow), so they have to be explicit
  // dependencies here too.
  const t = useMemo(() => computeShipTotals(activeBuild.parts), [activeBuild.parts, showUnobtainable, ownedRecipeKeys])

  if (t.totalPieceCount === 0) {
    return <div className="plan-empty">No parts added yet — set a quantity on any part below to start budgeting a build.</div>
  }

  return (
    <div className="hull-totals">
      <div className="plan-section-label">Current Status</div>
      <div className="hull-totals-grid">
        <Stat label="Pieces" value={fmt(t.totalPieceCount)} />
        <Stat label="Requirement / Support" value={`${fmt(t.systemRequirements)} / ${fmt(t.systemSupport)}`} />
        <Stat label="System Efficiency" value={`${(t.systemEfficiency * 100).toFixed(1)}%`} />
        <Stat label="Integrity" value={`${t.integrityPercent.toFixed(1)}%`} />
        <Stat label="Ship Points" value={fmt(t.shipPoints)} />
        <Stat label="Hull" value={`${fmt(t.effectiveHull)} / ${fmt(t.hullRaw)}`} />
        <Stat label="Frame" value={fmt(t.raw.frame ?? 0)} />
        <Stat label="Weight" value={`${fmt(t.raw.weight ?? 0)} t`} />
      </div>
      {t.isUnderpowered && (
        <div className="hull-pending-note">Engine Force is below ship Weight — per the game's own part description, this ship won't be able to move.</div>
      )}

      <div className="plan-section-label">Heat</div>
      <div className="hull-totals-grid">
        <Stat label="Heat Capacity" value={`${fmt(t.raw.heatCapacity ?? 0)} MJ/K`} />
        <Stat label="Heat Interface" value={fmt(t.heatInterfaceShip)} />
        <Stat label="Heat Generated" value={`${fmt(t.heatGeneration)} MW`} />
        <Stat label="Heat Dissipated" value={`${fmt(t.heatDissipation)} MW`} />
        <Stat label="Engine Dissipation" value={fmt(t.engineHeatDissipation)} />
        <Stat label="Boost Heat / sec" value={`${fmt(t.boostHeatGeneration)} MW`} />
        <Stat label="Net Heat" value={`${fmt(t.netHeat)} MW`} />
      </div>

      <div className="plan-section-label">Power</div>
      <div className="hull-totals-grid">
        <Stat label="Production (Generators)" value={`${fmt(t.powerGenerationGenerators)} MA`} />
        <Stat label="Production (Solar)" value={`${fmt(t.powerGenerationSolar)} MA`} />
        <Stat label="Usage" value={`${fmt(t.powerUsage)} MA`} />
        <Stat label="Storage" value={`${fmt(t.powerStorage)} MAs`} />
      </div>

      <div className="plan-section-label">Engine</div>
      <div className="hull-totals-grid">
        <Stat label="Engine Force" value={`${fmt(t.engineForce)} t`} />
        <Stat label="Thrust (attenuated)" value={`${fmt(t.attenuatedThrust)} / ${fmt(t.raw.thrust ?? 0)} raw`} />
        <Stat label="Boost Thrust (attenuated)" value={`${fmt(t.attenuatedBoostThrust)} / ${fmt(t.raw.boostThrust ?? 0)} raw`} />
        <Stat label="Speed" value={t.maxSpeed.toFixed(2)} />
        <Stat label="Boost Speed" value={t.maxBoostSpeed.toFixed(2)} />
        <Stat label="Maneuverability" value={t.maneuverability.toFixed(2)} />
      </div>

      {(t.noStatsPieceCount > 0 || t.noCostDataPieceCount > 0) && (
        <div className="hull-pending-note">
          {t.noStatsPieceCount > 0 && <>{t.noStatsPieceCount} of {t.totalPieceCount} placed pieces have no stats in the source data — excluded from the totals above (their build cost still counts). </>}
          {t.noCostDataPieceCount > 0 && <>{t.noCostDataPieceCount} placed piece(s) have no crafting-cost data yet.</>}
        </div>
      )}

      <AddedPartsList parts={activeBuild.parts} />

      <div className="plan-section-label">Build cost</div>
      <div className="hull-cost-row">
        <span>
          ₵{fmt(t.totalCraftValue)} value · {fmt(t.totalCraftWeight)} SU
        </span>
        <button type="button" className="btn" onClick={sendToCraftingPlan}>
          Send materials to Crafting Plan
        </button>
      </div>
      <div className="hull-materials-list">
        {Object.entries(t.materialsNeeded).map(([name, qty]) => (
          <div className="hull-materials-row" key={name}>
            <span>{name}</span>
            <span>{fmt(qty)}×</span>
          </div>
        ))}
      </div>
    </div>
  )
}
