import { useMemo, useState } from 'react'
import { useShipPlannerStore } from '../store'
import { computeShipTotals } from '../shipLogic'
import { useSendToCraftingPlan } from '../handoff'
import { useSettingsStore } from '../../../store/settings'
import { useBlueprintOwnershipStore } from '../../craftingCalculator/blueprintStore'
import { fmt } from '../../craftingCalculator/format'
import { itemValue, itemCraftWeight } from '../../../data/itemInfo'
import {
  isIntegrityCritical,
  isIntegrityWarning,
  isManeuverabilityWarning,
  isSystemSupportWarning,
  SHIP_ENVIRONMENTS,
  DEFAULT_SHIP_ENVIRONMENT,
  shipEnvironmentDisplayRange,
  resolveExternalTempC
} from '../shipFormulas'
import AddedPartsList from './AddedPartsList'
import AutoFillModal from './AutoFillModal'
import PatchLoadoutManager from './PatchLoadoutManager'

type StatStatus = 'critical' | 'warning' | undefined

function Stat({ label, value, status }: { label: string; value: string; status?: StatStatus }): React.JSX.Element {
  return (
    <div className={`hull-stat${status ? ` hull-stat--${status}` : ''}`}>
      <span className="hull-stat-label">{label}</span>
      <span className="hull-stat-value">{value}</span>
    </div>
  )
}

