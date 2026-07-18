import { useEffect } from 'react'
import { useAppShell } from '../store/appShell'

export default function CraftingCalculatorView(): React.JSX.Element {
  // This view stays mounted even while another tab is active (see App.tsx),
  // so the effect must depend on pendingHandoff itself — not just run once
  // on mount — otherwise a hand-off that arrives after the initial mount
  // would never be consumed.
  const pendingHandoff = useAppShell((s) => s.pendingHandoff)
  const consumeHandoff = useAppShell((s) => s.consumeHandoff)

  useEffect(() => {
    if (!pendingHandoff) return
    const pending = consumeHandoff()
    if (pending) {
      // TODO(#3): create a new plan from pending.materials once the plan
      // store exists, mirroring importPlanFromMaterials() from the legacy tool.
      console.log('Received materials hand-off (not yet wired up):', pending)
    }
  }, [pendingHandoff, consumeHandoff])

  return (
    <div className="wrap">
      <div className="eyebrow">SPACE CRAFT // FABRICATION DIVISION</div>
      <h1>Crafting Calculator</h1>
      <p className="text-muted">Coming soon — recipe database + crafting plan port in progress.</p>
    </div>
  )
}
