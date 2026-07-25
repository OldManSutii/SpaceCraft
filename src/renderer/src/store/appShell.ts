import { create } from 'zustand'

export type TabId = 'base-planner' | 'crafting-calculator' | 'corp-requests' | 'ship-planner'

export interface MaterialsHandoff {
  /** Label for the new plan, e.g. "Steel Materials — materials". */
  name: string
  /** itemName -> quantity needed. */
  materials: Record<string, number>
}

interface AppShellState {
  activeTab: TabId
  setActiveTab: (tab: TabId) => void

  /**
   * The direct in-memory replacement for the old base64-URL-param/popup
   * hand-off (see docs/TOOLS-HANDOVER.md §5). Base Planner and Corp Requests
   * call sendMaterialsToCraftingPlan(), which stashes the payload here and
   * switches to the Crafting Calculator tab; the Crafting Calculator view
   * consumes it via consumeHandoff() on mount/update.
   */
  pendingHandoff: MaterialsHandoff | null
  sendMaterialsToCraftingPlan: (payload: MaterialsHandoff) => void
  consumeHandoff: () => MaterialsHandoff | null
}

export const useAppShell = create<AppShellState>((set, get) => ({
  activeTab: 'base-planner',
  setActiveTab: (tab) => set({ activeTab: tab }),

  pendingHandoff: null,
  sendMaterialsToCraftingPlan: (payload) =>
    set({ pendingHandoff: payload, activeTab: 'crafting-calculator' }),
  consumeHandoff: () => {
    const pending = get().pendingHandoff
    if (pending) set({ pendingHandoff: null })
    return pending
  }
}))
