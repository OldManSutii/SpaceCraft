import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import { createElectronStorage } from '../../store/persist'
import { insertAfter, moveInOrder, reconcileOrder } from '../../lib/registryOrder'
import { ITEMS } from './data'
import { bestOwnedRecipeIndex } from './blueprintStore'
import type { CraftingPlan, PlanState, PlansRegistry } from './types'

function blankPlanState(): PlanState {
  return { flagged: [], selectedRecipe: {}, machineCounts: {}, breakdownEnabled: [], craftOverride: {}, stock: {}, qty: {} }
}

function makePlanId(): string {
  return 'plan-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8)
}

function freshRegistry(): PlansRegistry {
  const id = makePlanId()
  return { activePlanId: id, plans: { [id]: { name: 'Crafting Plan 1', state: blankPlanState() } }, planOrder: [id] }
}

/** The plan picker's display order, reconciled against the plans that exist — see lib/registryOrder.ts. */
export function planOrderOf(registry: PlansRegistry): string[] {
  return reconcileOrder(registry.planOrder, registry.plans)
}

interface CraftingPlansStore {
  registry: PlansRegistry
  hydrated: boolean

  activePlan: () => CraftingPlan
  activeState: () => PlanState
  selectedRecipeFor: (name: string) => number
  qtyFor: (name: string) => number

  toggleFlag: (name: string) => void
  setQty: (name: string, value: number) => void
  setStock: (name: string, value: number) => void
  setMachineCount: (machine: string, value: number) => void
  setSelectedRecipe: (name: string, idx: number) => void
  toggleBreakdown: (name: string) => void
  setAllBreakdown: (enabled: boolean) => void
  setCraftOverride: (name: string, value: boolean) => void
  removeFromPlan: (name: string) => void
  clearPlan: () => void

  createPlan: (name: string) => void
  switchPlan: (id: string) => void
  saveCurrentPlanAs: (name: string) => void
  renamePlan: (name: string) => void
  deletePlan: () => void
  /** Reorders the plan picker — `from`/`to` index into the reconciled plan order. */
  movePlanOrder: (from: number, to: number) => void
  /** Overwrites the active plan's name and state from an imported file — see PlanSelectorBar.tsx. Keeps the plan's own id, so its place in the order and any hand-off pointing at it survive. */
  importPlanData: (data: { name?: unknown; state?: unknown }) => void
  /**
   * Creates a brand-new plan from an externally-supplied materials list (the
   * receiving side of the cross-tool hand-off, see docs/TOOLS-HANDOVER.md
   * §5) — flags every named item that has a matching ITEMS entry and sets
   * its target qty. Names with no match are returned as `skipped` so the
   * caller can surface them rather than silently dropping them.
   */
  importPlanFromMaterials: (name: string, qtyMap: Record<string, number>) => { skipped: string[] }
}

