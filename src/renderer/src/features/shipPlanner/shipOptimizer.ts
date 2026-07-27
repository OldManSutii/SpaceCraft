/**
 * Goal-directed auto-fill: given a build with some part keys manually
 * "locked" (see ShipBuild.lockedParts), search the full part/hull-frame
 * catalog for a loadout that satisfies a set of threshold constraints (e.g.
 * "System Efficiency >= 100%") while maximizing or minimizing one chosen
 * stat (see shipGoalStats.ts for the selectable stat list) — locked parts'
 * quantities are never touched, everything else (including parts not yet
 * placed at all, and the hull frame itself) is fair game. `ownedRecipesOnly`
 * additionally excludes any candidate whose item has no owned recipe (see
 * blueprintStore.ts) — for "I haven't personally unlocked this yet in my
 * playthrough," distinct from `hidden` ("nobody can ever obtain this").
 *
 * This is a bounded local search (greedy hill-climbing), not an exact
 * solver: every step tries every single-unit change (add one, remove one,
 * or — for the game's "exactly one of these" slots: Cockpit, and each
 * installOnceTag group — swap the current occupant for a different one) and
 * takes whichever single change most improves things, stopping once no
 * single change helps any further or `maxIterations` is hit. This planner
 * has no combinatorial-optimization dependency to reach for, and a full
 * exact search over ~166 candidate keys with unbounded quantities isn't
 * tractable anyway — greedy local search is the standard practical approach
 * for this shape of problem and is more than adequate for a ship loadout.
 *
 * Two-phase objective, evaluated fresh every step from a full
 * `computeShipTotals()` call (never touched/duplicated here):
 *  1. **Repair** — while the build fails any of the game's own hard
 *     validity rules (shipValidity.ts — never optional, an auto-filled
 *     build should never come out unbuildable) or any user constraint,
 *     take whichever change most reduces total violation.
 *  2. **Optimize** — once everything is satisfied, take whichever change
 *     most improves the objective stat *without* breaking anything that
 *     was satisfied. A move that only helps the objective by itself
 *     breaking a constraint isn't simply discarded, though — a strictly
 *     single-move-per-step search would otherwise never find something
 *     like "add an Engine for Boost Speed, and enough extra hull in the
 *     *same* step to keep System Efficiency above its floor," since
 *     neither half alone is acceptable on its own. Each step also tries
 *     pairing the single best objective-improving move (regardless of
 *     feasibility) with one immediate repair step on top of it, and takes
 *     that combined pair if the result is fully feasible and nets a real
 *     objective gain — a bounded, one-level lookahead, not a recursive
 *     search, so it stays cheap.
 */
import { HULL_FRAMES, SHIP_PARTS } from './data'
import { itemExists } from '../../data/itemInfo'
import { isItemOwned } from '../craftingCalculator/blueprintStore'
import { computeShipTotals, type ShipTotals } from './shipLogic'
import { getGoalStatValue, getGoalStatSearchValue } from './shipGoalStats'
import { DEFAULT_SHIP_ENVIRONMENT, type ShipEnvironmentId } from './shipFormulas'
import type { PatchAllocation, ShipParts } from './types'

export interface GoalConstraint {
  statKey: string
  op: '>=' | '<='
  value: number
}

/**
 * A constraint on a ratio of two sums of stats, e.g. "Power Production >=
 * 80% of (Engine Usage + Boost Usage)" — `numeratorKeys: ['powerGenerationTotal']`,
 * `denominatorKeys: ['raw.powerConsumption', 'raw.boostPowerConsumption']`,
 * `op: '>='`, `percentValue: 80`. Either side can list more than one stat
 * (all summed) so a denominator like "Engine + Boost usage combined" is
 * expressible without a dedicated named stat for every possible
 * combination. If the denominator sums to ~0 (e.g. no Engines placed at
 * all), the ratio is undefined and this constraint is treated as trivially
 * satisfied — there's nothing to be a percentage *of*.
 */
