import { fmt } from '../../craftingCalculator/format'
import { useEscapeKey } from '../../../lib/useEscapeKey'

/**
 * What's actually inside the Power section's "Other Modules" figure.
 *
 * That card is a residual — everything sharing the game's `PowerUsage`
 * attribute once Mining Lasers and Shields have been split out into their
 * own cards — so on a real build it lumps together lights, radars, the
 * cockpit, scanners and heat tools with no way to see which of them is
 * costing anything. This is that list.
 *
 * Rows are per item name rather than per placed part key, so the several
 * patch allocations a single part key can carry merge back into the one
 * line the player thinks of them as. Only parts actually drawing power
 * appear: a module toggled off contributes nothing and isn't listed.
 */
export default function ModulePowerBreakdown({
  rows,
  total,
  onClose
}: {
  rows: { itemName: string; category: string; qty: number; powerUsage: number }[]
  total: number
  onClose: () => void
}): React.JSX.Element {
  useEscapeKey(onClose)
  return (
    <div
      className="prompt-dialog-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="prompt-dialog-panel module-power-panel">
        <div className="prompt-dialog-title">Other Modules — power draw</div>
        <div className="prompt-dialog-message">
          Everything sharing the game&apos;s Power Usage attribute except Mining Lasers and Shields, which have their own
          cards. Modules switched off aren&apos;t drawing anything, so they don&apos;t appear here.
        </div>
        <div className="plan-mats-table">
          <div className="plan-row plan-header-row">
            <span className="plan-cell name" />
            <span className="plan-cell qty">Qty</span>
            <span className="plan-cell val">Each</span>
            <span className="plan-cell wt">Draw</span>
          </div>
          {rows.length === 0 ? (
            <div className="plan-empty">No other modules are drawing power.</div>
          ) : (
            rows.map((row) => (
              <div className="plan-row" key={row.itemName}>
                <span className="plan-cell name">
                  {row.itemName} <span className="unit">{row.category}</span>
                </span>
                <span className="plan-cell qty">{fmt(row.qty)}×</span>
                <span className="plan-cell val">{fmt(row.powerUsage / row.qty)} MA</span>
                <span className="plan-cell wt">{fmt(row.powerUsage)} MA</span>
              </div>
            ))
          )}
          {rows.length > 0 && (
            <div className="plan-row plan-total-row">
              <span className="plan-cell name">Total</span>
              <span className="plan-cell qty" />
              <span className="plan-cell val" />
              <span className="plan-cell wt">{fmt(total)} MA</span>
            </div>
          )}
        </div>
        <div className="prompt-dialog-actions">
          <button type="button" className="prompt-dialog-btn prompt-dialog-btn--primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  )
}
