import { beforeEach, describe, expect, it } from 'vitest'
import { planOrderOf, useCraftingPlansStore } from '../store'

/** The store hydrates asynchronously on first import; force a fresh cycle so nothing in flight clobbers the fixture below. See corpRequests' store.test.ts for the same pattern. */
beforeEach(async () => {
  await useCraftingPlansStore.persist.rehydrate()
  useCraftingPlansStore.setState({
    registry: {
      activePlanId: 'p1',
      plans: {
        p1: { name: 'One', state: blank() },
        p2: { name: 'Two', state: blank() },
        p3: { name: 'Three', state: blank() }
      },
      planOrder: ['p1', 'p2', 'p3']
    },
    hydrated: true
  })
})

function blank(): ReturnType<typeof useCraftingPlansStore.getState>['registry']['plans'][string]['state'] {
  return { flagged: [], selectedRecipe: {}, machineCounts: {}, breakdownEnabled: [], craftOverride: {}, stock: {}, qty: {} }
}

describe('planOrderOf', () => {
  it('reconciles a registry persisted before planOrder existed', () => {
    const { registry } = useCraftingPlansStore.getState()
    expect(planOrderOf({ ...registry, planOrder: undefined })).toEqual(['p1', 'p2', 'p3'])
  })
})

describe('movePlanOrder', () => {
  it('reorders the picker without touching which plan is active', () => {
    useCraftingPlansStore.getState().movePlanOrder(2, 0)
    const s = useCraftingPlansStore.getState()
    expect(planOrderOf(s.registry)).toEqual(['p3', 'p1', 'p2'])
    expect(s.registry.activePlanId).toBe('p1')
  })
})

describe('createPlan / saveCurrentPlanAs / deletePlan order handling', () => {
  it('appends a new plan and switches to it', () => {
    useCraftingPlansStore.getState().createPlan('Four')
    const s = useCraftingPlansStore.getState()
    const order = planOrderOf(s.registry)
    expect(order.slice(0, 3)).toEqual(['p1', 'p2', 'p3'])
    expect(order).toHaveLength(4)
    expect(s.registry.activePlanId).toBe(order[3])
  })

  it('inserts a duplicate directly after its source rather than at the end', () => {
    useCraftingPlansStore.getState().switchPlan('p2')
    useCraftingPlansStore.getState().saveCurrentPlanAs('Two (copy)')
    const s = useCraftingPlansStore.getState()
    const order = planOrderOf(s.registry)
    expect(order[0]).toBe('p1')
    expect(order[1]).toBe('p2')
    expect(s.registry.plans[order[2]].name).toBe('Two (copy)')
    expect(order[3]).toBe('p3')
  })

  it('drops a deleted plan from the order', () => {
    useCraftingPlansStore.getState().switchPlan('p2')
    useCraftingPlansStore.getState().deletePlan()
    expect(planOrderOf(useCraftingPlansStore.getState().registry)).toEqual(['p1', 'p3'])
  })
})

describe('importPlanData', () => {
  it('overwrites the active plan in place, keeping its id and its slot in the order', () => {
    useCraftingPlansStore.getState().switchPlan('p2')
    useCraftingPlansStore.getState().importPlanData({
      name: 'Imported',
      state: { flagged: ['Wire'], qty: { Wire: 40 } }
    })
    const s = useCraftingPlansStore.getState()
    expect(s.registry.plans.p2.name).toBe('Imported')
    expect(s.registry.plans.p2.state.flagged).toEqual(['Wire'])
    expect(s.registry.plans.p2.state.qty).toEqual({ Wire: 40 })
    expect(planOrderOf(s.registry)).toEqual(['p1', 'p2', 'p3'])
  })

  it('fills in fields the file omits, so an older export cannot produce a half-populated state', () => {
    useCraftingPlansStore.getState().importPlanData({ name: 'Partial', state: { flagged: ['Wire'] } })
    const st = useCraftingPlansStore.getState().registry.plans.p1.state
    expect(st.stock).toEqual({})
    expect(st.qty).toEqual({})
    expect(st.breakdownEnabled).toEqual([])
    expect(st.selectedRecipe).toEqual({})
    expect(st.machineCounts).toEqual({})
    expect(st.craftOverride).toEqual({})
  })

  it('keeps the existing name when the file has no usable one', () => {
    useCraftingPlansStore.getState().importPlanData({ state: { flagged: [] } })
    expect(useCraftingPlansStore.getState().registry.plans.p1.name).toBe('One')
    useCraftingPlansStore.getState().importPlanData({ name: '   ', state: { flagged: [] } })
    expect(useCraftingPlansStore.getState().registry.plans.p1.name).toBe('One')
  })
})
