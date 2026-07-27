import { useMemo, useState } from 'react'
import { useShipPlannerStore } from '../store'
import { runAutoFill, type AutoFillGoal, type AutoFillResult, type GoalConstraint } from '../shipOptimizer'
import { GOAL_STATS, goalStatLabel, getGoalStatValue } from '../shipGoalStats'
import { displayNameFor } from './AddedPartsList'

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
  const [constraints, setConstraints] = useState<GoalConstraint[]>([])
  const [ownedRecipesOnly, setOwnedRecipesOnly] = useState(true)
  const [phase, setPhase] = useState<'form' | 'running' | 'preview'>('form')
  const [result, setResult] = useState<AutoFillResult | null>(null)

  const goal: AutoFillGoal = useMemo(() => ({ objectiveKey, direction, constraints }), [objectiveKey, direction, constraints])

  function addConstraint(): void {
    setConstraints((prev) => [...prev, { statKey: GOAL_STATS[0].key, op: '>=', value: 0 }])
  }
  function updateConstraint(index: number, patch: Partial<GoalConstraint>): void {
    setConstraints((prev) => prev.map((c, i) => (i === index ? { ...c, ...patch } : c)))
  }
  function removeConstraint(index: number): void {
    setConstraints((prev) => prev.filter((_, i) => i !== index))
  }

  function run(): void {
    setPhase('running')
    // Deferred so the "Running..." state actually paints before the search
    // (a synchronous greedy loop of a few hundred computeShipTotals calls)
    // blocks the single renderer thread.
    setTimeout(() => {
      const r = runAutoFill(build, lockedParts, goal, 150, ownedRecipesOnly)
      setResult(r)
      setPhase('preview')
    }, 0)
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
          </>
        )}

        {phase === 'running' && <div className="autofill-note">Searching…</div>}

        {phase === 'preview' && result && (
          <>
            <div className={`autofill-note${result.satisfied ? '' : ' autofill-note--warning'}`}>
              {result.satisfied
                ? `Found a loadout satisfying every constraint${result.hitIterationLimit ? ' (stopped at the iteration limit — may not be fully optimal)' : ''}.`
                : `Could not fully satisfy every constraint within the search limit — showing the closest loadout found. ${
                    result.totals.validityIssues.length > 0 ? 'Remaining build issues: ' + result.totals.validityIssues.map((i) => i.message).join(' ') : ''
                  }`}
            </div>
            <div className="autofill-note">
              {goalStatLabel(objectiveKey)}: {getGoalStatValue(result.totals, objectiveKey).toFixed(2)}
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
              <button type="button" className="prompt-dialog-btn prompt-dialog-btn--primary" onClick={run}>
                Run
              </button>
            </>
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
