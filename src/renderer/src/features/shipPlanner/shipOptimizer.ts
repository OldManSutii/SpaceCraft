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
 *     like "add an Engine for Boost Speed, and enough extra hull *and*
 *     several Generators in the same step to keep System Efficiency and a
 *     power-ratio constraint above their floors," since no partial subset
 *     of that trade is acceptable on its own. Each step also tries pairing
 *     the single best objective-improving move (regardless of feasibility)
 *     with a *full repair-to-convergence* chain on top of it (repeatedly
 *     taking whichever move most reduces violation until satisfied or
 *     nothing helps further, not just one step — see repairToConvergence()),
 *     and takes that combined result if it's fully feasible and nets a real
 *     objective gain. A single repair step isn't enough in general: adding
 *     one Engine can, on its own, turn a trivially-satisfied ratio
 *     constraint (denominator ~0, "nothing to be a percentage of" — see
 *     RatioConstraint's own doc comment) into a badly-violated one (boost
 *     power draw suddenly dwarfing existing power production), needing
 *     several Generator additions to fix, not one — a real bug found and
 *     fixed from an actual reported build (see docs/V2-ROADMAP.md) where
 *     the search got permanently stuck at zero Engines as a result.
 */
import { HULL_FRAMES, PATCHES_BY_KEY, SHIP_PARTS, SHIP_PARTS_BY_KEY } from './data'
import { itemExists } from '../../data/itemInfo'
import { isItemOwned } from '../craftingCalculator/blueprintStore'
import { computeShipTotals, type ShipTotals } from './shipLogic'
import { isPatchAvailable } from './patchLogic'
import { usePatchLoadoutStore } from './patchLoadoutStore'
import { getGoalStatValue, getGoalStatSearchValue } from './shipGoalStats'
import { DEFAULT_SHIP_ENVIRONMENT, MIN_INTEGRITY_PERCENT, integrityFactorUnclamped, type ShipEnvironmentId } from './shipFormulas'
import type { PatchAllocation, ShipPartDef, ShipParts } from './types'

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
  /**
   * Optional bounds on the objective's own real value, on top of whatever
   * it's being maximized/minimized toward. Each one plays a different role
   * depending on `direction`:
   *  - The bound *beyond* the optimization direction (`objectiveMin` for
   *    'maximize', `objectiveMax` for 'minimize') is a **required floor/
   *    ceiling** — folded into the same `constraints` handling as a plain
   *    `GoalConstraint` targeting the objective's own key, so a result that
   *    doesn't clear it is never `satisfied`, exactly like any other
   *    constraint.
   *  - The bound *in* the optimization direction (`objectiveMax` for
   *    'maximize', `objectiveMin` for 'minimize') is a **satisficing
   *    target** — once the real value reaches it, the search stops chasing
   *    further gains on this objective (though it may still drift past it
   *    as a side effect of satisfying some other constraint). Leaving it
   *    unset means "no cap" — keep pushing the objective as far as
   *    possible, the default and previously-only behavior.
   */
  objectiveMin?: number
  objectiveMax?: number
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

/**
 * Per-descent iteration ceiling. Raised from 150 once the multi-restart
 * search made wall-clock time (plus the modal's Stop button) the real
 * control — this now exists only as a runaway guard, not as a tuning knob.
 *
 * It still has to exist: a genuinely unbounded objective (maximize Power
 * Storage with no constraints — batteries are weightless, so nothing ever
 * stops the search adding another) would otherwise run forever. But it is
 * no longer the *primary* bound — `deadline` below is, and that's what makes
 * raising this safe. Raising the cap alone was measurably harmful: with the
 * repair sub-loop also scaled to it (the O(n²) since fixed by
 * MAX_REPAIR_STEPS) and no deadline inside the descent, a 12s search budget
 * on real data took ~100s of wall clock and completed exactly **one**
 * restart, destroying the local-optimum escape restarts exist to provide.
 */
const DEFAULT_MAX_ITERATIONS = 2000

/**
 * Ceiling on the repair chain run *inside* one outer iteration by the combo
 * lookahead. Deliberately its own constant rather than reusing
 * `maxIterations`: repair is a sub-loop nested in the descent loop, so
 * sharing the cap makes total work O(maxIterations²). That was invisible at
 * the old cap of 150 (22.5k evaluations worst case) and crippling at 2000
 * (4M — 178× more). Repair converges in a handful of steps in practice; this
 * is a runaway guard on a chain that is expected to be short, not a depth
 * budget, so it stays fixed while the descent cap grows.
 */
const MAX_REPAIR_STEPS = 150

/** The game's own `installOnceTag` value for the FTL Engine slot — the one slot the "Optimal FTL Engine" option reasons about (see optimalFtlWeightCap). */
const FTL_ENGINE_SLOT = 'FTL Engine'

/**
 * The `Optimal up to` weight an FTL Engine publishes, or null if it doesn't
 * publish one at all.
 *
 * Only 3 of the game's 6 FTL Engines carry this stat — Light (500),
 * Mid-weight (1500), Heavy (5000). Eco, Advanced Solo and Advanced Support
 * genuinely have no value, confirmed directly against `data.cdb.json` (not
 * an extraction gap). Its CDB attribute id is literally
 * `FakeFTLOptimalMaxWeight`: the "Fake" prefix marks it as an authored,
 * display-only guideline rather than a computed mechanic. The *real*
 * mechanic is continuous — jump fuel cost scales roughly as
 * `(weight / FTLEngineWeightCapacity) ^ FTOilWeightCostPower` (0.9), so
 * exceeding "optimal" is a smooth cost increase, never a hard block. That's
 * exactly why this is offered as an opt-out planning preference rather than
 * a hard validity rule.
 */
function ftlOptimalWeight(part: ShipPartDef): number | null {
  return part.stats.optimalUpTo?.value ?? null
}

/**
 * `ownedRecipesOnly` excludes any candidate whose item has no currently-owned
 * recipe (see blueprintStore.ts) — a player-controlled narrowing on top of
 * `hidden` (game-wide "nobody can ever get this"), for "I personally haven't
 * unlocked this yet even though it's obtainable in general."
 *
 * `optimalFtlEngine` additionally drops any FTL Engine that publishes no
 * `Optimal up to` weight (see ftlOptimalWeight). Without this the option
 * couldn't do its job: Advanced FTL Engine - Support has nearly double the
 * Heavy's raw weight capacity (4800 vs 2400) but publishes no optimal
 * weight, so leaving it selectable would let the search equip it and grow
 * weight without any cap at all — precisely the runaway this option exists
 * to prevent.
 */