export interface RatioConstraint {
  numeratorKeys: string[]
  denominatorKeys: string[]
  op: '>=' | '<='
  percentValue: number
}

export interface AutoFillGoal {
  objectiveKey: string
  direction: 'maximize' | 'minimize'
  constraints: GoalConstraint[]
  ratioConstraints?: RatioConstraint[]
}

export interface AutoFillResult {
  parts: ShipParts
  totals: ShipTotals
  /** True once every hard validity rule and every user constraint is satisfied — false means the search ran out of iterations before finding a feasible build at all. */
  satisfied: boolean
  iterations: number
  hitIterationLimit: boolean
}

interface Candidate {
  key: string
  /** 'Cockpit', or an installOnceTag value ("FTL Engine"/"Shield") -- the slots the game allows only exactly one of. Undefined for every ordinary, freely-stackable part. */
  singletonSlot?: string
}

/** `ownedRecipesOnly` excludes any candidate whose item has no currently-owned recipe (see blueprintStore.ts) — a player-controlled narrowing on top of `hidden` (game-wide "nobody can ever get this"), for "I personally haven't unlocked this yet even though it's obtainable in general." */
function buildCandidatePool(ownedRecipesOnly: boolean): Candidate[] {
  const candidates: Candidate[] = []
  for (const frame of HULL_FRAMES) {
    if (frame.hidden || !itemExists(frame.itemName)) continue
    if (ownedRecipesOnly && !isItemOwned(frame.itemName)) continue
    candidates.push({ key: frame.key })
  }
  for (const part of SHIP_PARTS) {
    if (part.hidden || !itemExists(part.itemName)) continue
    if (ownedRecipesOnly && !isItemOwned(part.itemName)) continue
    candidates.push({ key: part.key, singletonSlot: part.category === 'Cockpit' ? 'Cockpit' : part.installOnceTag })
  }
  return candidates
}

function groupBySlot(candidates: Candidate[]): Map<string, Candidate[]> {
  const bySlot = new Map<string, Candidate[]>()
  for (const c of candidates) {
    if (!c.singletonSlot) continue
    if (!bySlot.has(c.singletonSlot)) bySlot.set(c.singletonSlot, [])
    bySlot.get(c.singletonSlot)!.push(c)
  }
  return bySlot
}

/**
 * Every single-unit change reachable from `baseParts`: add one / remove one
 * of any candidate key, plus — for each singleton slot (Cockpit, and each
 * installOnceTag group) currently occupied by an unlocked part — swapping
 * that occupant for a different unlocked candidate in the same slot (see
 * `runAutoFill`'s own doc comment for why swap has to be its own move type).
 */
function* candidateMoves(baseParts: ShipParts, candidates: Candidate[], bySlot: Map<string, Candidate[]>): Generator<ShipParts> {
  for (const c of candidates) {
    const qty = baseParts[c.key] ?? 0
    yield { ...baseParts, [c.key]: qty + 1 }
    if (qty > 0) {
      const decremented = { ...baseParts }
      if (qty === 1) delete decremented[c.key]
      else decremented[c.key] = qty - 1
      yield decremented
    }
  }
  for (const [, slotCandidates] of bySlot) {
    for (const from of slotCandidates) {
      const fromQty = baseParts[from.key] ?? 0
      if (fromQty <= 0) continue
      for (const to of slotCandidates) {
        if (to.key === from.key) continue
        const swapped = { ...baseParts }
        if (fromQty === 1) delete swapped[from.key]
        else swapped[from.key] = fromQty - 1
        swapped[to.key] = (baseParts[to.key] ?? 0) + 1
        yield swapped
      }
    }
  }
}

interface EvalResult {
  totals: ShipTotals
  /** Hard-validity issues weighted far above any soft constraint gap, so repair always fixes these first. */
  violationScore: number
  satisfied: boolean
}

