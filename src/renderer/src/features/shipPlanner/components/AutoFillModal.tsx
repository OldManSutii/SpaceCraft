import { useMemo, useRef, useState } from 'react'
import { useShipPlannerStore } from '../store'
import {
  runAutoFillSearchSteps,
  type AutoFillGoal,
  type AutoFillProgress,
  type AutoFillSearchResult,
  type GoalConstraint,
  type RatioConstraint
} from '../shipOptimizer'
import { GOAL_STATS, goalStatLabel, getGoalStatValue } from '../shipGoalStats'
import { displayNameFor } from './AddedPartsList'

/**
 * How long the search is allowed to keep restarting for. Raising the
 * per-descent iteration cap does nothing (a descent converges and stops on
 * its own — see shipOptimizer.ts's runAutoFillSearch doc comment), so the
 * only knob that actually buys a better result is how many perturbed
 * restarts get tried, which is bounded by wall-clock time rather than an
 * abstract iteration count the player has no intuition for.
 */
const EFFORT_PRESETS = [
  { id: 'quick', label: 'Quick (~2s)', timeBudgetMs: 2000 },
  { id: 'standard', label: 'Standard (~15s)', timeBudgetMs: 15000 },
  { id: 'thorough', label: 'Thorough (~60s)', timeBudgetMs: 60000 },
  { id: 'exhaustive', label: 'Exhaustive (~5 min)', timeBudgetMs: 300000 },
  /**
   * No deadline at all — runs until stopped. `Infinity` needs no special
   * handling in the search itself: every bound there is a `Date.now() >= x`
   * comparison, which is simply never true against `startedAt + Infinity`.
   * The restart cap does have to be lifted alongside it, or the run would
   * quietly end after 100,000 loadouts rather than on the player's word.
   */
  { id: 'unlimited', label: 'Unlimited (runs until you stop it)', timeBudgetMs: Number.POSITIVE_INFINITY }
] as const
type EffortId = (typeof EFFORT_PRESETS)[number]['id']