function buildCandidatePool(ownedRecipesOnly: boolean, optimalFtlEngine: boolean): Candidate[] {
  const candidates: Candidate[] = []
  for (const frame of HULL_FRAMES) {
    if (frame.hidden || !itemExists(frame.itemName)) continue
    if (ownedRecipesOnly && !isItemOwned(frame.itemName)) continue
    candidates.push({ key: frame.key })
  }
  for (const part of SHIP_PARTS) {
    if (part.hidden || !itemExists(part.itemName)) continue
    if (ownedRecipesOnly && !isItemOwned(part.itemName)) continue
    if (optimalFtlEngine && part.installOnceTag === FTL_ENGINE_SLOT && ftlOptimalWeight(part) === null) continue
    candidates.push({ key: part.key, singletonSlot: part.category === 'Cockpit' ? 'Cockpit' : part.installOnceTag })
  }
  return candidates
}

/**
 * The weight ceiling implied by whichever FTL Engine a loadout has equipped,
 * or null when it has none (nothing to be optimal *for* — same "no
 * constraint to apply" spirit as a ratio constraint with a ~0 denominator).
 * An engine equipped but publishing no optimal weight also yields null; with
 * the option on those are already filtered out of the candidate pool, but a
 * *locked* one can still be present, and locked choices are never overridden.
 */
function optimalFtlWeightCap(parts: ShipParts): number | null {
  let cap: number | null = null
  for (const [key, qty] of Object.entries(parts)) {
    if (qty <= 0) continue
    const part = SHIP_PARTS_BY_KEY[key]
    if (!part || part.installOnceTag !== FTL_ENGINE_SLOT) continue
    const optimal = ftlOptimalWeight(part)
    if (optimal === null) continue
    // Highest wins if somehow several are present (the game allows only one
    // via installOnceTag, and shipValidity.ts already flags a violation).
    cap = cap === null ? optimal : Math.max(cap, optimal)
  }
  return cap
}

/**
 * Whether the loadout carries an FTL Engine at all.
 *
 * The game does not require one — a ship without it is perfectly buildable,
 * which is why this is an Auto-Fill option and not a shipValidity.ts rule.
 * It is a practical requirement rather than a mechanical one: with no drive
 * the ship can never leave the system it is in. Left unchecked the search
 * will happily strip a drive it sees no objective value in, which is exactly
 * what a player hit on a build that needed one.
 */
