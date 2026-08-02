import { useMemo } from 'react'
import { computePlanSummary } from '../planSummary'
import { fmt, fmtSigned, formatDuration } from '../format'
import { useCraftingPlansStore } from '../store'
import { useSettingsStore } from '../../../store/settings'
import { useBlueprintOwnershipStore } from '../blueprintStore'
import BreakdownTree from './BreakdownTree'
import JumpableName from './JumpableName'

export default function PlanSummaryPanel({
  onJump,
  /**
   * Buttons that act on the plan's *contents* (Show all plan cards, Sync
   * from active bases) rather than on which plan is selected. Rendered next
   * to "Items to craft" here rather than in PlanSelectorBar, mirroring the
   * Ship Planner's ShipTotalsPanel putting Patch Loadout/Auto-Fill next to
   * "Current Status" rather than in BuildSelectorBar.
   */
  headerActions
}: {
  onJump: (name: string) => void
  headerActions?: React.ReactNode
}): React.JSX.Element {
  const planState = useCraftingPlansStore((s) => s.activeState())
  const setQty = useCraftingPlansStore((s) => s.setQty)
  const setStock = useCraftingPlansStore((s) => s.setStock)
  const setMachineCount = useCraftingPlansStore((s) => s.setMachineCount)
  const toggleBreakdown = useCraftingPlansStore((s) => s.toggleBreakdown)
  const removeFromPlan = useCraftingPlansStore((s) => s.removeFromPlan)
  const showUnobtainable = useSettingsStore((s) => s.showUnobtainable)
  const ownedRecipeKeys = useBlueprintOwnershipStore((s) => s.ownedRecipeKeys)

  // showUnobtainable/ownedRecipeKeys aren't read directly by computePlanSummary
  // -- they're dependencies because computePlanSummary calls
  // bestOwnedRecipeIndex()/isRecipeAvailable() internally, which read both
  // settings stores outside of React's data flow.
  const summary = useMemo(() => computePlanSummary(planState), [planState, showUnobtainable, ownedRecipeKeys])

  if (planState.flagged.length === 0) {
    return (
      <div className="plan-panel-header">
        <div className="plan-empty" style={{ flex: 1 }}>
          No items flagged yet — check &quot;Add to crafting plan&quot; on any card below to build a summary here.
        </div>
        {headerActions}
      </div>
    )
  }

  return (
    <div>
      <div className="plan-panel-header">
        <div className="plan-section-label">Items to craft ({summary.itemRows.length})</div>
        {headerActions}
      </div>
      <div className="plan-items-table">
        <div className="plan-row plan-header-row">
          <span className="plan-cell name" />
          <span className="plan-cell qty">Target</span>
          <span className="plan-cell have">Have</span>
          <span className="plan-cell tocraft">To Craft</span>
          <span className="plan-cell val">Value</span>
          <span className="plan-cell wt">Weight</span>
          <span className="plan-cell gain">Gain/Loss</span>
          <span className="plan-cell breakdown" />
          <span className="plan-cell remove" />
        </div>
        {summary.itemRows.map((r) => (
          <div className="plan-row" key={r.name}>
            <span className="plan-cell name">
              <div className="plan-item-title">
                <JumpableName name={r.name} onJump={onJump} />
              </div>
              <div className="plan-item-via">via {r.via}</div>
              {r.byproductValue > 0 && <div className="plan-item-byp">+₵{fmt(r.byproductValue)} from byproducts</div>}
            </span>
            <span className="plan-cell qty">
              <input
                type="number"
                min={0}
                step="any"
                value={r.qty}
                aria-label={`Target quantity for ${r.name}`}
                onChange={(e) => {
                  const v = parseFloat(e.target.value)
                  setQty(r.name, Number.isNaN(v) || v < 0 ? 0 : v)
                }}
              />
            </span>
            <span className="plan-cell have">
              <input
                type="number"
                min={0}
                step="any"
                value={r.have}
                aria-label={`Quantity already in stock for ${r.name}`}
                onChange={(e) => {
                  const v = parseFloat(e.target.value)
                  setStock(r.name, Number.isNaN(v) || v < 0 ? 0 : v)
                }}
              />
            </span>
            <span className="plan-cell tocraft" title="Target minus have — not directly editable">
              {fmt(r.toCraft)}
              {r.excessQty > 0 && (
                <div
                  className="plan-item-excess"
                  title={`Recipes can't be run partially — this recipe's batch size means crafting enough to cover ${fmt(r.toCraft)}× also produces this much extra`}
                >
                  +{fmt(r.excessQty)} excess
                </div>
              )}
            </span>
            <span className="plan-cell val">₵{fmt(r.value)}</span>
            <span className="plan-cell wt">{fmt(r.weight)} SU</span>
            <span className={`plan-cell gain ${r.gainLoss >= 0 ? 'pos' : 'neg'}`}>{fmtSigned(r.gainLoss)}</span>
            <span className="plan-cell breakdown">
              <button
                type="button"
                className={`bd-toggle-btn${r.breakdownEnabled ? ' active' : ''}`}
                disabled={r.breakdownForced}
                title={
                  r.breakdownForced
                    ? "Covered by stock on its own, but still needed elsewhere in the plan — can't stop breaking this down until that's resolved"
                    : r.breakdownEnabled
                      ? 'Hide full breakdown'
                      : 'Show full breakdown'
                }
                aria-label={`Toggle full breakdown for ${r.name}`}
                onClick={() => toggleBreakdown(r.name)}
              >
                ⚒
              </button>
            </span>
            <span className="plan-cell remove">
              <button
                type="button"
                className="plan-remove-btn"
                title="Remove from plan"
                aria-label={`Remove ${r.name} from plan`}
                onClick={() => removeFromPlan(r.name)}
              >
                ✕
              </button>
            </span>
          </div>
        ))}
        <div className="plan-row plan-total-row">
          <span className="plan-cell name">Total</span>
          <span className="plan-cell qty" />
          <span className="plan-cell have" />
          <span className="plan-cell tocraft" />
          <span className="plan-cell val">₵{fmt(summary.totalCraftedValue)}</span>
          <span className="plan-cell wt">{fmt(summary.totalCraftedWeight)} SU</span>
          <span className={`plan-cell gain ${summary.totalGainLoss >= 0 ? 'pos' : 'neg'}`}>{fmtSigned(summary.totalGainLoss)}</span>
          <span className="plan-cell breakdown" />
          <span className="plan-cell remove" />
        </div>
      </div>

      <BreakdownTree
        trees={summary.combinedTrees}
        breakdownItemNames={summary.breakdownItemNames}
        flaggedNames={new Set(planState.flagged)}
        forcedBreakdownNames={summary.forcedBreakdownNames}
        onJump={onJump}
      />

      {summary.craftsRequiredSorted.length > 0 && (
        <>
          <div className="plan-section-label">Crafts Required ({summary.craftsRequiredSorted.length})</div>
          <div className="plan-crafts-table">
            <div className="plan-row plan-header-row">
              <span className="plan-cell name" />
              <span className="plan-cell needed">Needed</span>
              <span className="plan-cell have">Have</span>
              <span className="plan-cell tocraft">To Craft</span>
              <span className="plan-cell excess">Excess</span>
            </div>
            {summary.craftsRequiredSorted.map((r) => (
              <div className="plan-row" key={r.name}>
                <span className="plan-cell name">
                  <JumpableName name={r.name} onJump={onJump} />
                </span>
                <span className="plan-cell needed">{fmt(r.needed)}×</span>
                <span className="plan-cell have">
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={r.have}
                    aria-label={`Quantity already in stock for ${r.name}`}
                    onChange={(e) => {
                      const v = parseFloat(e.target.value)
                      setStock(r.name, Number.isNaN(v) || v < 0 ? 0 : v)
                    }}
                  />
                </span>
                <span className="plan-cell tocraft" title="Needed minus have — not directly editable">
                  {fmt(r.toCraft)}
                </span>
                <span className="plan-cell excess">
                  {r.excess > 0 ? (
                    <span title={`Recipes can't be run partially — this recipe's batch size means crafting enough to cover ${fmt(r.toCraft)}× also produces this much extra`}>
                      +{fmt(r.excess)}
                    </span>
                  ) : (
                    '—'
                  )}
                </span>
              </div>
            ))}
          </div>
        </>
      )}

      <div className="plan-section-label">Items &amp; Materials Needed</div>
      <div className="plan-mats-table">
        {summary.materialRows.length > 0 && (
          <div className="plan-row plan-header-row">
            <span className="plan-cell name" />
            <span className="plan-cell qty">Qty</span>
            <span className="plan-cell val">Value</span>
            <span className="plan-cell wt">Weight</span>
          </div>
        )}
        {summary.materialRows.length === 0 ? (
          <div className="plan-empty">None — built straight from raw materials.</div>
        ) : (
          summary.materialRows.map((r) => (
            <div className="plan-row" key={r.name}>
              <span className="plan-cell name">
                <JumpableName name={r.name} onJump={onJump} />
              </span>
              <span className="plan-cell qty">{fmt(r.qty)}×</span>
              <span className="plan-cell val">₵{fmt(r.value)}</span>
              <span className="plan-cell wt">{fmt(r.weight)} SU</span>
            </div>
          ))
        )}
        {summary.materialRows.length > 0 && (
          <div className="plan-row plan-total-row">
            <span className="plan-cell name">Total</span>
            <span className="plan-cell qty" />
            <span className="plan-cell val">₵{fmt(summary.totalMatValue)}</span>
            <span className="plan-cell wt">{fmt(summary.totalMatWeight)} SU</span>
          </div>
        )}
      </div>

      {summary.byproductRows.length > 0 && (
        <>
          <div className="plan-section-label">Byproducts produced</div>
          <div className="plan-mats-table">
            <div className="plan-row plan-header-row">
              <span className="plan-cell name" />
              <span className="plan-cell qty">Qty</span>
              <span className="plan-cell val">Value</span>
              <span className="plan-cell wt">Weight</span>
            </div>
            {summary.byproductRows.map((r) => (
              <div className="plan-row" key={r.name}>
                <span className="plan-cell name">{r.name}</span>
                <span className="plan-cell qty">{fmt(r.qty)}×</span>
                <span className="plan-cell val">₵{fmt(r.value)}</span>
                <span className="plan-cell wt">{fmt(r.weight)} SU</span>
              </div>
            ))}
            <div className="plan-row plan-total-row">
              <span className="plan-cell name">Total</span>
              <span className="plan-cell qty" />
              <span className="plan-cell val">₵{fmt(summary.totalBypValue)}</span>
              <span className="plan-cell wt">{fmt(summary.totalBypWeight)} SU</span>
            </div>
          </div>
        </>
      )}

      {summary.machineRows.length > 0 && (
        <>
          <div className="plan-section-label">Crafting machines</div>
          <div className="plan-machines-table">
            <div className="plan-row plan-header-row">
              <span className="plan-cell name">Machine</span>
              <span className="plan-cell qty">Owned</span>
              <span className="plan-cell val">Total needed</span>
              <span className="plan-cell wt">Per machine</span>
            </div>
            {summary.machineRows.map((r) => (
              <div className={`plan-row${r.isBottleneck ? ' bottleneck' : ''}`} key={r.machine}>
                <span className="plan-cell name">
                  {r.machine}
                  {r.isBottleneck && (
                    <span className="bottleneck-tag" title="This machine is currently what's limiting the total crafting time below — raising its Owned count is the only thing that will speed it up.">
                      ⏱ bottleneck
                    </span>
                  )}
                </span>
                <span className="plan-cell qty">
                  <input
                    type="number"
                    min={1}
                    step={1}
                    value={r.count}
                    aria-label={`Number of ${r.machine} owned`}
                    onChange={(e) => {
                      const v = parseInt(e.target.value, 10)
                      setMachineCount(r.machine, Number.isNaN(v) || v < 1 ? 1 : v)
                    }}
                  />
                </span>
                <span className="plan-cell val">{formatDuration(r.raw)}</span>
                <span className="plan-cell wt">{formatDuration(r.adjusted)}</span>
              </div>
            ))}
          </div>
          <div className="plan-overall plan-overall-time">
            <span className="plan-overall-label">
              Total crafting time — via machine <span className="plan-overall-sub">(bottlenecked by slowest machine, given how many you own)</span>
            </span>
            <span className="plan-overall-value">{formatDuration(summary.bottleneckSeconds)}</span>
          </div>
          <div className="plan-overall plan-overall-time">
            <span className="plan-overall-label">
              Total crafting time — via handcraft <span className="plan-overall-sub">(only steps with a hand-craft option; not affected by machine count)</span>
            </span>
            <span className="plan-overall-value">{formatDuration(summary.totalHandSeconds)}</span>
          </div>
          <div className="plan-overall plan-overall-time">
            <span className="plan-overall-label">
              Total crafting time — handcraft + machine{' '}
              <span className="plan-overall-sub">(splits each step between hand-crafting and idle machine time to finish it sooner)</span>
            </span>
            <span className="plan-overall-value">{formatDuration(summary.totalHybridSeconds)}</span>
          </div>
        </>
      )}

      <div className={`plan-overall ${summary.overallGainLoss >= 0 ? 'pos' : 'neg'}`}>
        <span className="plan-overall-label">
          Overall gain / loss <span className="plan-overall-sub">(value of To Craft − materials needed, incl. stock)</span>
        </span>
        <span className="plan-overall-value">{fmtSigned(summary.overallGainLoss)}</span>
      </div>
    </div>
  )
}
