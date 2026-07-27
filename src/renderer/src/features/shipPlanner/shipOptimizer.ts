/**
 * Goal-directed auto-fill: given a build with some part keys manually
 * "locked" (see ShipBuild.lockedParts), search the full part/hull-frame
 * catalog for a loadout that satisfies a set of threshold constraints (e.g.
 * "System Efficiency >= 100%") while maximizing or minimizing one chosen
 * stat (see shipGoalStats.ts for the selectable stat list) — locked parts'
 * quantities are never touched, everything else (including parts not yet
 * placed at all, and the hull frame itself) is fair game.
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
 *     was satisfied — a move that would reintroduce a violation is skipped
 *     in this phase, not just deprioritized.
 */
import { HULL_FRAMES, SHIP_PARTS } from './data'
import { itemExists } from '../../data/itemInfo'
import { computeShipTotals, type ShipTotals } from './shipLogic'
import { getGoalStatValue } from './shipGoalStats'
import type { PatchAllocation, ShipParts } from './types'

export interface GoalConstraint {
  statKey: string
  op: '>=' | '<='
  value: number
}

export interface AutoFillGoal {
  objectiveKey: string
  direction: 'maximize' | 'minimize'
  constraints: GoalConstraint[]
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

function buildCandidatePool(): Candidate[] {
  const candidates: Candidate[] = []
  for (const frame of HULL_FRAMES) {
    if (frame.hidden || !itemExists(frame.itemName)) continue
    candidates.push({ key: frame.key })
  }
  for (const part of SHIP_PARTS) {
    if (part.hidden || !itemExists(part.itemName)) continue
    candidates.push({ key: part.key, singletonSlot: part.category === 'Cockpit' ? 'Cockpit' : part.installOnceTag })
  }
  return candidates
}

interface EvalResult {
  totals: ShipTotals
  /** Hard-validity issues weighted far above any soft constraint gap, so repair always fixes these first. */
  violationScore: number
  satisfied: boolean
}

function evaluate(
  parts: ShipParts,
  patches: Record<string, PatchAllocation[]>,
  modeOverrides: Record<string, string>,
  activeOverrides: Record<string, boolean>,
  constraints: GoalConstraint[]
): EvalResult {
  const totals = computeShipTotals(parts, patches, modeOverrides, activeOverrides)
  let constraintGap = 0
  for (const c of constraints) {
    const v = getGoalStatValue(totals, c.statKey)
    const gap = c.op === '>=' ? Math.max(0, c.value - v) : Math.max(0, v - c.value)
    constraintGap += gap / Math.max(Math.abs(c.value), 1)
  }
  const hardIssueCount = totals.validityIssues.length
  return { totals, violationScore: hardIssueCount * 1000 + constraintGap, satisfied: hardIssueCount === 0 && constraintGap <= 1e-9 }
}

const EPSILON = 1e-6

export function runAutoFill(
  build: { parts: ShipParts; patches?: Record<string, PatchAllocation[]>; modeOverrides?: Record<string, string>; activeOverrides?: Record<string, boolean> },
  lockedParts: Record<string, boolean>,
  goal: AutoFillGoal,
  maxIterations = 150
): AutoFillResult {
  const patches = build.patches ?? {}
  const modeOverrides = build.modeOverrides ?? {}
  const activeOverrides = build.activeOverrides ?? {}
  const candidates = buildCandidatePool().filter((c) => !lockedParts[c.key])
  const objectiveSign = goal.direction === 'maximize' ? 1 : -1

  let current: ShipParts = { ...build.parts }
  let currentEval = evaluate(current, patches, modeOverrides, activeOverrides, goal.constraints)
  let iterations = 0

  for (; iterations < maxIterations; iterations++) {
    const repairing = currentEval.violationScore > EPSILON
    let bestParts: ShipParts | null = null
    let bestEval: EvalResult | null = null
    let bestImprovement = EPSILON

    function consider(candidateParts: ShipParts): void {
      const ev = evaluate(candidateParts, patches, modeOverrides, activeOverrides, goal.constraints)
      const improvement = repairing
        ? currentEval.violationScore - ev.violationScore
        : ev.violationScore <= EPSILON
          ? objectiveSign * (getGoalStatValue(ev.totals, goal.objectiveKey) - getGoalStatValue(currentEval.totals, goal.objectiveKey))
          : -Infinity // optimize phase: never accept a move that (re)breaks a constraint
      if (improvement > bestImprovement) {
        bestImprovement = improvement
        bestParts = candidateParts
        bestEval = ev
      }
    }

    for (const c of candidates) {
      const qty = current[c.key] ?? 0
      const incremented = { ...current, [c.key]: qty + 1 }
      consider(incremented)
      if (qty > 0) {
        const decremented = { ...current }
        if (qty === 1) delete decremented[c.key]
        else decremented[c.key] = qty - 1
        consider(decremented)
      }
    }

    // Swap moves: for each singleton slot currently occupied by an unlocked
    // part, try replacing it with every other unlocked candidate in the same
    // slot -- lets the search change *which* Cockpit/FTL Engine/Shield is
    // used, since incrementing a second occupant alone would just fail the
    // "exactly one" validity rule and never be picked on its own.
    const bySlot = new Map<string, Candidate[]>()
    for (const c of candidates) {
      if (!c.singletonSlot) continue
      if (!bySlot.has(c.singletonSlot)) bySlot.set(c.singletonSlot, [])
      bySlot.get(c.singletonSlot)!.push(c)
    }
    for (const [, slotCandidates] of bySlot) {
      for (const from of slotCandidates) {
        const fromQty = current[from.key] ?? 0
        if (fromQty <= 0) continue
        for (const to of slotCandidates) {
          if (to.key === from.key) continue
          const swapped = { ...current }
          if (fromQty === 1) delete swapped[from.key]
          else swapped[from.key] = fromQty - 1
          swapped[to.key] = (current[to.key] ?? 0) + 1
          consider(swapped)
        }
      }
    }

    if (!bestParts || !bestEval) break
    current = bestParts
    currentEval = bestEval
  }

  return {
    parts: current,
    totals: currentEval.totals,
    satisfied: currentEval.satisfied,
    iterations,
    hitIterationLimit: iterations >= maxIterations
  }
}