function hasFtlEngine(parts: ShipParts): boolean {
  return Object.entries(parts).some(([key, qty]) => qty > 0 && SHIP_PARTS_BY_KEY[key]?.installOnceTag === FTL_ENGINE_SLOT)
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
  /**
   * The soft-constraint component of `violationScore` on its own, normalized
   * to roughly 1 per fully-violated constraint. Exposed separately so the
   * repair lookahead can score a move by the *progress it makes on the
   * player's constraints*, ignoring validity fallout it intends to repair
   * afterwards — scoring on violationScore there can't work, since the whole
   * point is that such a move looks worse by that measure.
   */
  constraintGap: number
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

/**
 * Supplies the patch allocations for a candidate loadout.
 *
 * The search changes quantities on every step, and "use my preferred
 * patches" means the patches depend on those quantities — so this has to be
 * recomputed per candidate rather than passed in as a fixed map. Replacing
 * the map with a function keeps that entirely inside `evaluate` without
 * widening a single signature: every function already threaded `patches`
 * through, and now threads this instead.
 */
type PatchResolver = (parts: ShipParts) => Record<string, PatchAllocation[]>

/** The default: whatever the build already has, regardless of what the search places. */
function fixedPatches(patches: Record<string, PatchAllocation[]>): PatchResolver {
  return () => patches
}

/**
 * Fits the player's preferred loadout to anything the search places that
 * hasn't been patched by hand.
 *
 * Skips two cases, both because they represent a decision already made:
 * a part the build already has allocations for, and a locked part (whose
 * whole point is that the search leaves it alone). This mirrors
 * patchLogic.defaultAllocationsFor, which applies the same defaults when a
 * part is placed manually — so a search result and a hand-built ship end up
 * with the same patches for the same parts.
 */
function preferredPatches(
  basePatches: Record<string, PatchAllocation[]>,
  lockedParts: Record<string, boolean>,
  loadout: Record<string, string[]>
): PatchResolver {
  return (parts) => {
    const out: Record<string, PatchAllocation[]> = { ...basePatches }
    for (const [key, qty] of Object.entries(parts)) {
      if (qty <= 0 || basePatches[key] || lockedParts[key]) continue
      const usable = (loadout[key] ?? []).filter((k) => {
        const patch = PATCHES_BY_KEY[k]
        return patch !== undefined && isPatchAvailable(patch)
      })
      if (usable.length > 0) out[key] = [{ qty, patchKeys: usable }]
    }
    return out
  }
}

function evaluate(
  parts: ShipParts,
  resolvePatches: PatchResolver,
  modeOverrides: Record<string, string>,
  activeOverrides: Record<string, boolean>,
  environment: ShipEnvironmentId,
  environmentTempC: number | undefined,
  inMotion: boolean,
  boosting: boolean,
  constraints: GoalConstraint[],
  ratioConstraints: RatioConstraint[],
  optimalFtlEngine: boolean,
  requireFtlEngine: boolean,
  noEngineStacking: boolean
): EvalResult {
  const totals = computeShipTotals(parts, resolvePatches(parts), modeOverrides, activeOverrides, environment, environmentTempC, inMotion, boosting)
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
  // "Optimal FTL Engine": total ship weight should stay within whatever the
  // equipped FTL Engine is calibrated for. Handled here rather than as a
  // pre-built GoalConstraint because the ceiling isn't a fixed number -- it
  // moves as the search swaps engines, so it has to be re-read from the
  // candidate loadout on every evaluation. Weight has no search-proxy
  // distinction (it's a plain sum, never clamped), so the same value serves
  // as both the gradient signal and the satisfied test.
  // "Require FTL Engine": binary, so no grading -- the drive is either fitted
  // or it isn't. Scored at 800 rather than folded into constraintGap as a
  // unit of 1, because an FTL Engine is an *internal module* and so costs a
  // slot: at weight 1 it loses to the 500 that slot violation scores and the
  // engine is never fitted, which is what the from-scratch fixture caught.
  // At 800 it outweighs the slot, the engine goes in, and the following hull
  // piece clears the slot -- the same standoff, and the same resolution, as
  // the two shortfall terms below.
  const missingRequiredFtl = requireFtlEngine && !hasFtlEngine(parts)
  if (missingRequiredFtl) allTrulySatisfied = false
  if (optimalFtlEngine) {
    const cap = optimalFtlWeightCap(parts)
    if (cap !== null) {
      const weight = totals.raw.weight ?? 0
      const over = Math.max(0, weight - cap)
      if (over > 0) {
        constraintGap += over / cap
        allTrulySatisfied = false
      }
    }
  }
  const hardIssueCount = totals.validityIssues.length
  // Module slots are scored by *magnitude* rather than counted as one more
  // binary issue, and this is load-bearing rather than a refinement. Every
  // other validity rule is all-or-nothing, so counting works for them; being
  // three modules over capacity is genuinely worse than being one over, and
  // a count can't see that. Left as a plain issue the descent deadlocks: from
  // a bare Cockpit, adding a Generator *resolves* Power Production but
  // *creates* a slot violation, so the count stays at 2 and the move is
  // never taken — while adding hull first improves nothing at all, because
  // there's no shortfall yet. A greedy single-move repair sees a flat
  // landscape in every direction and stops with an invalid ship.
  //
  // Scoring the shortfall below the per-issue weight breaks that: the
  // Generator now trades 1000 for 500 and gets taken, and each hull piece
  // after it is a further visible gain. `satisfied` is untouched and still
  // demands validityIssues be empty — this only shapes the search's
  // gradient, never the validity verdict.
  const slotShortfall = Math.max(0, totals.moduleSlotsUsed - totals.moduleSlotCapacity)
  // "No engine stacking": one hull piece per engine, the planner's own sanity
  // rule rather than the game's (see ShipTotals.engineSlotsUsed). Scored
  // *below* FORCE_FLOOR (300) on purpose. An engine is what fixes a force
  // deficit, so pricing the slot it now costs above that fix would leave the
  // search unable to add the engine and unable to add hull first (hull adds
  // weight, deepening the very deficit) -- the same standoff the power and
  // slot comments above describe, and the one this band ordering exists to
  // avoid. At 200 the engine is still worth adding, and clearing the overflow
  // with hull afterwards is worth more than the force wobble it causes.
  const engineOverflow = noEngineStacking ? Math.max(0, totals.engineSlotsUsed - totals.engineSlotCapacity) : 0
  if (engineOverflow > 0) allTrulySatisfied = false
  // Power Storage vs Usage needs grading too, but purely-proportional grading
  // deadlocks against the slot term above, which is how this was first
  // written and what the fixture caught. A Battery both fixes the power
  // deficit *and* consumes a module slot, so if closing the whole deficit
  // scores less than the slot violation it creates, the battery is never
  // added and adding hull first gains nothing — the exact standoff the slot
  // comment describes, one level up.
  //
  // So the term is a floor plus a graded tail: any deficit at all costs 600,
  // which strictly exceeds one slot violation's 500, and its severity adds up
  // to 400 more on top. Eliminating a deficit therefore always beats the slot
  // it costs (600 > 500, so the Battery is taken), the following hull piece
  // then clears the slot, and a move that only *narrows* the deficit is still
  // visible through the tail. Capped at 1000 so a graded issue never
  // outweighs a plain binary one.
  // Engine Force vs Weight is the third rule needing grading, and the most
  // obviously so: adding an engine also adds weight, so a binary issue would
  // let a heavier engine look identical to a lighter one that actually
  // closes the gap. Normalized against weight, same shape as the power term
  // and for the same reason.
  const forceDeficit = Math.max(0, (totals.raw.weight ?? 0) - totals.engineForce)
  const forceShortfall = (totals.raw.weight ?? 0) > 0 ? forceDeficit / (totals.raw.weight ?? 1) : 0
  const forcePenalty = forceDeficit > 0 ? FORCE_FLOOR + forceShortfall * FORCE_TAIL : 0
  // Integrity is the fourth rule needing grading, and it arrived as a hard
  // issue only once the missing `checkMinIntegrity` was added -- so without a
  // graded term it would have landed as a 1000-point cliff on a stat that
  // moves continuously with every part placed. Graded against the *unclamped*
  // reading for the same reason every other proxy is: the displayed value
  // floors at 0, and a search steering by it goes blind exactly where the
  // violation is worst.
  //
  // The frameless case needs its own, much smaller charge, and getting this
  // wrong twice is what pinned the value. `integrityFactorUnclamped` returns
  // a -1e6 sentinel when Frame is 0, which saturates this term at its 1000
  // ceiling; applied as-is, the *first* module the search adds to an empty
  // build costs more than the validity issue it fixes, so nothing is ever
  // taken and every from-scratch build stalls. Skipping the term entirely
  // when Frame is 0 fixes that but opens the opposite hole: stripping *all*
  // hull then switches the rule off, which the search duly discovered,
  // returning a frameless ship rather than the one-piece-lighter one wanted.
  //
  // So: graded normally once there is Frame, and a flat charge below the
  // module-slot band (500) when there isn't. Small enough that a Generator on
  // an empty build still nets positive (fixes 1000, costs 500 slot + 250),
  // large enough that dropping to zero Frame is never an escape from a real
  // integrity deficit.
  const hasFrame = (totals.raw.frame ?? 0) > 0
  const integrityProxy = 100 * integrityFactorUnclamped(totals.raw.weight ?? 0, totals.raw.frame ?? 0)
  const integrityDeficit = hasFrame ? Math.max(0, MIN_INTEGRITY_PERCENT - integrityProxy) : 0
  const integrityPenalty = !hasFrame
    ? (totals.raw.weight ?? 0) > 0
      ? FRAMELESS_PENALTY
      : 0
    : integrityDeficit > 0
      ? INTEGRITY_FLOOR + (integrityDeficit / (integrityDeficit + MIN_INTEGRITY_PERCENT)) * INTEGRITY_TAIL
      : 0
  const powerDeficit = Math.max(0, totals.powerUsage - totals.powerStorage)
  const powerShortfall = totals.powerUsage > 0 ? powerDeficit / totals.powerUsage : 0
  const powerPenalty = powerDeficit > 0 ? POWER_FLOOR + powerShortfall * POWER_TAIL : 0
  // Only the *graded* integrity deficit displaces a hard issue. The frameless
  // charge above has no `min-integrity` issue behind it (checkMinIntegrity
  // stays quiet with no Frame), so counting it here would subtract 1000 for a
  // violation that was never added -- which silently deflated every score and
  // broke bootstrapping from an empty build.
  const gradedIssues =
    (slotShortfall > 0 ? 1 : 0) + (powerDeficit > 0 ? 1 : 0) + (forceDeficit > 0 ? 1 : 0) + (hasFrame && integrityDeficit > 0 ? 1 : 0)
  return {
    totals,
    violationScore:
      (hardIssueCount - gradedIssues) * 1000 +
      slotShortfall * 500 +
      engineOverflow * ENGINE_SLOT_WEIGHT +
      powerPenalty +
      forcePenalty +
      integrityPenalty +
      (missingRequiredFtl ? 800 : 0) +
      constraintGap,
    constraintGap,
    satisfied: hardIssueCount === 0 && allTrulySatisfied
  }
}

/**
 * Weights for the graded violation terms, which must sit in *different*
 * bands depending on what fixes them and what creates them. Each edge below
 * was learned by deadlocking the search; none is a tuning preference.
 *
 * A binary validity issue scores 1000, and a module-slot overflow 500 per
 * slot.
 *
 * **Power Storage: floor above 500.** It is fixed by adding a Battery, and a
 * Battery is an *internal module* — it costs a slot. If closing the deficit
 * scored less than the slot it creates, the Battery is never added and
 * adding hull first gains nothing.
 *
 * **Engine Force: total below 500.** The asymmetry is the point. Force is
 * fixed by adding an Engine, which is a `ShipPart` and costs *no* slot, so
 * there is no slot to outweigh — but a force deficit is typically *created*
 * by adding hull, which is the very move that fixes a slot overflow. Price
 * it above 500 and hull becomes unattractive, stranding the slot violation
 * forever: the fixture has hull weighing exactly one engine's force, so
 * every hull piece opens a deficit, and at a 550 floor the search stalled
 * with no hull at all.
 *
 * **Both strictly below 1000.** A move can fix a binary rule while creating
 * a graded deficit — adding the cockpit to an empty build resolves
 * `cockpit-count` but gives the ship weight it has no engine force for. At a
 * 1000 ceiling that trade nets exactly zero and the cockpit is never added.
 */
/**
 * How long a descent may run between yields — one frame at 60fps. See
 * runAutoFillSteps for why this is a time slice and not an iteration count.
 */
const YIELD_SLICE_MS = 16

export interface DescentOptions {
  /** Polled every iteration; returning true ends this descent and returns the position reached so far, which is always a real evaluated loadout. */
  shouldStop?: () => boolean
  /** Treat Engines like internal modules for the purposes of a per-hull-piece limit — see ShipTotals.engineSlotsUsed and evaluate()'s engine-slot term. */
  noEngineStacking?: boolean
}

const POWER_FLOOR = 550
const POWER_TAIL = 300
const FORCE_FLOOR = 300
const FORCE_TAIL = 150
/** Per over-capacity engine under "No engine stacking" — see the term's own comment in evaluate() for why it sits below FORCE_FLOOR. */
const ENGINE_SLOT_WEIGHT = 200
/**
 * Integrity's graded band. Fixed by adding Frame or cutting Weight, and a
 * hull piece adds *both* — so unlike the force term there is no single move
 * that reliably helps, and the search needs a gradient rather than a cliff to
 * find the hull materials whose frame outruns their weight. Floor above the
 * module-slot band (500) because it is a real game rule that blocks saving,
 * capped at 1000 so a graded issue never outweighs a plain binary one, the
 * same ceiling the power term uses.
 */
const INTEGRITY_FLOOR = 600
/**
 * The tail is asymptotic (`d / (d + floor)`) rather than clipped at the
 * threshold, and that detail is the whole term. Clipped, it goes flat once
 * integrity passes zero — on a badly overweight build every single hull
 * removal then scores identically, the search sees no gradient at all, and
 * the only visible "improvement" is stripping the hull down to no Frame,
 * which switches the rule off entirely. That is exactly what it did.
 * Asymptotic keeps every removal strictly better than the last, all the way
 * down, while still never reaching the 1000 a binary issue costs.
 */
const INTEGRITY_TAIL = 400
/** Charge for carrying weight with no Frame at all — see the integrity term in evaluate() for why it is small rather than the saturated 1000. */
const FRAMELESS_PENALTY = 250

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
  resolvePatches: PatchResolver,
  modeOverrides: Record<string, string>,
  activeOverrides: Record<string, boolean>,
  environment: ShipEnvironmentId,
  environmentTempC: number | undefined,
  inMotion: boolean,
  boosting: boolean,
  constraints: GoalConstraint[],
  ratioConstraints: RatioConstraint[],
  optimalFtlEngine: boolean,
  requireFtlEngine: boolean,
  noEngineStacking: boolean,
  score: (ev: EvalResult) => number
): Move | null {
  let best: Move | null = null
  let bestScore = EPSILON
  for (const candidateParts of candidateMoves(baseParts, candidates, bySlot)) {
    const evalResult = evaluate(candidateParts, resolvePatches, modeOverrides, activeOverrides, environment, environmentTempC, inMotion, boosting, constraints, ratioConstraints, optimalFtlEngine, requireFtlEngine, noEngineStacking)
    const s = score(evalResult)
    if (s > bestScore) {
      bestScore = s
      best = { parts: candidateParts, evalResult }
    }
  }
  return best
}

