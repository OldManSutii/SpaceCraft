import { useMemo, useState } from 'react'
import { useShipPlannerStore } from '../store'
import { computeShipTotals } from '../shipLogic'
import { useSendToCraftingPlan } from '../handoff'
import { useSettingsStore } from '../../../store/settings'
import { useBlueprintOwnershipStore } from '../../craftingCalculator/blueprintStore'
import { fmt, formatDuration } from '../../craftingCalculator/format'
import { itemValue, itemCraftWeight } from '../../../data/itemInfo'
import { SHIP_PARTS_BY_KEY } from '../data'
import { SHIP_SYSTEM_GROUPS } from '../shipLogic'
import {
  isIntegrityCritical,
  isIntegrityWarning,
  isManeuverabilityWarning,
  isSystemSupportWarning,
  SHIP_ENVIRONMENTS,
  DEFAULT_SHIP_ENVIRONMENT,
  shipEnvironmentDisplayRange,
  resolveExternalTempC,
  smartRound,
  constFmt
} from '../shipFormulas'
import AddedPartsList from './AddedPartsList'
import AutoFillModal from './AutoFillModal'
import PatchLoadoutManager from './PatchLoadoutManager'
import ModulePowerBreakdown from './ModulePowerBreakdown'

type StatStatus = 'critical' | 'warning' | undefined

/** Raw mode's display: the unrounded computed value, comma-grouped, no game display rule applied -- up to 4 decimals, enough to show the precision a game reading was checked against without an unreadable float tail. */
function rawFmt(v: number): string {
  return v.toLocaleString(undefined, { maximumFractionDigits: 4 })
}

/**
 * A stat's display string, honoring the Raw/In-Game toggle. `kind` selects
 * which confirmed game display rule applies in "In-Game" mode -- `'smart'`
 * for smartRound() (Agility, System Efficiency, Ship Temperature), `'const'`
 * (the default) for constFmt() (everything else this toggle covers), or
 * `'floor'` for Heat Interface's confirmed plain floor (see its own
 * `<Stat>` below) -- see shipFormulas.ts for what each rule actually does
 * and how all three were confirmed against real readings.
 */
function dv(raw: number, showRaw: boolean, kind: 'smart' | 'const' | 'floor' = 'const'): string {
  if (showRaw) return rawFmt(raw)
  if (kind === 'floor') return fmt(Math.floor(raw))
  return kind === 'smart' ? fmt(smartRound(raw)) : constFmt(raw)
}

/**
 * `onClick` turns the whole card into a button — used by Other Modules,
 * which is a residual total worth being able to open up.
 */
function Stat({
  label,
  value,
  status,
  onClick
}: {
  label: string
  value: string
  status?: StatStatus
  onClick?: () => void
}): React.JSX.Element {
  const className = `hull-stat${status ? ` hull-stat--${status}` : ''}${onClick ? ' hull-stat--clickable' : ''}`
  const body = (
    <>
      <span className="hull-stat-label">{label}</span>
      <span className="hull-stat-value">{value}</span>
    </>
  )
  if (onClick) {
    return (
      <button type="button" className={className} onClick={onClick} title="Show the per-module breakdown">
        {body}
      </button>
    )
  }
  return <div className={className}>{body}</div>
}

