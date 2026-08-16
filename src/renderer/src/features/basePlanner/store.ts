import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import { createElectronStorage } from '../../store/persist'
import { BMAP } from './data'
import { blankLayoutData, fitsInBounds, collides, makeLayoutId } from './layoutLogic'
import type { LayoutData, LayoutsState, PlacedBuilding, PlacedSettings } from './types'

function freshState(): LayoutsState {
  const id = makeLayoutId()
  return { layouts: [{ id, name: 'Base Layout 1', data: blankLayoutData() }], activeLayoutId: id, layoutLinks: [] }
}

function makeLayoutLinkId(): string {
  return 'LL' + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36)
}

interface BasePlannerStore {
  layoutsState: LayoutsState
  hydrated: boolean

  activeLayout: () => LayoutData

  switchLayout: (id: string) => void
  newLayout: (name: string) => void
  duplicateLayout: (name: string) => void
  renameLayout: (name: string) => void
  deleteLayout: () => void
  moveLayoutOrder: (from: number, to: number) => void
  toggleActive: (id: string) => void
  /** Marks a layout as a corporation base — see Layout.corp. */
  toggleCorp: (id: string) => void
  addLayoutLink: (fromLayoutId: string, toLayoutId: string, note?: string) => void
  removeLayoutLink: (id: string) => void

  resizeGrid: (cols: number, rows: number) => void
  setCellSize: (cell: number) => void
  clearLayout: () => void
  importLayoutData: (data: LayoutData) => void

  placeBuilding: (
    key: string,
    col: number,
    row: number,
    w: number,
    h: number,
    rot: boolean,
    variant?: string,
    material?: string,
    optionsChoice?: Record<string, string>,
    recipeChoice?: string,
    itemChoice?: string
  ) => void
  moveBuilding: (id: number, col: number, row: number) => boolean
  deleteBuilding: (id: number) => void
  deleteBuildings: (ids: number[]) => void
  /** Returns false (no-op) if there isn't room to rotate in place. */
  rotateBuilding: (id: number) => boolean
  updateBuildingSettings: (id: number, patch: PlacedSettings) => void
  setCustomPower: (id: number, value: number) => void
  bulkUpdateSettings: (ids: number[], patch: PlacedSettings) => void
  setPoweredOn: (id: number, poweredOn: boolean) => void
  bulkSetPoweredOn: (ids: number[], poweredOn: boolean) => void

  changeOverlayCount: (key: string, delta: number) => void
}