/**
 * Repeatedly takes whichever single move most reduces total violation,
 * starting from `startParts`/`startEval`, until satisfied or no further
 * move helps (or `maxSteps` is hit) — used by the combo lookahead below to
 * fully repair after a raw objective-improving move, not just one step (see
 * this file's own top-level doc comment for why one step often isn't
 * enough). `maxSteps` bounds worst-case cost the same way `maxIterations`
 * bounds the outer loop, since this can now run once per outer iteration.
 *
 * `protectedKeys` excludes the given candidate key(s) from this repair
 * chain entirely -- critical, not cosmetic: the whole point of this
 * function is to repair the fallout of one specific objective-improving
 * move (e.g. an Engine addition that blew out a power-ratio constraint),
 * but plain violation-reduction scoring can't tell "add 8 Generators" apart
 * from "undo the Engine that caused this" -- the latter is a strictly
 * bigger one-step violation reduction (straight back to the previously-
 * satisfied state) than any single incremental repair move, so an
 * unprotected repair search reliably backtracks and erases the very move
 * it was supposed to build on. Protecting that key removes the backtrack
 * option, forcing genuine forward repair.
 */
function repairToConvergence(
  startParts: ShipParts,
  startEval: EvalResult,
  candidates: Candidate[],
  bySlot: Map<string, Candidate[]>,
  resolvePatches: PatchResolver,
  modeOverrides: Record<string, string>,
  activeOverrides: Record<string, boolean>,
  environment: ShipEnvironmentId,
  environmentTempC: number | undefined,
  inMotion: boolean,
  boosting: boolean,
  constraints: GoalConstraint[],
  ratioConstraints: RatioConstraint[],
  optimalFtlEngine: boolean,
  requireFtlEngine: boolean,
  noEngineStacking: boolean,
  maxSteps: number,
  protectedKeys: string[]
): Move {
  const repairCandidates = candidates.filter((c) => !protectedKeys.includes(c.key))
  const repairBySlot = protectedKeys.length === 0 ? bySlot : groupBySlot(repairCandidates)
  let current = startParts
  let currentEval = startEval
  for (let i = 0; i < maxSteps && currentEval.violationScore > EPSILON; i++) {
    const step = bestMove(current, repairCandidates, repairBySlot, resolvePatches, modeOverrides, activeOverrides, environment, environmentTempC, inMotion, boosting, constraints, ratioConstraints, optimalFtlEngine, requireFtlEngine, noEngineStacking, (ev) => currentEval.violationScore - ev.violationScore)
    if (!step) break
    current = step.parts
    currentEval = step.evalResult
  }
  return { parts: current, evalResult: currentEval }
}