export default function ShipTotalsPanel(): React.JSX.Element {
  const activeBuild = useShipPlannerStore((s) => s.activeBuild())
  const setEnvironment = useShipPlannerStore((s) => s.setEnvironment)
  const setEnvironmentTempC = useShipPlannerStore((s) => s.setEnvironmentTempC)
  const setInMotion = useShipPlannerStore((s) => s.setInMotion)
  const setBoosting = useShipPlannerStore((s) => s.setBoosting)
  const setPartsActive = useShipPlannerStore((s) => s.setPartsActive)
  const sendToCraftingPlan = useSendToCraftingPlan()
  const showUnobtainable = useSettingsStore((s) => s.showUnobtainable)
  const showRawStats = useSettingsStore((s) => s.showRawStats)
  const setShowRawStats = useSettingsStore((s) => s.setShowRawStats)
  const ownedRecipeKeys = useBlueprintOwnershipStore((s) => s.ownedRecipeKeys)
  const [showAutoFill, setShowAutoFill] = useState(false)
  const [showPatchLoadout, setShowPatchLoadout] = useState(false)
  const [showModulePower, setShowModulePower] = useState(false)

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
        activeBuild.inMotion ?? false,
        activeBuild.boosting ?? false
      ),
    [activeBuild.parts, activeBuild.patches, activeBuild.modeOverrides, activeBuild.activeOverrides, activeBuild.environment, activeBuild.environmentTempC, activeBuild.inMotion, activeBuild.boosting, showUnobtainable, ownedRecipeKeys]
  )
  // Null for Space, which has no external temperature at all -- the input is
  // disabled there rather than hidden, so the row's layout doesn't jump.
  const externalTempC = resolveExternalTempC(activeBuild.environment ?? DEFAULT_SHIP_ENVIRONMENT, activeBuild.environmentTempC)
  const inMotion = activeBuild.inMotion ?? false
  const boosting = activeBuild.boosting ?? false
  const hasAddedParts = Object.values(activeBuild.parts).some((qty) => qty > 0)

  // Whole-system toggles: one button per group of part categories, showing
  // only the groups this build actually carries. A group reads as on when
  // every one of its placed parts is on, so clicking it once always takes
  // the whole group to a single known state rather than inverting a mixture.
  const systemGroups = useMemo(() => {
    const activeOverrides = activeBuild.activeOverrides ?? {}
    return SHIP_SYSTEM_GROUPS.map((group) => {
      const partKeys = Object.entries(activeBuild.parts)
        .filter(([key, qty]) => qty > 0 && group.categories.includes(SHIP_PARTS_BY_KEY[key]?.category as never))
        .map(([key]) => key)
      return { ...group, partKeys, on: partKeys.length > 0 && partKeys.every((key) => activeOverrides[key] !== false) }
    }).filter((group) => group.partKeys.length > 0)
  }, [activeBuild.parts, activeBuild.activeOverrides])
  const materialRows = Object.entries(t.materialsNeeded).sort(([a], [b]) => a.localeCompare(b, undefined, { sensitivity: 'base' }))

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
  // Where the ship ends up relative to the same ladder the Time to ...
  // cards report against, so the settled figure carries its own verdict
  // rather than needing to be read against them.
  const shipTemperatureStatus: StatStatus =
    t.settleTemperatureC === null
      ? 'critical' // no balance point at all: heat rises without bound
      : t.timeToCriticalHeatSeconds !== null
        ? 'critical'
        : t.timeToOverheatSeconds !== null || t.timeToColdSeconds !== null
          ? 'warning'
          : undefined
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
      <button
        type="button"
        className="btn"
        onClick={() => setShowRawStats(!showRawStats)}
        title={
          showRawStats
            ? 'Showing the unrounded computed value for every stat with a confirmed game display transform. Click to show what the game itself displays.'
            : "Showing what the game itself displays (e.g. Maneuverability's 37.9549 rounds to 38.0). Click to show the raw, unrounded value instead — useful for spotting a display-rule mismatch against a real reading."
        }
      >
        {showRawStats ? '🔍 Raw' : '🎮 In-Game'}
      </button>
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
        <div className="plan-section-label">Hull Status</div>
        {autoFillButton}
      </div>
      {autoFillModal}
      <div className="hull-totals-grid">
        <Stat label="Pieces" value={fmt(t.totalPieceCount)} />
        <Stat label="Requirement / Support" value={`${fmt(t.systemRequirements)} / ${fmt(t.systemSupport)}`} status={systemSupportStatus} />
        {/* Floored to a whole percent via smartRound(), not shown to a decimal --
            confirmed from the same attribute_display.csv format_branch as Agility.
            65.8527% and 65.05% both read "65%" in game; this planner previously
            showed the first as "65.9%", a decimal precision the game never displays. */}
        <Stat label="System Efficiency" value={`${dv(t.systemEfficiency * 100, showRawStats, 'smart')}%`} status={systemSupportStatus} />
        {/* constFmt(), not a fixed 1dp -- Integrity's decimal count is magnitude-dependent
            (a healthy 197% needs 2dp, not 1) same as every other Const.fmt(precision 3)
            stat below. A fixed .toFixed(1) only looked right at this ship's own 25.5%. */}
        <Stat label="Integrity" value={`${dv(t.integrityPercent, showRawStats)}%`} status={integrityStatus} />
        <Stat label="Ship Points" value={fmt(t.shipPoints)} />
        <Stat label="Hull" value={`${fmt(t.effectiveHull)} / ${fmt(t.hullRaw)}`} />
        <Stat label="Frame" value={fmt(t.raw.frame ?? 0)} />
        <Stat label="Solid Storage" value={`${dv(t.solidStorage, showRawStats)} su`} />
        <Stat label="Fluid Storage" value={`${dv(t.fluidStorage, showRawStats)} L`} />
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
        </div>
      </div>
      <div className="hull-totals-grid">
        {/* smartRound(), not a decimal -- Temperature's own format_branch is
            smartRound -> integer, same family as Agility/System Efficiency,
            confirmed from attribute_display.csv. */}
        <Stat
          label="Ship Temperature"
          value={t.settleTemperatureC === null ? '—' : `${dv(t.settleTemperatureC, showRawStats, 'smart')}°C`}
          status={shipTemperatureStatus}
        />
        <Stat label="Heat Capacity" value={`${fmt(t.raw.heatCapacity ?? 0)} MJ/K`} />
        {/* Floored, not rounded: the game itself shows Heat Interface as a
            whole number, and a planner reading 58,506 against an in-game
            58,505 sends you looking for a data bug that isn't there. Only
            the display is floored — every calculation uses the full value. */}
        <Stat label="Heat Interface" value={dv(t.heatInterfaceShip, showRawStats, 'floor')} />
        <Stat label="Heat Generated" value={`${fmt(t.heatGeneration)} MW`} />
        <Stat label="Heat Dissipated" value={`${dv(t.heatDissipation, showRawStats)} MW`} />
        <Stat label="Engine Dissipation" value={dv(t.engineHeatDissipation, showRawStats)} />
        <Stat label="Boost Heat / sec" value={`${dv(t.boostHeatGeneration, showRawStats)} MW`} />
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

      <div className="plan-panel-header">
        <div className="plan-section-label">Power</div>
        {/* What the ship is *doing* belongs with the power budget, not with
            the environment: every one of these switches changes both the
            draw below and (for the lasers, via their active-tool heat, and
            the engines, via their dissipation) the heat figures above. */}
        <div className="ship-systems-picker">
          <span>Running:</span>
          <button
            type="button"
            className={`env-motion-btn${inMotion ? ' active' : ''}`}
            aria-pressed={inMotion}
            title="Engines running: they draw power, and their Engine Heat Dissipation counts toward cooling. Parked, they do neither — which is what in-game readings taken stationary reflect."
            onClick={() => setInMotion(!inMotion)}
          >
            Engines
          </button>
          <button
            type="button"
            className={`env-motion-btn${boosting ? ' active' : ''}`}
            aria-pressed={boosting}
            title="Boosters firing: they draw boost power and add their Booster Heat Generation to the ship's heat. Boosters need the engines, so switching these on switches the engines on too."
            onClick={() => setBoosting(!boosting)}
          >
            Boosters
          </button>
          {systemGroups.map((group) => (
            <button
              key={group.id}
              type="button"
              className={`env-motion-btn${group.on ? ' active' : ''}`}
              aria-pressed={group.on}
              title={`Switch all ${group.partKeys.length} placed ${group.label.toLowerCase()} ${group.on ? 'off' : 'on'}.`}
              onClick={() => setPartsActive(group.partKeys, !group.on)}
            >
              {group.label}
            </button>
          ))}
        </div>
      </div>
      <div className="hull-totals-grid">
        <Stat label="Generators" value={`${fmt(t.powerGenerationGenerators)} MA`} />
        <Stat label="Solar" value={`${fmt(t.powerGenerationSolar)} MA`} />
        <Stat label="Engine / Boosted" value={`${dv(t.powerUsageEngines, showRawStats)} / ${dv(t.powerUsageBoost, showRawStats)} MA`} />
        <Stat label="Mining Lasers" value={`${fmt(t.powerUsageMiningLasers)} MA`} />
        {/* Regen matches a confirmed, unambiguous attribute (RegenPowerConsumption) -- Shield's
            own match (ShieldMaxCharge) is flagged uncertain, so only Regen honors the toggle here. */}
        <Stat label="Shield / Regen" value={`${fmt(t.powerUsageShields)} / ${dv(t.powerUsageShieldRegen, showRawStats)} MA`} />
        <Stat
          label="Other Modules"
          value={`${fmt(t.powerUsageOtherModules)} MA`}
          onClick={() => setShowModulePower(true)}
        />
        <Stat label="Total Usage" value={`${fmt(t.powerUsage)} MA`} />
        <Stat label="Storage" value={`${fmt(t.powerStorage)} MAs`} />
        <Stat
          label="Time until Empty"
          value={t.batteryRuntimeSeconds === null ? 'Never' : formatDuration(t.batteryRuntimeSeconds)}
        />
        <Stat label="Max Charge Speed" value={`${dv(t.batteryChargeSpeed, showRawStats)} MA`} />
        <Stat
          label="Theoretical Efficiency"
          value={t.batteryEfficiency === null ? '—' : `${dv(t.batteryEfficiency * 100, showRawStats)}%`}
        />
        <Stat
          label="Self-Discharge"
          value={t.batterySelfDischarge === null ? '—' : `${dv(t.batterySelfDischarge * 100, showRawStats)}% / s`}
        />
      </div>
      {showModulePower && (
        <ModulePowerBreakdown
          rows={t.powerUsageOtherModulesBreakdown}
          total={t.powerUsageOtherModules}
          onClose={() => setShowModulePower(false)}
        />
      )}

      <div className="plan-section-label">Engine</div>
      <div className="hull-totals-grid">
        <Stat label="Weight / Force" value={`${dv(t.raw.weight ?? 0, showRawStats)} / ${dv(t.engineForce, showRawStats)}`} status={t.isUnderpowered ? 'critical' : undefined} />
        {/* Attenuated first, raw in brackets — the attenuated pair is what
            the ship actually delivers, the raw sum is only there to show how
            much the multi-engine 0.8^i rule is costing. */}
        <Stat
          label="Thrust / Boost (raw)"
          value={`${dv(t.attenuatedThrust, showRawStats)} / ${dv(t.attenuatedBoostThrust, showRawStats)} (${dv(t.raw.thrust ?? 0, showRawStats)} / ${dv(t.raw.boostThrust ?? 0, showRawStats)})`}
        />
        <Stat label="Speed / Boosted" value={`${dv(t.maxSpeed, showRawStats)} / ${dv(t.maxBoostSpeed, showRawStats)}`} />
        {/* constFmt(), the game's magnitude-dependent Const.fmt(precision 3) branch --
            NOT smartRound (smartRound(37.9549) is 37, but a real ship's Maneuverability
            of 37.9549 reads 38 in-game; constFmt gives the correct 38.0). The trailing
            ".0" is what the decompiled rule predicts for a value that rounds to a whole
            number (see constFmt()'s own doc comment) -- the one real "38" reading this
            was checked against didn't confirm whether the trailing zero is actually
            shown in-game or was just dropped when reported. If a future reading shows
            a bare "38" with certainty, that's the one loose end left to chase here --
            the Raw toggle above shows the true 37.9549 either way. */}
        <Stat label="Maneuverability" value={dv(t.maneuverability, showRawStats)} status={maneuverabilityStatus} />
        {/* The game's own attribute sheet flags CurrentAgility_Display as
            DisplayInt, but the actual display rule is smartRound(), not
            Math.round() -- a below-1 value (Agility is routinely negative)
            is ceiling'd, not rounded-to-nearest, so -12.79 shows as -12, not
            -13. See smartRound()'s own doc comment for the mis-record this
            corrected. It's a difference, not a score, hence routinely
            negative on a heavy ship. */}
        <Stat label="Agility" value={dv(t.agility, showRawStats, 'smart')} />
        {/* Absent, not blank, until the engine response curve is calibrated —
            an always-empty card is worse than no card. constFmt(), the same
            magnitude-dependent branch as Maneuverability -- the audit that
            confirmed this stat's format_branch tested against accelFactor
            (1.102893), not this field's own accelerationTime value; the two
            are different numbers (see accelFactor()'s doc comment), so that
            example wasn't used verbatim here, only the underlying rule. */}
        {t.accelerationTime !== null && <Stat label="Acceleration Time" value={`${dv(t.accelerationTime, showRawStats)}s`} />}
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