export default function ShipTotalsPanel(): React.JSX.Element {
  const activeBuild = useShipPlannerStore((s) => s.activeBuild())
  const setEnvironment = useShipPlannerStore((s) => s.setEnvironment)
  const setEnvironmentTempC = useShipPlannerStore((s) => s.setEnvironmentTempC)
  const setInMotion = useShipPlannerStore((s) => s.setInMotion)
  const sendToCraftingPlan = useSendToCraftingPlan()
  const showUnobtainable = useSettingsStore((s) => s.showUnobtainable)
  const ownedRecipeKeys = useBlueprintOwnershipStore((s) => s.ownedRecipeKeys)
  const [showAutoFill, setShowAutoFill] = useState(false)
  const [showPatchLoadout, setShowPatchLoadout] = useState(false)

  // showUnobtainable/ownedRecipeKeys feed computeShipTotals indirectly
  // (materialsNeeded -> bestRecipeInputs -> bestOwnedRecipeIndex reads both
  // stores outside React's data flow), so they have to be explicit
  // dependencies here too.
  const t = useMemo(
    () =>
      computeShipTotals(
        activeBuild.parts,
        activeBuild.patches ?? {},
        activeBuild.modeOverrides ?? {},
        activeBuild.activeOverrides ?? {},
        activeBuild.environment ?? DEFAULT_SHIP_ENVIRONMENT,
        activeBuild.environmentTempC,
        activeBuild.inMotion ?? false
      ),
    [activeBuild.parts, activeBuild.patches, activeBuild.modeOverrides, activeBuild.activeOverrides, activeBuild.environment, activeBuild.environmentTempC, activeBuild.inMotion, showUnobtainable, ownedRecipeKeys]
  )
  // Null for Space, which has no external temperature at all -- the input is
  // disabled there rather than hidden, so the row's layout doesn't jump.
  const externalTempC = resolveExternalTempC(activeBuild.environment ?? DEFAULT_SHIP_ENVIRONMENT, activeBuild.environmentTempC)
  const inMotion = activeBuild.inMotion ?? false
  const hasAddedParts = Object.values(activeBuild.parts).some((qty) => qty > 0)
  const materialRows = Object.entries(t.materialsNeeded)

  const systemSupportStatus: StatStatus = isSystemSupportWarning(t.systemSupport, t.systemRequirements)
    ? 'warning'
    : undefined
  const integrityStatus: StatStatus = isIntegrityCritical(t.integrityPercent)
    ? 'critical'
    : isIntegrityWarning(t.integrityPercent)
      ? 'warning'
      : undefined
  // Gated on the build being non-empty: maneuverability is 0 with nothing
  // placed, which is below the threshold but isn't a finding about the ship.
  const maneuverabilityStatus: StatStatus =
    hasAddedParts && isManeuverabilityWarning(t.maneuverability) ? 'warning' : undefined
  const decorationStatus: StatStatus = t.decorationPointsUsed > t.decorationCapacity ? 'critical' : undefined
  const moduleSlotStatus: StatStatus = t.moduleSlotsUsed > t.moduleSlotCapacity ? 'critical' : undefined
  // Any of the 5 Mining Laser stats being present at all means a Mining Laser is in the
  // build. Can't gate on just miningTier/miningPower: those two are only present in
  // Crude/Simple Mining Laser's `modes.mining` bag (DEFAULT_DUAL_MODE — see shipLogic.ts),
  // so a build with either of them switched to `attack` mode (ShipBuild.modeOverrides)
  // won't show them for that instance specifically, but the 3 patch-only loot-bonus stats
  // are unaffected by mode selection (they don't exist in any mode, so a patch introduces
  // them either way).
  const hasMiningLasers = [
    t.raw.miningTier,
    t.raw.miningPower,
    t.raw.miningLastYield,
    t.raw.miningOutputIncrease,
    t.raw.miningSecondaryChanceIncrease
  ].some((v) => v !== undefined)

  // One flex child, not two loose siblings: .plan-panel-header is
  // space-between, so as separate children the buttons spread apart and
  // Auto-Fill landed in the middle of the row. Grouped, they sit together at
  // the right with Auto-Fill outermost.
  const autoFillButton = (
    <div className="plan-header-actions">
      <button type="button" className="btn" onClick={sendToCraftingPlan}>
        📦 Crafting Plan
      </button>
      <button type="button" className="btn" onClick={() => setShowPatchLoadout(true)}>
        🧩 Patch Loadout
      </button>
      <button type="button" className="btn" onClick={() => setShowAutoFill(true)}>
        🎯 Auto-Fill
      </button>
    </div>
  )
  const autoFillModal = (
    <>
      {showAutoFill && <AutoFillModal onClose={() => setShowAutoFill(false)} />}
      {showPatchLoadout && <PatchLoadoutManager onClose={() => setShowPatchLoadout(false)} />}
    </>
  )

  if (t.totalPieceCount === 0) {
    return (
      <div className="hull-totals">
        <div className="plan-panel-header">
          <div className="plan-empty" style={{ flex: 1 }}>No parts added yet — set a quantity on any part below to start budgeting a build, or let Auto-Fill build one for you.</div>
          {autoFillButton}
        </div>
        {autoFillModal}
      </div>
    )
  }

  return (
    <div className="hull-totals">
      <div className="plan-panel-header">
        <div className="plan-section-label">Current Status</div>
        {autoFillButton}
      </div>
      {autoFillModal}
      <div className="hull-totals-grid">
        <Stat label="Pieces" value={fmt(t.totalPieceCount)} />
        <Stat label="Requirement / Support" value={`${fmt(t.systemRequirements)} / ${fmt(t.systemSupport)}`} status={systemSupportStatus} />
        <Stat label="System Efficiency" value={`${(t.systemEfficiency * 100).toFixed(1)}%`} status={systemSupportStatus} />
        <Stat label="Integrity" value={`${t.integrityPercent.toFixed(1)}%`} status={integrityStatus} />
        <Stat label="Ship Points" value={fmt(t.shipPoints)} />
        <Stat label="Hull" value={`${fmt(t.effectiveHull)} / ${fmt(t.hullRaw)}`} />
        <Stat label="Frame" value={fmt(t.raw.frame ?? 0)} />
        <Stat label="Weight" value={`${fmt(t.raw.weight ?? 0)} t`} />
        <Stat label="Decoration" value={`${fmt(t.decorationPointsUsed)} / ${fmt(t.decorationCapacity)} DP`} status={decorationStatus} />
        <Stat label="Module Slots" value={`${fmt(t.moduleSlotsUsed)} / ${fmt(t.moduleSlotCapacity)}`} status={moduleSlotStatus} />
      </div>
      {t.isUnderpowered && (
        <div className="hull-pending-note">Engine Force is below ship Weight — per the game's own part description, this ship won't be able to move.</div>
      )}
      {t.validityIssues.length > 0 && (
        <div className="hull-invalid-note">
          <div className="hull-invalid-note-title">This build can't be saved as a ship in-game:</div>
          <ul>
            {t.validityIssues.map((issue) => (
              <li key={issue.id}>{issue.message}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="plan-panel-header">
        <div className="plan-section-label">Heat</div>
        <div className="ship-environment-picker">
          <span>Environment:</span>
          {SHIP_ENVIRONMENTS.map((env) => {
            const range = shipEnvironmentDisplayRange(env.id)
            const selected = (activeBuild.environment ?? DEFAULT_SHIP_ENVIRONMENT) === env.id
            return (
              <button
                key={env.id}
                type="button"
                className={`env-preset-btn${selected ? ' active' : ''}`}
                aria-pressed={selected}
                title={
                  range
                    ? `${env.label} planets run ${range.min} to ${range.max}°C. Sets the temperature to this band's worst case — type an exact reading over it for a specific planet.`
                    : `${env.label} has no external temperature — the ship settles toward its own neutral point.`
                }
                onClick={() => setEnvironment(env.id)}
              >
                {env.label}
              </button>
            )
          })}
          <label className="env-temp-field">
            <input
              type="number"
              step={1}
              aria-label="External temperature in °C"
              title="The planet's actual temperature, as read in-game. Planets in the same band differ a lot, and it changes with altitude — an exact reading models a specific trip far better than the band alone."
              disabled={externalTempC === null}
              value={externalTempC ?? ''}
              placeholder="n/a"
              onChange={(e) => {
                const v = parseFloat(e.target.value)
                setEnvironmentTempC(Number.isFinite(v) ? v : undefined)
              }}
            />
            <span className="env-temp-unit">°C</span>
          </label>
          <button
            type="button"
            className={`env-motion-btn${inMotion ? ' active' : ''}`}
            aria-pressed={inMotion}
            title={
              inMotion
                ? 'Engines running: their Engine Heat Dissipation counts toward cooling. Click for stationary.'
                : "Stationary: engines contribute no cooling, matching in-game readings taken parked. Click for in motion."
            }
            onClick={() => setInMotion(!inMotion)}
          >
            {inMotion ? 'In motion' : 'Stationary'}
          </button>
        </div>
      </div>
      <div className="hull-totals-grid">
        <Stat label="Heat Capacity" value={`${fmt(t.raw.heatCapacity ?? 0)} MJ/K`} />
        <Stat label="Heat Interface" value={fmt(t.heatInterfaceShip)} />
        <Stat label="Heat Generated" value={`${fmt(t.heatGeneration)} MW`} />
        <Stat label="Heat Dissipated" value={`${fmt(t.heatDissipation)} MW`} />
        <Stat label="Engine Dissipation" value={fmt(t.engineHeatDissipation)} />
        <Stat label="Boost Heat / sec" value={`${fmt(t.boostHeatGeneration)} MW`} />
        <Stat label="Net Heat" value={`${fmt(t.netHeat)} MW`} />
        <Stat label="Heat Change / sec" value={fmt(t.heatChangePerSecond)} />
        <Stat label="Temperature Change / sec" value={`${t.temperatureChangePerSecond >= 0 ? '+' : ''}${t.temperatureChangePerSecond.toFixed(2)}°C`} />
        <Stat
          label="Time to Overheat"
          value={t.timeToOverheatSeconds === null ? 'Never' : `${t.timeToOverheatSeconds.toFixed(1)}s`}
          status={t.timeToOverheatSeconds === null ? undefined : 'warning'}
        />
        <Stat
          label="Time to Critical Heat"
          value={t.timeToCriticalHeatSeconds === null ? 'Never' : `${t.timeToCriticalHeatSeconds.toFixed(1)}s`}
          status={t.timeToCriticalHeatSeconds === null ? undefined : 'critical'}
        />
        <Stat
          label="Time to Cold"
          value={t.timeToColdSeconds === null ? 'Never' : `${t.timeToColdSeconds.toFixed(1)}s`}
          status={t.timeToColdSeconds === null ? undefined : 'warning'}
        />
        <Stat
          label="Time to Critical Cold"
          value={t.timeToCriticalColdSeconds === null ? 'Never' : `${t.timeToCriticalColdSeconds.toFixed(1)}s`}
          status={t.timeToCriticalColdSeconds === null ? undefined : 'critical'}
        />
      </div>

      <div className="plan-section-label">Power</div>
      <div className="hull-totals-grid">
        <Stat label="Production (Generators)" value={`${fmt(t.powerGenerationGenerators)} MA`} />
        <Stat label="Production (Solar)" value={`${fmt(t.powerGenerationSolar)} MA`} />
        <Stat label="Usage (Engines)" value={`${fmt(t.powerUsageEngines)} MA`} />
        <Stat label="Usage (Boost)" value={`${fmt(t.powerUsageBoost)} MA`} />
        <Stat label="Usage (Mining Lasers)" value={`${fmt(t.powerUsageMiningLasers)} MA`} />
        <Stat label="Usage (Shield Regen)" value={`${fmt(t.powerUsageShieldRegen)} MA`} />
        <Stat label="Usage (Other Modules)" value={`${fmt(t.powerUsageOtherModules)} MA`} />
        <Stat label="Usage (Total)" value={`${fmt(t.powerUsage)} MA`} />
        <Stat label="Storage" value={`${fmt(t.powerStorage)} MAs`} />
      </div>

      <div className="plan-section-label">Engine</div>
      <div className="hull-totals-grid">
        <Stat label="Engine Force" value={`${fmt(t.engineForce)} t`} status={t.isUnderpowered ? 'critical' : undefined} />
        <Stat label="Thrust (attenuated)" value={`${fmt(t.attenuatedThrust)} / ${fmt(t.raw.thrust ?? 0)} raw`} />
        <Stat label="Boost Thrust (attenuated)" value={`${fmt(t.attenuatedBoostThrust)} / ${fmt(t.raw.boostThrust ?? 0)} raw`} />
        <Stat label="Speed" value={t.maxSpeed.toFixed(2)} />
        <Stat label="Boost Speed" value={t.maxBoostSpeed.toFixed(2)} />
        <Stat label="Maneuverability" value={t.maneuverability.toFixed(2)} status={maneuverabilityStatus} />
      </div>

      {hasMiningLasers && (
        <>
          <div className="plan-section-label">Mining</div>
          <div className="hull-totals-grid">
            <Stat label="Mining Tier" value={fmt(t.raw.miningTier ?? 0)} />
            <Stat label="Mining Power" value={`${fmt(t.raw.miningPower ?? 0)} MJ`} />
            <Stat label="Last Yield" value={`+${fmt(t.raw.miningLastYield ?? 0)}`} />
            <Stat label="Increased Output" value={`+${fmt(t.raw.miningOutputIncrease ?? 0)}%`} />
            <Stat label="Rare Find Probability" value={`+${fmt(t.raw.miningSecondaryChanceIncrease ?? 0)}%`} />
          </div>
        </>
      )}

      {(t.noStatsPieceCount > 0 || t.noCostDataPieceCount > 0) && (
        <div className="hull-pending-note">
          {t.noStatsPieceCount > 0 && <>{t.noStatsPieceCount} of {t.totalPieceCount} placed pieces have no stats in the source data — excluded from the totals above (their build cost still counts). </>}
          {t.noCostDataPieceCount > 0 && <>{t.noCostDataPieceCount} placed piece(s) have no crafting-cost data yet.</>}
        </div>
      )}

      {hasAddedParts && (
        <details className="plan-collapsible" open>
          <summary className="plan-section-label">Added Parts</summary>
          <AddedPartsList parts={activeBuild.parts} />
        </details>
      )}

      <details className="plan-collapsible" open>
        <summary className="plan-section-label">Build cost</summary>
        <div className="hull-cost-row">
          <span className="hull-cost-summary">
            ₵{fmt(t.totalCraftValue)} <span className="unit">value</span> ·{' '}
            {fmt(t.totalCraftWeight)} <span className="unit">SU</span>
          </span>
        </div>
        <div className="plan-mats-table">
          {materialRows.length > 0 && (
            <div className="plan-row plan-header-row">
              <span className="plan-cell name" />
              <span className="plan-cell qty">Qty</span>
              <span className="plan-cell val">Value</span>
              <span className="plan-cell wt">Weight</span>
            </div>
          )}
          {materialRows.length === 0 ? (
            <div className="plan-empty">No materials needed.</div>
          ) : (
            materialRows.map(([name, qty]) => (
              <div className="plan-row" key={name}>
                <span className="plan-cell name">{name}</span>
                <span className="plan-cell qty">{fmt(qty)}×</span>
                <span className="plan-cell val">₵{fmt(itemValue(name) * qty)}</span>
                <span className="plan-cell wt">{fmt(itemCraftWeight(name) * qty)} SU</span>
              </div>
            ))
          )}
          {materialRows.length > 0 && (
            <div className="plan-row plan-total-row">
              <span className="plan-cell name">Total</span>
              <span className="plan-cell qty" />
              <span className="plan-cell val">₵{fmt(t.totalCraftValue)}</span>
              <span className="plan-cell wt">{fmt(t.totalCraftWeight)} SU</span>
            </div>
          )}
        </div>
      </details>
    </div>
  )
}