/**
 * Strips parts that don't earn their place: anything the search added whose
 * removal costs nothing on the objective and nothing on feasibility.
 *
 * Fixes a real reported bug ("auto-fill added headlights"). **21 ship parts
 * cost 0 SP and 0 weight** — all 3 Lights, all 3 Decoratives, all 8
 * Ammunition (whose stats bags are genuinely empty), both Stealth
 * Projectors, Power Projector, Gravitron, Magnetokinetic Shield Generator,
 * Paradoxical Battery. They are invisible to every constraint and to every
 * objective, so the descent has no reason to add them — but also, crucially, **no
 * reason to remove them**: a move needs gain > EPSILON to be taken, and
 * removing a free part scores exactly 0. `perturb()` injects them (65% of
 * its changes are additions, drawn uniformly from the whole pool), and they
 * then ride along whenever that restart wins on the strength of its *other*
 * perturbations. Reproduced on the reported build: seed 24301 returned
 * Power Projector x2, seeds 7 and 99 returned none — all three with an
 * identical objective of 49.17, which is the tell.
 *
 * Only ever prunes *down to the quantity the user started with* (0 for parts
 * they didn't have). A part the user placed themselves is intent, not
 * clutter, even if the search can prove it inert — locked or not.
 *
 * Accepts a removal only when it worsens neither the objective nor the
 * violation score, so this can never trade away a real gain; and it re-checks
 * after each step rather than in one pass, since two parts can be jointly
 * load-bearing while each looks free in isolation.
 *
 * Still needed after the `[NOT IMPL]` sweep (roadmap #24) removed several of
 * the worst offenders from the pool outright — Power Projector, Paradoxical
 * Battery, the Stealth Projectors, Magnetokinetic Shield Generator and 4
 * Ammunition are now `hidden`, but **11 zero-cost parts remain legitimately
 * selectable**: all 3 Lights, all 3 Decoratives, Gravitron, and 4 real
 * Ammunition. Those are genuinely obtainable and a player may well want
 * them, so they can't be filtered from the catalog — only kept from being
 * added by a search that has no reason to want them.
 */
function pruneFreeRiders(
  parts: ShipParts,
  startEval: EvalResult,
  originalParts: ShipParts,
  evalAt: (p: ShipParts) => EvalResult,
  objectiveValue: (ev: EvalResult) => number,
  objectiveSign: number
): Move {
  let current = parts
  let currentEval = startEval
  let changed = true
  while (changed) {
    changed = false
    for (const [key, qty] of Object.entries(current)) {
      const floor = originalParts[key] ?? 0
      if (qty <= floor) continue
      const trial = { ...current }
      if (qty - 1 <= 0) delete trial[key]
      else trial[key] = qty - 1
      const trialEval = evalAt(trial)
      const objectiveLoss = objectiveSign * (objectiveValue(currentEval) - objectiveValue(trialEval))
      if (objectiveLoss > EPSILON) continue // the part is actually earning its keep
      if (trialEval.violationScore > currentEval.violationScore + EPSILON) continue
      current = trial
      currentEval = trialEval
      changed = true
    }
  }
  return { parts: current, evalResult: currentEval }
}

/**
 * Generator form of a single greedy descent, yielding periodically so a UI
 * driver can paint and notice a Stop click *while the descent is running*.
 *
 * This exists because a descent is not the small unit it looks like. The
 * multi-restart search used to yield only *between* descents, and its first
 * descent is deadline-bounded by the **entire** time budget — so a build the
 * search finds hard (two ratio constraints was the reported case, where every
 * iteration drags a full repair-to-convergence chain behind it) spent the
 * whole budget inside descent #1, with the renderer blocked start to finish:
 * no progress bar, a dead Stop button, and an app that looks crashed until it
 * suddenly finishes.
 *
 * Yields are time-sliced rather than per-iteration. Iteration cost varies by
 * orders of magnitude with the constraint set, so "every N iterations" is
 * either too coarse to stay responsive or so fine that the driver's own
 * `await` dominates the search. A ~16ms slice keeps one frame's worth of work
 * between yields whatever an iteration happens to cost.
 */