export const useCraftingPlansStore = create<CraftingPlansStore>()(
  persist(
    (set, get) => ({
      registry: freshRegistry(),
      hydrated: false,

      activePlan: () => {
        const { registry } = get()
        return registry.plans[registry.activePlanId]
      },
      activeState: () => get().activePlan().state,
      selectedRecipeFor: (name) => {
        const saved = get().activeState().selectedRecipe[name]
        return saved !== undefined ? saved : bestOwnedRecipeIndex(name)
      },
      qtyFor: (name) => {
        const saved = get().activeState().qty[name]
        if (saved !== undefined) return saved
        return ITEMS[name].recipes[bestOwnedRecipeIndex(name)].output
      },

      toggleFlag: (name) =>
        updateActiveState(set, get, (s) => {
          const flagged = s.flagged.includes(name) ? s.flagged.filter((n) => n !== name) : [...s.flagged, name]
          const nowFlagged = flagged.includes(name)
          // full breakdown shown by default when flagging; the toggle can still turn it off after
          const breakdownEnabled = nowFlagged && !s.breakdownEnabled.includes(name) ? [...s.breakdownEnabled, name] : s.breakdownEnabled
          return { flagged, breakdownEnabled }
        }),

      setQty: (name, value) => updateActiveState(set, get, (s) => ({ qty: { ...s.qty, [name]: value } })),
      setStock: (name, value) => updateActiveState(set, get, (s) => ({ stock: { ...s.stock, [name]: value } })),
      setMachineCount: (machine, value) =>
        updateActiveState(set, get, (s) => ({ machineCounts: { ...s.machineCounts, [machine]: value } })),
      setSelectedRecipe: (name, idx) =>
        updateActiveState(set, get, (s) => ({ selectedRecipe: { ...s.selectedRecipe, [name]: idx } })),
      toggleBreakdown: (name) =>
        updateActiveState(set, get, (s) => ({
          breakdownEnabled: s.breakdownEnabled.includes(name)
            ? s.breakdownEnabled.filter((n) => n !== name)
            : [...s.breakdownEnabled, name]
        })),
      setAllBreakdown: (enabled) =>
        updateActiveState(set, get, (s) => ({
          breakdownEnabled: enabled ? Array.from(new Set(s.flagged)) : []
        })),
      setCraftOverride: (name, value) =>
        updateActiveState(set, get, (s) => ({ craftOverride: { ...s.craftOverride, [name]: value } })),
      removeFromPlan: (name) =>
        updateActiveState(set, get, (s) => ({
          flagged: s.flagged.filter((n) => n !== name),
          breakdownEnabled: s.breakdownEnabled.filter((n) => n !== name)
        })),
      clearPlan: () => updateActiveState(set, get, () => blankPlanState()),

      createPlan: (name) => {
        const id = makePlanId()
        set((st) => ({
          registry: {
            ...st.registry,
            plans: { ...st.registry.plans, [id]: { name, state: blankPlanState() } },
            planOrder: [...planOrderOf(st.registry), id]
          }
        }))
        get().switchPlan(id)
      },

      switchPlan: (id) =>
        set((st) => {
          if (!st.registry.plans[id] || id === st.registry.activePlanId) return st
          return { registry: { ...st.registry, activePlanId: id } }
        }),

      saveCurrentPlanAs: (name) => {
        const id = makePlanId()
        const current = get().activePlan()
        set((st) => ({
          registry: {
            ...st.registry,
            plans: { ...st.registry.plans, [id]: { name, state: JSON.parse(JSON.stringify(current.state)) } },
            // Straight after its source, matching the Ship Planner's Duplicate.
            planOrder: insertAfter(planOrderOf(st.registry), id, st.registry.activePlanId)
          }
        }))
        get().switchPlan(id)
      },

      renamePlan: (name) =>
        set((st) => {
          const activeId = st.registry.activePlanId
          const plan = st.registry.plans[activeId]
          if (!plan) return st
          return { registry: { ...st.registry, plans: { ...st.registry.plans, [activeId]: { ...plan, name } } } }
        }),

      deletePlan: () =>
        set((st) => {
          const activeId = st.registry.activePlanId
          const remainingPlans = { ...st.registry.plans }
          delete remainingPlans[activeId]
          let nextId = Object.keys(remainingPlans)[0]
          if (!nextId) {
            nextId = makePlanId()
            remainingPlans[nextId] = { name: 'Crafting Plan 1', state: blankPlanState() }
          }
          return {
            registry: {
              activePlanId: nextId,
              plans: remainingPlans,
              planOrder: reconcileOrder(st.registry.planOrder, remainingPlans)
            }
          }
        }),

      movePlanOrder: (from, to) =>
        set((st) => ({
          registry: { ...st.registry, planOrder: moveInOrder(planOrderOf(st.registry), from, to) }
        })),

      importPlanData: (data) =>
        set((st) => {
          const activeId = st.registry.activePlanId
          const plan = st.registry.plans[activeId]
          if (!plan) return st
          // Spread over a blank state rather than trusting the file wholesale: an export
          // written by an older version can be missing fields the UI reads unconditionally,
          // and a half-populated PlanState crashes on render rather than degrading.
          const incoming = (data?.state ?? {}) as Partial<PlanState>
          const name = typeof data?.name === 'string' && data.name.trim() ? data.name : plan.name
          return {
            registry: {
              ...st.registry,
              plans: { ...st.registry.plans, [activeId]: { name, state: { ...blankPlanState(), ...incoming } } }
            }
          }
        }),

      importPlanFromMaterials: (name, qtyMap) => {
        const id = makePlanId()
        const flagged: string[] = []
        const breakdownEnabled: string[] = []
        const qty: Record<string, number> = {}
        const skipped: string[] = []
        Object.keys(qtyMap || {}).forEach((itemName) => {
          if (ITEMS[itemName]) {
            flagged.push(itemName)
            breakdownEnabled.push(itemName)
            qty[itemName] = qtyMap[itemName]
          } else {
            skipped.push(itemName)
          }
        })
        const state: PlanState = { ...blankPlanState(), flagged, breakdownEnabled, qty }
        set((st) => ({
          registry: {
            ...st.registry,
            plans: { ...st.registry.plans, [id]: { name: name || 'Imported plan', state } },
            planOrder: [...planOrderOf(st.registry), id]
          }
        }))
        get().switchPlan(id)
        return { skipped }
      }
    }),
    {
      name: 'craftingPlans',
      storage: createJSONStorage(createElectronStorage),
      partialize: (s) => ({ registry: s.registry }),
      merge: (persisted, current) => {
        const incoming = (persisted as Partial<CraftingPlansStore>)?.registry
        return { ...current, registry: incoming ?? freshRegistry(), hydrated: true }
      }
    }
  )
)

function updateActiveState(
  set: (fn: (st: CraftingPlansStore) => Partial<CraftingPlansStore>) => void,
  get: () => CraftingPlansStore,
  updater: (state: PlanState) => Partial<PlanState>
): void {
  const activeId = get().registry.activePlanId
  set((st) => {
    const plan = st.registry.plans[activeId]
    if (!plan) return st
    const patch = updater(plan.state)
    return {
      registry: {
        ...st.registry,
        plans: { ...st.registry.plans, [activeId]: { ...plan, state: { ...plan.state, ...patch } } }
      }
    }
  })
}