/** Elapsed time for the progress line. Seconds alone stop being readable well before the 5-minute preset, let alone an unlimited run. */
function formatElapsed(ms: number): string {
  const total = Math.floor(ms / 1000)
  if (total < 60) return `${(ms / 1000).toFixed(1)}s`
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const sec = total % 60
  const pad = (n: number): string => String(n).padStart(2, '0')
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`
}

const POWER_RATIO_PRESET: RatioConstraint = {
  numeratorKeys: ['powerGenerationTotal'],
  denominatorKeys: ['powerUsageEngines', 'powerUsageBoost'],
  op: '>=',
  percentValue: 100
}
const HEAT_RATIO_PRESET: RatioConstraint = {
  numeratorKeys: ['heatDissipation'],
  denominatorKeys: ['heatGeneration'],
  op: '>=',
  percentValue: 80
}

/**
 * Goal-directed Auto-Fill: pick one stat to maximize/minimize plus any
 * number of threshold constraints on other stats (see shipGoalStats.ts for
 * the full selectable list), then search the catalog for a loadout that
 * satisfies every constraint and the game's own hard validity rules while
 * optimizing the chosen stat — see shipOptimizer.ts for the search itself.
 * Parts marked "Lock" in the Added Parts list (AddedPartsList.tsx) are never
 * touched; everything else, including parts not yet placed at all, is fair
 * game. Mirrors RecipePickerModal.tsx's overlay/panel convention.
 */
export default function AutoFillModal({ onClose }: { onClose: () => void }): React.JSX.Element {
  const build = useShipPlannerStore((s) => s.activeBuild())
  const applyAutoFillParts = useShipPlannerStore((s) => s.applyAutoFillParts)
  const lockedParts = build.lockedParts ?? {}
  const lockedCount = Object.values(lockedParts).filter(Boolean).length

  const [objectiveKey, setObjectiveKey] = useState(GOAL_STATS[0].key)
  const [direction, setDirection] = useState<'maximize' | 'minimize'>('maximize')
  const [objectiveMin, setObjectiveMin] = useState<number | undefined>(undefined)
  const [objectiveMax, setObjectiveMax] = useState<number | undefined>(undefined)
  const [constraints, setConstraints] = useState<GoalConstraint[]>([])
  const [ratioConstraints, setRatioConstraints] = useState<RatioConstraint[]>([])
  const [ownedRecipesOnly, setOwnedRecipesOnly] = useState(true)
  const [optimalFtlEngine, setOptimalFtlEngine] = useState(true)
  const [requireFtlEngine, setRequireFtlEngine] = useState(true)
  const [usePreferredPatches, setUsePreferredPatches] = useState(true)
  const [effort, setEffort] = useState<EffortId>('standard')
  const effortBudgetMs = EFFORT_PRESETS.find((p) => p.id === effort)!.timeBudgetMs
  const [phase, setPhase] = useState<'form' | 'running' | 'preview'>('form')
  const [result, setResult] = useState<AutoFillSearchResult | null>(null)
  const [progress, setProgress] = useState<AutoFillProgress | null>(null)
  const cancelRef = useRef(false)

  const goal: AutoFillGoal = useMemo(
    () => ({ objectiveKey, direction, objectiveMin, objectiveMax, constraints, ratioConstraints }),
    [objectiveKey, direction, objectiveMin, objectiveMax, constraints, ratioConstraints]
  )

  // Which of Min/Max is a hard requirement vs a "stop here" satisficing
  // target flips with direction -- see AutoFillGoal.objectiveMin/objectiveMax's
  // own doc comment in shipOptimizer.ts for the full rationale.
  const requiredBoundLabel = direction === 'maximize' ? 'Min (required)' : 'Max (required)'
  const satisficingBoundLabel = direction === 'maximize' ? 'Max (stop at)' : 'Min (stop at)'

  function addConstraint(): void {
    setConstraints((prev) => [...prev, { statKey: GOAL_STATS[0].key, op: '>=', value: 0 }])
  }
  function updateConstraint(index: number, patch: Partial<GoalConstraint>): void {
    setConstraints((prev) => prev.map((c, i) => (i === index ? { ...c, ...patch } : c)))
  }
  function removeConstraint(index: number): void {
    setConstraints((prev) => prev.filter((_, i) => i !== index))
  }

  function addRatioConstraint(preset: RatioConstraint): void {
    setRatioConstraints((prev) => [...prev, preset])
  }
  function updateRatioConstraint(index: number, patch: Partial<RatioConstraint>): void {
    setRatioConstraints((prev) => prev.map((c, i) => (i === index ? { ...c, ...patch } : c)))
  }
  function removeRatioConstraint(index: number): void {
    setRatioConstraints((prev) => prev.filter((_, i) => i !== index))
  }
  function selectedOptions(e: React.ChangeEvent<HTMLSelectElement>): string[] {
    return Array.from(e.target.selectedOptions).map((o) => o.value)
  }

  /**
   * Drives the search generator one descent at a time, yielding to the event
   * loop between each so React can paint live progress and a Cancel click can
   * actually be registered — a single descent is a tight synchronous loop
   * (~1s on a real build), so without this the whole multi-restart search
   * would block the renderer from first click to final result.
   */
  async function run(): Promise<void> {
    cancelRef.current = false
    setProgress(null)
    setPhase('running')
    const timeBudgetMs = effortBudgetMs
    const iterator = runAutoFillSearchSteps(build, lockedParts, goal, {
      ownedRecipesOnly,
      optimalFtlEngine,
      requireFtlEngine,
      usePreferredPatches,
      timeBudgetMs,
      // Finite budgets are stopped by the clock long before this; the cap is
      // only a runaway guard. With no clock, it has to go too, or "unlimited"
      // silently isn't.
      maxRestarts: Number.isFinite(timeBudgetMs) ? 100000 : Number.POSITIVE_INFINITY,
      shouldCancel: () => cancelRef.current
    })
    for (;;) {
      const step = iterator.next()
      if (step.done) {
        setResult(step.value)
        setPhase('preview')
        return
      }
      setProgress(step.value)
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
  }

  function apply(): void {
    if (!result) return
    applyAutoFillParts(result.parts)
    onClose()
  }

  const diffRows = useMemo(() => {
    if (!result) return []
    const keys = new Set([...Object.keys(build.parts), ...Object.keys(result.parts)])
    return [...keys]
      .map((key) => ({ key, name: displayNameFor(key), before: build.parts[key] ?? 0, after: result.parts[key] ?? 0 }))
      .filter((r) => r.before !== r.after)
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [result, build.parts])

  return (
    <div
      className="prompt-dialog-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose()
      }}
    >
      <div className="prompt-dialog-panel autofill-panel">
        <div className="prompt-dialog-title">Goal-Directed Auto-Fill</div>

        {phase === 'form' && (
          <>
            <div className="autofill-note">
              {lockedCount > 0
                ? `${lockedCount} part${lockedCount === 1 ? '' : 's'} locked — those quantities won't be touched. Everything else, including parts not yet placed, is fair game.`
                : `No parts locked yet — Auto-Fill is free to change anything, including your hull frame. Tick "Lock" next to a part in Added Parts to protect it first.`}
            </div>

            <label className="autofill-owned-toggle">
              <input type="checkbox" checked={ownedRecipesOnly} onChange={(e) => setOwnedRecipesOnly(e.target.checked)} />
              <span>Only use parts I own the recipe for</span>
            </label>

            <label className="autofill-owned-toggle">
              <input
                type="checkbox"
                checked={usePreferredPatches}
                onChange={(e) => setUsePreferredPatches(e.target.checked)}
              />
              <span>Use my preferred patches</span>
            </label>
            <div className="autofill-note">
              Fits the defaults from Patch Loadout while searching, so quantities are chosen against the patched
              numbers — a Large Solar Panel with Generator Patch: Power III counts as 1,200 power, not 1,000, and the
              build needs fewer of them. Parts you&apos;ve patched by hand, and locked parts, keep what they have.
            </div>

            <label className="autofill-owned-toggle">
              <input type="checkbox" checked={requireFtlEngine} onChange={(e) => setRequireFtlEngine(e.target.checked)} />
              <span>Always fit an FTL Engine</span>
            </label>
            <div className="autofill-note">
              The game doesn&apos;t require one, so without this the search will strip a drive it sees no objective value
              in. A ship with no FTL Engine can never leave the system it&apos;s in, which is rarely what you want — turn
              this off only for a deliberately system-bound build. Locking the engine you want also protects it.
            </div>

            <label className="autofill-owned-toggle">
              <input type="checkbox" checked={optimalFtlEngine} onChange={(e) => setOptimalFtlEngine(e.target.checked)} />
              <span>Optimal FTL Engine (keep ship weight within the engine&apos;s rating)</span>
            </label>
            <div className="autofill-note">
              Keeps total weight inside the equipped FTL Engine&apos;s &quot;Optimal up to&quot; rating, so jumps don&apos;t cost
              extra mag-plasma — fitting a bigger engine (up to the Heavy&apos;s 5,000t) when the build needs one. Only
              Light/Mid-weight/Heavy publish an optimal weight, so while this is on the Eco and Advanced engines aren&apos;t
              used. A locked FTL Engine is never swapped — its own rating becomes the cap.
            </div>

            <div className="autofill-effort-row">
              <span className="autofill-effort-label">Search effort</span>
              <select value={effort} onChange={(e) => setEffort(e.target.value as EffortId)}>
                {EFFORT_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="autofill-note">
              Longer searches retry from many randomly perturbed starting points and keep the best result — this is what
              escapes a merely-locally-optimal build. You can cancel a run at any point and still keep the best loadout
              found so far.
            </div>

            <div className="plan-section-label">Objective</div>
            <div className="autofill-objective-row">
              <select value={direction} onChange={(e) => setDirection(e.target.value as 'maximize' | 'minimize')}>
                <option value="maximize">Maximize</option>
                <option value="minimize">Minimize</option>
              </select>
              <select value={objectiveKey} onChange={(e) => setObjectiveKey(e.target.value)}>
                {GOAL_STATS.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="autofill-objective-bounds-row">
              <label>
                <span>Min</span>
                <input
                  type="number"
                  value={objectiveMin ?? ''}
                  onChange={(e) => setObjectiveMin(Number.isNaN(e.target.valueAsNumber) ? undefined : e.target.valueAsNumber)}
                />
              </label>
              <label>
                <span>Max</span>
                <input
                  type="number"
                  value={objectiveMax ?? ''}
                  onChange={(e) => setObjectiveMax(Number.isNaN(e.target.valueAsNumber) ? undefined : e.target.valueAsNumber)}
                />
              </label>
            </div>
            <div className="autofill-note">
              Both optional — {requiredBoundLabel} must be met for the result to count as satisfied, same as a constraint on
              this stat. {satisficingBoundLabel} stops the search from chasing further gains once reached; leave it blank to
              push the objective as far as possible (the default).
            </div>

            <div className="plan-section-label">Constraints</div>
            {constraints.length === 0 && <div className="autofill-note">No constraints yet — Auto-Fill will only have to satisfy the game's own hard build rules (exactly 1 Cockpit, at least some Power Production/Storage, etc).</div>}
            {constraints.map((c, i) => (
              <div className="autofill-constraint-row" key={i}>
                <select value={c.statKey} onChange={(e) => updateConstraint(i, { statKey: e.target.value })}>
                  {GOAL_STATS.map((s) => (
                    <option key={s.key} value={s.key}>
                      {s.label}
                    </option>
                  ))}
                </select>
                <select value={c.op} onChange={(e) => updateConstraint(i, { op: e.target.value as '>=' | '<=' })}>
                  <option value=">=">&ge;</option>
                  <option value="<=">&le;</option>
                </select>
                <input
                  type="number"
                  value={c.value}
                  onChange={(e) => updateConstraint(i, { value: Number.isNaN(e.target.valueAsNumber) ? 0 : e.target.valueAsNumber })}
                />
                <button type="button" className="btn plan-remove-btn" onClick={() => removeConstraint(i)}>
                  Remove
                </button>
              </div>
            ))}
            <button type="button" className="btn" onClick={addConstraint}>
              + Add constraint
            </button>

            <div className="plan-section-label">Ratio Constraints</div>
            <div className="autofill-note">
              A ratio compares a sum of stats against a sum of other stats, as a percentage — e.g. Power Production at least 80% of
              (Engine + Boost Usage combined). Ctrl/Cmd-click to select more than one stat on either side.
            </div>
            {ratioConstraints.map((c, i) => (
              <div className="autofill-ratio-row" key={i}>
                <div className="autofill-ratio-side">
                  <span className="autofill-ratio-side-label">Numerator</span>
                  <select multiple value={c.numeratorKeys} onChange={(e) => updateRatioConstraint(i, { numeratorKeys: selectedOptions(e) })}>
                    {GOAL_STATS.map((s) => (
                      <option key={s.key} value={s.key}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="autofill-ratio-op">
                  <select value={c.op} onChange={(e) => updateRatioConstraint(i, { op: e.target.value as '>=' | '<=' })}>
                    <option value=">=">&ge;</option>
                    <option value="<=">&le;</option>
                  </select>
                  <input
                    type="number"
                    value={c.percentValue}
                    onChange={(e) => updateRatioConstraint(i, { percentValue: Number.isNaN(e.target.valueAsNumber) ? 0 : e.target.valueAsNumber })}
                  />
                  <span>%</span>
                </div>
                <div className="autofill-ratio-side">
                  <span className="autofill-ratio-side-label">of (sum)</span>
                  <select multiple value={c.denominatorKeys} onChange={(e) => updateRatioConstraint(i, { denominatorKeys: selectedOptions(e) })}>
                    {GOAL_STATS.map((s) => (
                      <option key={s.key} value={s.key}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>
                <button type="button" className="btn plan-remove-btn" onClick={() => removeRatioConstraint(i)}>
                  Remove
                </button>
              </div>
            ))}
            <button type="button" className="btn" onClick={() => addRatioConstraint(POWER_RATIO_PRESET)}>
              + Power Production vs Usage
            </button>
            <button type="button" className="btn" onClick={() => addRatioConstraint(HEAT_RATIO_PRESET)}>
              + Heat Dissipation vs Generation
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => addRatioConstraint({ numeratorKeys: [GOAL_STATS[0].key], denominatorKeys: [GOAL_STATS[0].key], op: '>=', percentValue: 100 })}
            >
              + Custom ratio
            </button>
          </>
        )}

        {phase === 'running' && (
          <div className="autofill-progress">
            <div className="autofill-progress-bar">
              {/* A fraction of an infinite budget is always 0, so an unlimited
                  run gets an indeterminate bar rather than one pinned at 0%. */}
              {Number.isFinite(effortBudgetMs) ? (
                <div
                  className="autofill-progress-fill"
                  style={{ width: `${Math.min(100, ((progress?.elapsedMs ?? 0) / effortBudgetMs) * 100).toFixed(1)}%` }}
                />
              ) : (
                <div className="autofill-progress-fill autofill-progress-fill--indeterminate" />
              )}
            </div>
            <div className="autofill-note">
              Searching… {progress?.restart ?? 0} loadout{(progress?.restart ?? 0) === 1 ? '' : 's'} tried ·{' '}
              {formatElapsed(progress?.elapsedMs ?? 0)} elapsed{Number.isFinite(effortBudgetMs) ? '' : ' · press Stop to keep the best so far'}
              {progress?.bestObjective != null && (
                <>
                  {' '}
                  · best {goalStatLabel(objectiveKey)}: {progress.bestObjective.toFixed(2)}
                  {progress.bestSatisfied ? '' : ' (not yet satisfying every constraint)'}
                </>
              )}
            </div>
          </div>
        )}

        {phase === 'preview' && result && (
          <>
            <div className={`autofill-note${result.satisfied ? '' : ' autofill-note--warning'}`}>
              {result.satisfied
                ? `Found a loadout satisfying every constraint${result.cancelled ? ' (search cancelled — this is the best found before stopping)' : ''}.`
                : `Could not fully satisfy every constraint${result.cancelled ? ' before the search was cancelled' : ' within the search limit'} — showing the closest loadout found. ${
                    result.totals.validityIssues.length > 0 ? 'Remaining build issues: ' + result.totals.validityIssues.map((i) => i.message).join(' ') : ''
                  }`}
            </div>
            <div className="autofill-note">
              {goalStatLabel(objectiveKey)}: {getGoalStatValue(result.totals, objectiveKey).toFixed(2)} · {result.restarts} loadout
              {result.restarts === 1 ? '' : 's'} tried in {(result.elapsedMs / 1000).toFixed(1)}s
            </div>
            {diffRows.length === 0 ? (
              <div className="autofill-note">No changes — the current build already looked best under this goal.</div>
            ) : (
              <div className="autofill-diff-list">
                {diffRows.map((r) => (
                  <div className="autofill-diff-row" key={r.key}>
                    <span>{r.name}</span>
                    <span>
                      {r.before} → {r.after}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        <div className="prompt-dialog-actions">
          {phase === 'form' && (
            <>
              <button type="button" className="prompt-dialog-btn" onClick={onClose}>
                Cancel
              </button>
              <button type="button" className="prompt-dialog-btn prompt-dialog-btn--primary" onClick={() => void run()}>
                Run
              </button>
            </>
          )}
          {phase === 'running' && (
            <button type="button" className="prompt-dialog-btn" onClick={() => (cancelRef.current = true)}>
              Stop &amp; keep best so far
            </button>
          )}
          {phase === 'preview' && (
            <>
              <button type="button" className="prompt-dialog-btn" onClick={() => setPhase('form')}>
                Back
              </button>
              <button type="button" className="prompt-dialog-btn prompt-dialog-btn--primary" onClick={apply} disabled={diffRows.length === 0}>
                Apply
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