export function* runAutoFillSteps(
  build: {
    parts: ShipParts
    patches?: Record<string, PatchAllocation[]>
    modeOverrides?: Record<string, string>
    activeOverrides?: Record<string, boolean>
    environment?: ShipEnvironmentId
    environmentTempC?: number
    inMotion?: boolean
    boosting?: boolean
  },
  lockedParts: Record<string, boolean>,
  goal: AutoFillGoal,
  maxIterations = DEFAULT_MAX_ITERATIONS,
  ownedRecipesOnly = false,
  optimalFtlEngine = false,
  /**
   * Optional wall-clock cutoff (epoch ms) for this single descent. Without
   * it a descent on an unbounded objective simply runs to `maxIterations`
   * however long that takes, which made the multi-restart search's
   * `timeBudgetMs` badly dishonest — measured at ~100s of real work for a
   * 12s budget, all of it inside restart #1. Checked once per outer
   * iteration (each is already an O(candidates) sweep, so a Date.now() per
   * iteration is free) and the partial descent is returned as-is: a greedy
   * descent's current position is always a real, evaluated loadout, never a
   * half-applied move.
   */
  deadline?: number,
  /**
   * The quantities the *user* actually placed, which pruneFreeRiders treats
   * as a floor it may never cut below. Must be passed separately by the
   * multi-restart search, because each restart hands `build.parts` a
   * **perturbed** loadout — so `build.parts` there is partly random noise,
   * not user intent. Defaulting the floor to `build.parts` (as this did at
   * first) silently protects exactly the injected junk the prune exists to
   * remove: the reported Power Projector x2 survived every restart because
   * the perturbation that added it also made it look original.
   */
  userParts: ShipParts = build.parts,
  /** Appended last so existing positional callers (tests included) are unaffected. See hasFtlEngine(). */
  requireFtlEngine = false,
  /** Fit the player's preferred patch loadout to parts the search places, so it sizes the build on patched stats. See preferredPatches(). */
  usePreferredPatches = false,
  /**
   * Grouped rather than appended positionally: this signature already carries
   * eleven positional parameters, and every further boolean added in a row is
   * one more call site that reads as a line of bare `false`s.
   */
  opts: DescentOptions = {}
): Generator<void, AutoFillResult> {
  const resolvePatches = usePreferredPatches
    ? preferredPatches(build.patches ?? {}, lockedParts, usePatchLoadoutStore.getState().loadout)
    : fixedPatches(build.patches ?? {})
  const modeOverrides = build.modeOverrides ?? {}
  const activeOverrides = build.activeOverrides ?? {}
  const environment = build.environment ?? DEFAULT_SHIP_ENVIRONMENT
  const environmentTempC = build.environmentTempC
  const inMotion = build.inMotion ?? false
  const boosting = build.boosting ?? false
  const candidates = buildCandidatePool(ownedRecipesOnly, optimalFtlEngine).filter((c) => !lockedParts[c.key])
  const bySlot = groupBySlot(candidates)
  const ratioConstraints = goal.ratioConstraints ?? []
  const objectiveSign = goal.direction === 'maximize' ? 1 : -1

  // The bound *beyond* the optimization direction is a required floor/ceiling
  // -- folded into `constraints` as a plain GoalConstraint on the objective's
  // own key, so it's never satisfied without clearing it, reusing all the
  // same real-vs-search-proxy handling evaluate() already does for every
  // other constraint. See AutoFillGoal.objectiveMin/objectiveMax's own doc comment.
  const requiredBound = goal.direction === 'maximize' ? goal.objectiveMin : goal.objectiveMax
  const constraints: GoalConstraint[] =
    requiredBound === undefined ? goal.constraints : [...goal.constraints, { statKey: goal.objectiveKey, op: goal.direction === 'maximize' ? '>=' : '<=', value: requiredBound }]

  // The bound *in* the optimization direction is a satisficing target --
  // once reached, further single-move "improvement" beyond it reads as zero
  // gain (both sides of the comparison clip to the same value), so the
  // search naturally stops chasing it further. Leaving it unset (the
  // default) means no cap -- keep maximizing/minimizing without bound.
  const satisficingBound = goal.direction === 'maximize' ? goal.objectiveMax : goal.objectiveMin
  const objectiveValue = (ev: EvalResult): number => {
    const v = getGoalStatSearchValue(ev.totals, goal.objectiveKey)
    if (satisficingBound === undefined) return v
    return goal.direction === 'maximize' ? Math.min(v, satisficingBound) : Math.max(v, satisficingBound)
  }

  const sweep = (baseParts: ShipParts, score: (ev: EvalResult) => number): Move | null =>
    bestMove(baseParts, candidates, bySlot, resolvePatches, modeOverrides, activeOverrides, environment, environmentTempC, inMotion, boosting, constraints, ratioConstraints, optimalFtlEngine, requireFtlEngine, noEngineStacking, score)

  const noEngineStacking = !!opts.noEngineStacking
  let current: ShipParts = { ...build.parts }
  let currentEval = evaluate(current, resolvePatches, modeOverrides, activeOverrides, environment, environmentTempC, inMotion, boosting, constraints, ratioConstraints, optimalFtlEngine, requireFtlEngine, noEngineStacking)
  let iterations = 0

  let lastYield = Date.now()
  for (; iterations < maxIterations; iterations++) {
    const now = Date.now()
    if (deadline !== undefined && now >= deadline) break
    if (opts.shouldStop?.()) break
    if (now - lastYield >= YIELD_SLICE_MS) {
      lastYield = now
      yield
    }
    let chosen: Move | null = null

    if (currentEval.violationScore > EPSILON) {
      // Repair: take whichever single change reduces total violation the most.
      chosen = sweep(current, (ev) => currentEval.violationScore - ev.violationScore)

      // Nothing helps in one move -- but that doesn't mean nothing helps.
      // Repair is otherwise strictly monotonic: it takes many steps, but
      // never one that makes things transiently worse, so it cannot cross a
      // valley. The reported case: a Power Production constraint needing
      // more Generators than there are module slots. Adding a Generator
      // closes constraint gap worth ~0.25 but opens a slot shortfall worth
      // 500, so it always looks worse; adding hull first helps nothing yet,
      // since there is no shortfall until the Generator exists. The descent
      // stalls with the constraint unmet.
      //
      // Same one-level lookahead the optimize phase below already uses, and
      // for the same reason -- scored on constraint gap rather than the
      // objective, since here it is a constraint that needs the trade. Take
      // the move that most reduces gap regardless of what it breaks, repair
      // the fallout to convergence, and keep the result only if the whole
      // package genuinely beats where we started.
      //
      // Only attempted when the plain sweep has already failed, so the
      // common case pays nothing: one extra repair chain on a step that
      // would otherwise have ended the descent.
      if (!chosen) {
        const gapBest = sweep(current, (ev) => currentEval.constraintGap - ev.constraintGap)
        if (gapBest && gapBest.evalResult.constraintGap < currentEval.constraintGap - EPSILON) {
          const increasedKeys = Object.keys(gapBest.parts).filter((k) => (gapBest.parts[k] ?? 0) > (current[k] ?? 0))
          const repaired = repairToConvergence(gapBest.parts, gapBest.evalResult, candidates, bySlot, resolvePatches, modeOverrides, activeOverrides, environment, environmentTempC, inMotion, boosting, constraints, ratioConstraints, optimalFtlEngine, requireFtlEngine, noEngineStacking, MAX_REPAIR_STEPS, increasedKeys)
          if (repaired.evalResult.violationScore < currentEval.violationScore - EPSILON) chosen = repaired
        }
      }
    } else {
      // Optimize, in two parts. First, the safe option: the best move that
      // improves the objective without breaking anything already satisfied.
      const safe = sweep(current, (ev) => (ev.violationScore <= EPSILON ? objectiveSign * (objectiveValue(ev) - objectiveValue(currentEval)) : -Infinity))
      const safeGain = safe ? objectiveSign * (objectiveValue(safe.evalResult) - objectiveValue(currentEval)) : -Infinity

      // Second, a one-level lookahead: the single best objective-improving
      // move regardless of feasibility, paired with a full repair-to-
      // convergence chain on top of it (not just one step -- see this
      // file's own top-level doc comment for why one step often isn't
      // enough, e.g. one Engine addition needing several Generators to
      // restore a power-ratio constraint, not just one). If that combined
      // result comes out fully satisfied and still nets a real objective
      // gain, it's a legitimate trade the "safe" sweep above could never
      // reach on its own, since no partial subset of it clears the safe bar.
      const rawBest = sweep(current, (ev) => objectiveSign * (objectiveValue(ev) - objectiveValue(currentEval)))
      let combo: Move | null = null
      if (rawBest && rawBest.evalResult.violationScore > EPSILON) {
        const increasedKeys = Object.keys(rawBest.parts).filter((k) => (rawBest.parts[k] ?? 0) > (current[k] ?? 0))
        const repaired = repairToConvergence(rawBest.parts, rawBest.evalResult, candidates, bySlot, resolvePatches, modeOverrides, activeOverrides, environment, environmentTempC, inMotion, boosting, constraints, ratioConstraints, optimalFtlEngine, requireFtlEngine, noEngineStacking, MAX_REPAIR_STEPS, increasedKeys)
        if (repaired.evalResult.violationScore <= EPSILON) {
          const comboGain = objectiveSign * (objectiveValue(repaired.evalResult) - objectiveValue(currentEval))
          if (comboGain > EPSILON) combo = repaired
        }
      }
      const comboGain = combo ? objectiveSign * (objectiveValue(combo.evalResult) - objectiveValue(currentEval)) : -Infinity

      chosen = comboGain > safeGain ? combo : safe
    }

    if (!chosen) break
    current = chosen.parts
    currentEval = chosen.evalResult
  }

  // Run per descent rather than once at the end of the whole search: it keeps
  // every candidate loadout free of clutter, so isBetter() compares like with
  // like across restarts. Cost is a handful of evaluations against the
  // thousands a descent already did.
  const pruned = pruneFreeRiders(
    current,
    currentEval,
    userParts,
    (p) => evaluate(p, resolvePatches, modeOverrides, activeOverrides, environment, environmentTempC, inMotion, boosting, constraints, ratioConstraints, optimalFtlEngine, requireFtlEngine, noEngineStacking),
    objectiveValue,
    objectiveSign
  )
  current = pruned.parts
  currentEval = pruned.evalResult

  return {
    parts: current,
    totals: currentEval.totals,
    satisfied: currentEval.satisfied,
    iterations,
    hitIterationLimit: iterations >= maxIterations
  }
}