/** Sums a list of stat keys, reading each through `reader` (either the search-proxy or the real, displayed reader — see evaluate()). */
function sumStats(totals: ShipTotals, keys: string[], reader: (t: ShipTotals, key: string) => number): number {
  return keys.reduce((sum, key) => sum + reader(totals, key), 0)
}

/** A ratio constraint's percent value (numerator/denominator * 100), or null if the denominator is ~0 (nothing to be a percentage of — see RatioConstraint's own doc comment). */
function ratioPercent(totals: ShipTotals, c: RatioConstraint, reader: (t: ShipTotals, key: string) => number): number | null {
  const denominator = sumStats(totals, c.denominatorKeys, reader)
  if (Math.abs(denominator) <= 1e-9) return null
  return (sumStats(totals, c.numeratorKeys, reader) / denominator) * 100
}

function evaluate(
  parts: ShipParts,
  patches: Record<string, PatchAllocation[]>,
  modeOverrides: Record<string, string>,
  activeOverrides: Record<string, boolean>,
  environment: ShipEnvironmentId,
  constraints: GoalConstraint[],
  ratioConstraints: RatioConstraint[]
): EvalResult {
  const totals = computeShipTotals(parts, patches, modeOverrides, activeOverrides, environment)
  // Gap uses the search-proxy reading (unclamped for a saturating stat like System
  // Efficiency/Integrity) so the search always sees a gradient, even while the
  // *displayed* value is pinned at its floor/ceiling. Whether the constraint is
  // actually met is judged separately, against the real (clamped) value everyone
  // sees on screen -- a build only counts as satisfied if the number the player
  // would actually see meets their threshold, not the internal steering proxy.
  let constraintGap = 0
  let allTrulySatisfied = true
  for (const c of constraints) {
    const proxyValue = getGoalStatSearchValue(totals, c.statKey)
    const gap = c.op === '>=' ? Math.max(0, c.value - proxyValue) : Math.max(0, proxyValue - c.value)
    constraintGap += gap / Math.max(Math.abs(c.value), 1)
    const realValue = getGoalStatValue(totals, c.statKey)
    const met = c.op === '>=' ? realValue >= c.value : realValue <= c.value
    if (!met) allTrulySatisfied = false
  }
  for (const c of ratioConstraints) {
    const proxyRatio = ratioPercent(totals, c, getGoalStatSearchValue)
    if (proxyRatio !== null) {
      const gap = c.op === '>=' ? Math.max(0, c.percentValue - proxyRatio) : Math.max(0, proxyRatio - c.percentValue)
      constraintGap += gap / Math.max(Math.abs(c.percentValue), 1)
    }
    const realRatio = ratioPercent(totals, c, getGoalStatValue)
    const met = realRatio === null || (c.op === '>=' ? realRatio >= c.percentValue : realRatio <= c.percentValue)
    if (!met) allTrulySatisfied = false
  }
  const hardIssueCount = totals.validityIssues.length
  return { totals, violationScore: hardIssueCount * 1000 + constraintGap, satisfied: hardIssueCount === 0 && allTrulySatisfied }
}

const EPSILON = 1e-6

interface Move {
  parts: ShipParts
  evalResult: EvalResult
}

/** Sweeps every reachable single-unit change from `baseParts`, scoring each with `score`, and returns whichever exceeds every other by more than EPSILON (or null if nothing clears that bar). */
function bestMove(
  baseParts: ShipParts,
  candidates: Candidate[],
  bySlot: Map<string, Candidate[]>,
  patches: Record<string, PatchAllocation[]>,
  modeOverrides: Record<string, string>,
  activeOverrides: Record<string, boolean>,
  environment: ShipEnvironmentId,
  constraints: GoalConstraint[],
  ratioConstraints: RatioConstraint[],
  score: (ev: EvalResult) => number
): Move | null {
  let best: Move | null = null
  let bestScore = EPSILON
  for (const candidateParts of candidateMoves(baseParts, candidates, bySlot)) {
    const evalResult = evaluate(candidateParts, patches, modeOverrides, activeOverrides, environment, constraints, ratioConstraints)
    const s = score(evalResult)
    if (s > bestScore) {
      bestScore = s
      best = { parts: candidateParts, evalResult }
    }
  }
  return best
}