export const useBasePlannerStore = create<BasePlannerStore>()(
  persist(
    (set, get) => ({
      layoutsState: freshState(),
      hydrated: false,

      activeLayout: () => {
        const { layoutsState } = get()
        const layout = layoutsState.layouts.find((l) => l.id === layoutsState.activeLayoutId)
        return layout ? layout.data : blankLayoutData()
      },

      switchLayout: (id) =>
        set((st) => (st.layoutsState.layouts.some((l) => l.id === id) ? { layoutsState: { ...st.layoutsState, activeLayoutId: id } } : st)),

      newLayout: (name) => {
        const id = makeLayoutId()
        set((st) => ({
          layoutsState: {
            ...st.layoutsState,
            layouts: [...st.layoutsState.layouts, { id, name, data: blankLayoutData() }],
            activeLayoutId: id
          }
        }))
      },

      duplicateLayout: (name) => {
        const current = get().activeLayout()
        const id = makeLayoutId()
        set((st) => ({
          layoutsState: {
            ...st.layoutsState,
            layouts: [...st.layoutsState.layouts, { id, name, data: JSON.parse(JSON.stringify(current)) }],
            activeLayoutId: id
          }
        }))
      },

      renameLayout: (name) =>
        set((st) => ({
          layoutsState: {
            ...st.layoutsState,
            layouts: st.layoutsState.layouts.map((l) => (l.id === st.layoutsState.activeLayoutId ? { ...l, name } : l))
          }
        })),

      deleteLayout: () =>
        set((st) => {
          if (st.layoutsState.layouts.length <= 1) return st
          const deletedId = st.layoutsState.activeLayoutId
          const remaining = st.layoutsState.layouts.filter((l) => l.id !== deletedId)
          // Drop any link that pointed at the deleted layout -- a dangling
          // fromLayoutId/toLayoutId would otherwise silently reference a
          // layout that no longer exists.
          const layoutLinks = st.layoutsState.layoutLinks.filter((l) => l.fromLayoutId !== deletedId && l.toLayoutId !== deletedId)
          return { layoutsState: { layouts: remaining, activeLayoutId: remaining[0].id, layoutLinks } }
        }),

      moveLayoutOrder: (from, to) =>
        set((st) => {
          const layouts = st.layoutsState.layouts.slice()
          if (to < 0 || to >= layouts.length || from === to) return st
          const [item] = layouts.splice(from, 1)
          layouts.splice(to, 0, item)
          return { layoutsState: { ...st.layoutsState, layouts } }
        }),

      toggleCorp: (id) =>
        set((st) => ({
          layoutsState: {
            ...st.layoutsState,
            layouts: st.layoutsState.layouts.map((l) => (l.id === id ? { ...l, corp: !l.corp } : l))
          }
        })),

      toggleActive: (id) =>
        set((st) => ({
          layoutsState: {
            ...st.layoutsState,
            layouts: st.layoutsState.layouts.map((l) => (l.id === id ? { ...l, active: !l.active } : l))
          }
        })),

      addLayoutLink: (fromLayoutId, toLayoutId, note) =>
        set((st) => ({
          layoutsState: {
            ...st.layoutsState,
            layoutLinks: [...st.layoutsState.layoutLinks, { id: makeLayoutLinkId(), fromLayoutId, toLayoutId, note }]
          }
        })),

      removeLayoutLink: (id) =>
        set((st) => ({
          layoutsState: { ...st.layoutsState, layoutLinks: st.layoutsState.layoutLinks.filter((l) => l.id !== id) }
        })),

      resizeGrid: (cols, rows) =>
        updateActiveData(set, get, (d) => ({
          cols,
          rows,
          placed: d.placed.filter((p) => fitsInBounds({ ...d, cols, rows }, p.col, p.row, p.w, p.h))
        })),

      setCellSize: (cell) => updateActiveData(set, get, () => ({ cell })),

      clearLayout: () => updateActiveData(set, get, () => ({ placed: [], overlayCounts: {} })),

      importLayoutData: (data) => updateActiveData(set, get, () => data),

      placeBuilding: (key, col, row, w, h, rot, variant, material, optionsChoice, recipeChoice, itemChoice) => {
        const def = BMAP[key]
        if (!def) return
        // Enforced here as well as in the palette: the palette disables the
        // tile, but a build could still reach this via an imported layout or
        // a stale armed key, and the rule is the game's, not the UI's.
        if (def.corpOnly) {
          const current = get().layoutsState.layouts.find((l) => l.id === get().layoutsState.activeLayoutId)
          if (!current?.corp) return
        }
        const layout = get().activeLayout()
        if (!fitsInBounds(layout, col, row, w, h) || collides(layout, col, row, w, h)) return

        const placedObj: PlacedBuilding = { id: layout.nextId, key, col, row, w, h, rot }
        if (def.config) {
          if (def.config.type === 'options') {
            placedObj.settings = {}
            for (const f of def.config.fields) placedObj.settings[f.key] = optionsChoice?.[f.key] || f.default
          } else if (def.config.type === 'customPower') {
            placedObj.customPower = def.config.default || 0
          } else if (def.config.type === 'variant') {
            placedObj.settings = { [def.config.field]: variant || def.config.default }
            if (material) placedObj.settings.material = material
          } else if (def.config.type === 'recipe') {
            placedObj.settings = { [def.config.field]: recipeChoice || def.config.default }
          } else if (def.config.type === 'itemPicker') {
            if (itemChoice) placedObj.settings = { [def.config.field]: itemChoice }
          }
        }
        updateActiveData(set, get, (d) => ({ placed: [...d.placed, placedObj], nextId: d.nextId + 1 }))
      },

      moveBuilding: (id, col, row) => {
        const layout = get().activeLayout()
        const p = layout.placed.find((x) => x.id === id)
        if (!p) return false
        if (!fitsInBounds(layout, col, row, p.w, p.h) || collides(layout, col, row, p.w, p.h, id)) return false
        updateActiveData(set, get, (d) => ({ placed: d.placed.map((x) => (x.id === id ? { ...x, col, row } : x)) }))
        return true
      },

      deleteBuilding: (id) => updateActiveData(set, get, (d) => ({ placed: d.placed.filter((p) => p.id !== id) })),
      deleteBuildings: (ids) => {
        const idSet = new Set(ids)
        updateActiveData(set, get, (d) => ({ placed: d.placed.filter((p) => !idSet.has(p.id)) }))
      },

      rotateBuilding: (id) => {
        const layout = get().activeLayout()
        const p = layout.placed.find((x) => x.id === id)
        if (!p) return false
        const newW = p.h
        const newH = p.w
        if (!fitsInBounds(layout, p.col, p.row, newW, newH) || collides(layout, p.col, p.row, newW, newH, id)) return false
        updateActiveData(set, get, (d) => ({
          placed: d.placed.map((x) => (x.id === id ? { ...x, w: newW, h: newH, rot: !x.rot } : x))
        }))
        return true
      },

      updateBuildingSettings: (id, patch) =>
        updateActiveData(set, get, (d) => ({
          placed: d.placed.map((p) => (p.id === id ? { ...p, settings: { ...p.settings, ...patch } } : p))
        })),

      setCustomPower: (id, value) =>
        updateActiveData(set, get, (d) => ({ placed: d.placed.map((p) => (p.id === id ? { ...p, customPower: value } : p)) })),

      bulkUpdateSettings: (ids, patch) => {
        const idSet = new Set(ids)
        updateActiveData(set, get, (d) => ({
          placed: d.placed.map((p) => (idSet.has(p.id) ? { ...p, settings: { ...p.settings, ...patch } } : p))
        }))
      },

      setPoweredOn: (id, poweredOn) =>
        updateActiveData(set, get, (d) => ({ placed: d.placed.map((p) => (p.id === id ? { ...p, poweredOn } : p)) })),

      bulkSetPoweredOn: (ids, poweredOn) => {
        const idSet = new Set(ids)
        updateActiveData(set, get, (d) => ({
          placed: d.placed.map((p) => (idSet.has(p.id) ? { ...p, poweredOn } : p))
        }))
      },

      changeOverlayCount: (key, delta) =>
        updateActiveData(set, get, (d) => ({
          overlayCounts: { ...d.overlayCounts, [key]: Math.max(0, (d.overlayCounts[key] || 0) + delta) }
        }))
    }),
    {
      name: 'basePlanner',
      storage: createJSONStorage(createElectronStorage),
      partialize: (s) => ({ layoutsState: s.layoutsState }),
      merge: (persisted, current) => {
        const incoming = (persisted as Partial<BasePlannerStore>)?.layoutsState
        // layoutLinks didn't exist before Item 2b -- default it for anyone
        // upgrading from a persisted file that predates it.
        const layoutsState = incoming ? { ...incoming, layoutLinks: incoming.layoutLinks ?? [] } : freshState()
        return { ...current, layoutsState, hydrated: true }
      }
    }
  )
)

function updateActiveData(
  set: (fn: (st: BasePlannerStore) => Partial<BasePlannerStore>) => void,
  get: () => BasePlannerStore,
  updater: (data: LayoutData) => Partial<LayoutData>
): void {
  const activeId = get().layoutsState.activeLayoutId
  set((st) => {
    const layout = st.layoutsState.layouts.find((l) => l.id === activeId)
    if (!layout) return st
    const patch = updater(layout.data)
    return {
      layoutsState: {
        ...st.layoutsState,
        layouts: st.layoutsState.layouts.map((l) => (l.id === activeId ? { ...l, data: { ...l.data, ...patch } } : l))
      }
    }
  })
}