/** Synchronous drain of runAutoFillSteps, for callers with no UI to keep responsive (tests, and the non-generator search entry point). */
export function runAutoFill(...args: Parameters<typeof runAutoFillSteps>): AutoFillResult {
  const iterator = runAutoFillSteps(...args)
  let step = iterator.next()
  while (!step.done) step = iterator.next()
  return step.value
}

/**
 * Multi-restart ("basin hopping") wrapper around runAutoFill's single greedy
 * descent — the productive way to spend a larger time budget on this problem.
 *
 * Measured first, rather than assumed: simply raising `maxIterations` does
 * **nothing**. A descent from the reported real build converges after ~31
 * iterations and stops, giving byte-identical results at a cap of 150, 500,
 * 1000 or 2000 (~1s each) — greedy hill-climbing halts the moment no single
 * move improves anything, so extra budget is never consumed. Restarting from
 * a randomly perturbed version of the best-known loadout is what actually
 * explores more of the space: each restart is a fresh descent into a
 * possibly-different basin, and local optima demonstrably exist here (a
 * deliberately over-seeded hull start converged to 46.19 Boost Speed where
 * the standard start reaches 49.10).
 *
 * Best-of-all-restarts is kept, and the *starting* solution is always among
 * the candidates, so this can only ever match or beat a single descent —
 * never do worse.
 */
export interface AutoFillSearchOptions {
  maxIterations?: number
  ownedRecipesOnly?: boolean
  /** See buildCandidatePool/optimalFtlWeightCap — keeps total ship weight within the equipped FTL Engine's published "Optimal up to" weight, and restricts the FTL Engine slot to engines that publish one. */
  optimalFtlEngine?: boolean
  /** Keep an FTL Engine in the build. Not a game rule — a ship without one simply can't leave its system, so a search that strips it produces a build the player can't use. See hasFtlEngine(). */
  requireFtlEngine?: boolean
  /** Fit the preferred patch loadout while searching, so quantities are chosen against patched stats rather than bolted on afterwards. See preferredPatches(). */
  usePreferredPatches?: boolean
  /** Wall-clock ceiling across every restart. Descents are themselves deadline-bounded (see runAutoFill's `deadline`), so overshoot is now one outer iteration's sweep rather than a whole unbounded descent — close to a hard ceiling, but still not an interrupt. */
  timeBudgetMs?: number
  /** Hard ceiling on restarts, whichever limit is hit first. */
  maxRestarts?: number
  /** Seeds the perturbation RNG — fixed by default so a given build+goal always searches identically (reproducible results, and testable). */
  seed?: number
  /** Called after each descent with progress so a UI can show real movement rather than an indefinite spinner. */
  onProgress?: (progress: AutoFillProgress) => void
  /** Polled every descent iteration; returning true stops the search and returns the best result found so far. */
  shouldCancel?: () => boolean
  /** See DescentOptions.noEngineStacking. */
  noEngineStacking?: boolean
}

export interface AutoFillProgress {
  restart: number
  maxRestarts: number
  elapsedMs: number
  /** The best *real* (displayed) objective value found so far, or null before any satisfying loadout exists. */
  bestObjective: number | null
  bestSatisfied: boolean
}

export interface AutoFillSearchResult extends AutoFillResult {
  /** How many descents ran (1 = the initial descent only). */
  restarts: number
  elapsedMs: number
  /** True if the search stopped because `shouldCancel` returned true — the result is still the best found so far, same as any other early stop. */
  cancelled: boolean
  /** True if the search stopped because `timeBudgetMs` ran out rather than exhausting `maxRestarts`. */
  hitTimeBudget: boolean
}

/** Small deterministic PRNG (mulberry32) — avoids a dependency and keeps a given seed's search reproducible across runs/machines, unlike Math.random(). */
function makeRng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Randomly nudges a loadout to kick the next descent into a different basin:
 * a handful of unlocked candidate keys get their quantity bumped up or down.
 * Deliberately crude — the following descent does the actual optimizing, this
 * only has to land somewhere far enough away to be a genuinely different
 * starting point.
 */
function perturb(parts: ShipParts, candidates: Candidate[], rng: () => number): ShipParts {
  if (candidates.length === 0) return parts
  const next = { ...parts }
  const changes = 1 + Math.floor(rng() * 4)
  for (let i = 0; i < changes; i++) {
    const candidate = candidates[Math.floor(rng() * candidates.length)]
    const current = next[candidate.key] ?? 0
    // Bias toward adding: removals are already cheap for a descent to find on
    // its own, whereas "try substantially more of this part" is exactly the
    // move a single-unit-step descent struggles to reach.
    const delta = rng() < 0.65 ? 1 + Math.floor(rng() * 4) : -(1 + Math.floor(rng() * 2))
    const updated = Math.max(0, current + delta)
    if (updated === 0) delete next[candidate.key]
    else next[candidate.key] = updated
  }
  return next
}

