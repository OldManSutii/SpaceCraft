import { useAppShell } from '../../store/appShell'
import type { CorpRequestDef } from './types'
import { useCorpRequestsStore } from './store'
import { alertDialog } from '../../lib/nativeDialogs'

/**
 * Hands a request's item list off to the Crafting Calculator as a new plan.
 * Weekly requests send only the remaining amount still owed (needed minus
 * delivered) — items already fully delivered are left out. Repeatable
 * requests have no delivered-progress concept, so they always send the full
 * needed quantity. This replaces the legacy base64-URL-param/popup hand-off
 * with a direct call into the shared app-shell store (see docs/TOOLS-HANDOVER.md §5).
 */
export function useSendRequestToCraftingPlan(): (req: CorpRequestDef) => void {
  const getDelivered = useCorpRequestsStore((s) => s.getDelivered)
  const sendMaterialsToCraftingPlan = useAppShell((s) => s.sendMaterialsToCraftingPlan)

  return (req: CorpRequestDef) => {
    const mats: Record<string, number> = {}
    req.items.forEach((item) => {
      if (req.repeatable) {
        mats[item.name] = (mats[item.name] || 0) + item.needed
      } else {
        const delivered = getDelivered(item.id, item.needed)
        const remaining = Math.max(0, item.needed - delivered)
        if (remaining > 0) mats[item.name] = (mats[item.name] || 0) + remaining
      }
    })

    if (Object.keys(mats).length === 0) {
      alertDialog(
        req.repeatable
          ? 'This request has no items to craft.'
          : 'Everything on this request has already been delivered — nothing left to craft.'
      )
      return
    }

    sendMaterialsToCraftingPlan({ name: req.title + ' — materials', materials: mats })
  }
}