export function runAutoFill(
  build: {
    parts: ShipParts
    patches?: Record<string, PatchAllocation[]>
    modeOverrides?: Record<string, string>
    activeOverrides?: Record<string, boolean>
    environment?: ShipEnvironmentId
  },
  lockedParts: Record<string, boolean>,
  goal: AutoFillGoal,
  maxIterations = 150,
  ownedRecipesOnly = false
): AutoFillResult {
  const patches = build.patches ?? {}
  const modeOverrides = build.modeOverrides ?? {}
  const activeOverrides = build.activeOverrides ?? {}
  const environment = build.environment ?? DEFAULT_SHIP_ENVIRONMENT
  const candidates = buildCandidatePool(ownedRecipesOnly).filter((c) => !lockedParts[c.key])
  const bySlot = groupBySlot(candidates)
  const ratioConstraints = goal.ratioConstraints ?? []
  const objectiveSign = goal.direction === 'maximize' ? 1 : -1
  const objectiveValue = (ev: EvalResult): number => getGoalStatSearchValue(ev.totals, goal.objectiveKey)
  const sweep = (baseParts: ShipParts, score: (ev: EvalResult) => number): Move | null =>
    bestMove(baseParts, candidates, bySlot, patches, modeOverrides, activeOverrides, environment, goal.constraints, ratioConstraints, score)

  let current: ShipParts = { ...build.parts }
  let currentEval = evaluate(current, patches, modeOverrides, activeOverrides, environment, goal.constraints, ratioConstraints)
  let iterations = 0

  for (; iterations < maxIterations; iterations++) {
    let chosen: Move | null = null

    if (currentEval.violationScore > EPSILON) {
      // Repair: take whichever single change reduces total violation the most.
      chosen = sweep(current, (ev) => currentEval.violationScore - ev.violationScore)
    } else {
      // Optimize, in two parts. First, the safe option: the best move that
      // improves the objective without breaking anything already satisfied.
      const safe = sweep(current, (ev) => (ev.violationScore <= EPSILON ? objectiveSign * (objectiveValue(ev) - objectiveValue(currentEval)) : -Infinity))
      const safeGain = safe ? objectiveSign * (objectiveValue(safe.evalResult) - objectiveValue(currentEval)) : -Infinity

      // Second, a one-level lookahead: the single best objective-improving
      // move regardless of feasibility, paired with one repair step on top
      // of it. If that combined pair comes out fully satisfied and still
      // nets a real objective gain, it's a legitimate trade (e.g. add an
      // Engine, then also add enough hull in the same step to cover the
      // System Support it costs) that the "safe" sweep above could never
      // reach on its own, since neither half alone clears the safe bar.
      const rawBest = sweep(current, (ev) => objectiveSign * (objectiveValue(ev) - objectiveValue(currentEval)))
      let combo: Move | null = null
      if (rawBest && rawBest.evalResult.violationScore > EPSILON) {
        const repairStep = sweep(rawBest.parts, (ev) => rawBest.evalResult.violationScore - ev.violationScore)
        if (repairStep && repairStep.evalResult.violationScore <= EPSILON) {
          const comboGain = objectiveSign * (objectiveValue(repairStep.evalResult) - objectiveValue(currentEval))
          if (comboGain > EPSILON) combo = { parts: repairStep.parts, evalResult: repairStep.evalResult }
        }
      }
      const comboGain = combo ? objectiveSign * (objectiveValue(combo.evalResult) - objectiveValue(currentEval)) : -Infinity

      chosen = comboGain > safeGain ? combo : safe
    }

    if (!chosen) break
    current = chosen.parts
    currentEval = chosen.evalResult
  }

  return {
    parts: current,
    totals: currentEval.totals,
    satisfied: currentEval.satisfied,
    iterations,
    hitIterationLimit: iterations >= maxIterations
  }
}