/** Ranks two candidate results: satisfied always beats unsatisfied; then better objective; then (for two unsatisfied results) closer to feasible. */
function isBetter(candidate: AutoFillResult, incumbent: AutoFillResult, goal: AutoFillGoal): boolean {
  if (candidate.satisfied !== incumbent.satisfied) return candidate.satisfied
  const sign = goal.direction === 'maximize' ? 1 : -1
  const a = getGoalStatValue(candidate.totals, goal.objectiveKey)
  const b = getGoalStatValue(incumbent.totals, goal.objectiveKey)
  if (Math.abs(a - b) > EPSILON) return sign * (a - b) > 0
  if (!candidate.satisfied) return candidate.totals.validityIssues.length < incumbent.totals.validityIssues.length
  return false
}

export function runAutoFillSearch(
  build: {
    parts: ShipParts
    patches?: Record<string, PatchAllocation[]>
    modeOverrides?: Record<string, string>
    activeOverrides?: Record<string, boolean>
    environment?: ShipEnvironmentId
    environmentTempC?: number
    inMotion?: boolean
    boosting?: boolean
  },
  lockedParts: Record<string, boolean>,
  goal: AutoFillGoal,
  options: AutoFillSearchOptions = {}
): AutoFillSearchResult {
  const iterator = runAutoFillSearchSteps(build, lockedParts, goal, options)
  let step = iterator.next()
  while (!step.done) step = iterator.next()
  return step.value
}

/**
 * Generator form of runAutoFillSearch — yields an `AutoFillProgress` after
 * every descent and returns the final result, letting the caller decide what
 * happens between descents. `runAutoFillSearch` above just drains it
 * synchronously; the UI drives it one step at a time with an `await` in
 * between so the renderer can actually paint progress and notice a Cancel
 * click (each descent is a tight synchronous loop that would otherwise block
 * the single renderer thread for the entire search). One implementation, two
 * drive modes — no duplicated search logic.
 */
export function* runAutoFillSearchSteps(
  build: {
    parts: ShipParts
    patches?: Record<string, PatchAllocation[]>
    modeOverrides?: Record<string, string>
    activeOverrides?: Record<string, boolean>
    environment?: ShipEnvironmentId
    environmentTempC?: number
    inMotion?: boolean
    boosting?: boolean
  },
  lockedParts: Record<string, boolean>,
  goal: AutoFillGoal,
  options: AutoFillSearchOptions = {}
): Generator<AutoFillProgress, AutoFillSearchResult, void> {
  const {
    maxIterations = DEFAULT_MAX_ITERATIONS,
    ownedRecipesOnly = false,
    optimalFtlEngine = false,
    requireFtlEngine = false,
    usePreferredPatches = false,
    timeBudgetMs = 20000,
    maxRestarts = 200,
    seed = 0x5eed,
    onProgress,
    noEngineStacking = false,
    shouldCancel
  } = options
  const startedAt = Date.now()
  const rng = makeRng(seed)
  const candidates = buildCandidatePool(ownedRecipesOnly, optimalFtlEngine).filter((c) => !lockedParts[c.key])

  // Every descent is bounded by the *overall* budget, not by a per-descent
  // share of it. Rationing the budget was tried and measurably lost: capping
  // each descent at a quarter of the budget bought 4 restarts instead of 1
  // but dropped max Boost Speed on real data from 259.9 to 173.2, because
  // that descent is still improving when the ration runs out. Restarts only
  // pay off once a descent has actually converged — and a converged descent
  // returns immediately, so it never hits this deadline in the first place.
  // Descents that *do* hit it are exactly the ones where more depth beats
  // more breadth.
  const descentDeadline = (): number => startedAt + timeBudgetMs

  let best: AutoFillResult | null = null
  let restarts = 0
  let cancelled = false
  let hitTimeBudget = false

  const progress = (): AutoFillProgress => ({
    // Reported as 1 while the very first descent is still running: the search
    // is on its first restart, it just hasn't finished it yet.
    restart: Math.max(restarts, 1),
    maxRestarts,
    elapsedMs: Date.now() - startedAt,
    // Null until the first descent lands, which is exactly what this field
    // already means everywhere else ("no result yet").
    bestObjective: best ? getGoalStatValue(best.totals, goal.objectiveKey) : null,
    bestSatisfied: best?.satisfied ?? false
  })

  /**
   * Runs one descent, surfacing a progress tick for each of its *internal*
   * yields. This is what keeps the UI alive during a single long descent —
   * before it, the first descent ran to completion before the generator ever
   * yielded, so a hard search froze the app for its whole budget.
   */
  const descent = function* (startParts: ShipParts): Generator<AutoFillProgress, AutoFillResult> {
    const inner = runAutoFillSteps(
      { ...build, parts: startParts },
      lockedParts,
      goal,
      maxIterations,
      ownedRecipesOnly,
      optimalFtlEngine,
      descentDeadline(),
      // `build.parts` is deliberately the prune floor even on a restart: the
      // perturbed loadout is that descent's starting point, but only what the
      // user actually placed is protected from pruning.
      build.parts,
      requireFtlEngine,
      usePreferredPatches,
      { shouldStop: shouldCancel, noEngineStacking }
    )
    for (;;) {
      const step = inner.next()
      if (step.done) return step.value
      yield progress()
    }
  }

  // Emitted before any work happens, so the modal renders its progress bar
  // immediately rather than after the first descent.
  onProgress?.(progress())
  yield progress()

  // Tracked separately from `best` purely so the type stays non-null through
  // the restart loop; `best` is the nullable one progress() reads.
  let bestSoFar = yield* descent(build.parts)
  best = bestSoFar
  restarts = 1
  onProgress?.(progress())
  yield progress()

  while (restarts < maxRestarts) {
    if (shouldCancel?.()) {
      cancelled = true
      break
    }
    if (Date.now() - startedAt >= timeBudgetMs) {
      hitTimeBudget = true
      break
    }
    const candidate = yield* descent(perturb(bestSoFar.parts, candidates, rng))
    restarts++
    if (isBetter(candidate, bestSoFar, goal)) bestSoFar = candidate
    best = bestSoFar
    onProgress?.(progress())
    yield progress()
  }

  // A Stop during the *first* descent ends it early, so this can be reached
  // with cancelled already true.
  if (shouldCancel?.()) cancelled = true
  return { ...bestSoFar, restarts, elapsedMs: Date.now() - startedAt, cancelled, hitTimeBudget }
}
