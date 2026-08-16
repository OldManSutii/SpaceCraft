import { useCallback, useEffect, useRef, useState } from 'react'
import { useBasePlannerStore } from '../features/basePlanner/store'
import Palette from '../features/basePlanner/components/Palette'
import GridCanvas from '../features/basePlanner/components/GridCanvas'
import FloatToolbar from '../features/basePlanner/components/FloatToolbar'
import BulkToolbar from '../features/basePlanner/components/BulkToolbar'
import LayoutBar from '../features/basePlanner/components/LayoutBar'
import GridControls from '../features/basePlanner/components/GridControls'
import { SummaryPanel, MaterialsPanel, CountsPanel, PowerBreakdownPanel, ProductionRatesPanel } from '../features/basePlanner/components/SidePanels'
import { corpFootprintBonus } from '../features/basePlanner/corpLicenses'
import { useBlueprintOwnershipStore } from '../features/craftingCalculator/blueprintStore'
import CombinedOutputView from '../features/basePlanner/components/CombinedOutputView'
import { BMAP } from '../features/basePlanner/data'
import { alertDialog } from '../lib/nativeDialogs'
import '../features/basePlanner/basePlanner.css'

export default function BasePlannerView(): React.JSX.Element {
  const hydrated = useBasePlannerStore((s) => s.hydrated)
  const layout = useBasePlannerStore((s) => s.activeLayout())
  const layouts = useBasePlannerStore((s) => s.layoutsState.layouts)
  const activeLayoutId = useBasePlannerStore((s) => s.layoutsState.activeLayoutId)
  const ownedCorpLicenses = useBlueprintOwnershipStore((s) => s.ownedCorpLicenses)
  const currentLayout = layouts.find((l) => l.id === activeLayoutId)
  const isCorpBase = !!currentLayout?.corp
  const bonusFootprint = corpFootprintBonus(currentLayout, ownedCorpLicenses)
  const placeBuilding = useBasePlannerStore((s) => s.placeBuilding)
  const moveBuilding = useBasePlannerStore((s) => s.moveBuilding)
  const rotateBuilding = useBasePlannerStore((s) => s.rotateBuilding)
  const deleteBuilding = useBasePlannerStore((s) => s.deleteBuilding)
  const deleteBuildings = useBasePlannerStore((s) => s.deleteBuildings)

  // Ephemeral UI-only state — mirrors the legacy tool's non-persisted globals
  // (armedKey, selectedId, multiSelectIds, zoom mode): none of this is part
  // of a saved layout, it resets naturally on reload.
  const [armedKey, setArmedKey] = useState<string | null>(null)
  const [armedRot, setArmedRot] = useState(false)
  const [armedVariantChoice, setArmedVariantChoice] = useState<Record<string, string>>({})
  const [armedMaterialChoice, setArmedMaterialChoice] = useState<Record<string, string>>({})
  const [armedOptionsChoice, setArmedOptionsChoice] = useState<Record<string, Record<string, string>>>({})
  const [armedRecipeChoice, setArmedRecipeChoice] = useState<Record<string, string>>({})
  const [armedItemChoice, setArmedItemChoice] = useState<Record<string, string>>({})
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [multiSelectIds, setMultiSelectIds] = useState<Set<number>>(new Set())
  const [zoomMode, setZoomMode] = useState<'auto' | 'manual'>('auto')
  const [manualZoomPct, setManualZoomPct] = useState(100)
  const [currentZoom, setCurrentZoom] = useState(1)
  const [combinedOutputOpen, setCombinedOutputOpen] = useState(false)

  const gridRef = useRef<HTMLDivElement>(null)
  const canvasWrapRef = useRef<HTMLDivElement>(null)

  const recomputeAutoZoom = useCallback(() => {
    const wrap = canvasWrapRef.current
    if (!wrap) return
    const naturalW = layout.cols * layout.cell
    const naturalH = layout.rows * layout.cell
    const availW = wrap.clientWidth - 4
    const availH = wrap.clientHeight - 4
    if (naturalW <= 0 || naturalH <= 0 || availW <= 0 || availH <= 0) return
    const scale = Math.min(availW / naturalW, availH / naturalH)
    setCurrentZoom(Math.max(0.1, Math.min(3, scale)))
  }, [layout.cols, layout.cell, layout.rows])

  useEffect(() => {
    if (zoomMode === 'auto') recomputeAutoZoom()
    else setCurrentZoom(Math.max(0.1, Math.min(4, manualZoomPct / 100)))
  }, [zoomMode, manualZoomPct, recomputeAutoZoom])

  useEffect(() => {
    function handleResize(): void {
      if (zoomMode === 'auto') recomputeAutoZoom()
    }
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [zoomMode, recomputeAutoZoom])

  function handleZoomChange(mode: 'auto' | 'manual', pct?: number): void {
    setZoomMode(mode)
    if (mode === 'manual' && pct !== undefined) setManualZoomPct(pct)
  }

  function resetInteractionUI(): void {
    setArmedKey(null)
    setArmedRot(false)
    setSelectedId(null)
    setMultiSelectIds(new Set())
  }

  function handleArm(key: string): void {
    setArmedKey((cur) => (cur === key ? null : key))
    setArmedRot(false)
    setSelectedId(null)
  }

  function handlePlace(col: number, row: number): void {
    if (!armedKey) return
    const def = BMAP[armedKey]
    if (!def) return
    const w = armedRot ? def.h : def.w
    const h = armedRot ? def.w : def.h
    placeBuilding(
      armedKey,
      col,
      row,
      w,
      h,
      armedRot,
      armedVariantChoice[armedKey],
      armedMaterialChoice[armedKey],
      armedOptionsChoice[armedKey],
      armedRecipeChoice[armedKey],
      armedItemChoice[armedKey]
    )
  }

  function handleRotateSelected(): void {
    if (selectedId === null) return
    if (!rotateBuilding(selectedId)) alertDialog('Not enough clear space to rotate here.')
  }

  function handleDeleteSelected(): void {
    if (selectedId === null) return
    deleteBuilding(selectedId)
    setSelectedId(null)
  }

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent): void {
      const target = e.target as HTMLElement
      if (target && ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName)) return

      if (e.key === 'r' || e.key === 'R') {
        if (armedKey && BMAP[armedKey] && BMAP[armedKey].w !== BMAP[armedKey].h) {
          setArmedRot((r) => !r)
        } else if (selectedId !== null) {
          handleRotateSelected()
        }
      } else if (e.key === 'Escape') {
        resetInteractionUI()
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedId !== null) {
          handleDeleteSelected()
        } else if (multiSelectIds.size) {
          deleteBuildings(Array.from(multiSelectIds))
          setMultiSelectIds(new Set())
        }
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  })

  if (!hydrated) {
    return (
      <div className="base-planner-view wrap">
        <div className="eyebrow">SPACE CRAFT // ENGINEERING DIVISION</div>
        <h1>Base Planner</h1>
      </div>
    )
  }

  return (
    <div className="base-planner-view">
      <div className="bp-header">
        <div>
          <div className="eyebrow">SPACE CRAFT // ENGINEERING DIVISION</div>
          <h1>Base Planner</h1>
        </div>
        <LayoutBar />
        <button type="button" className="btn" onClick={() => setCombinedOutputOpen(true)}>
          Combined Production Rates & Links
        </button>
      </div>
      {combinedOutputOpen && <CombinedOutputView onClose={() => setCombinedOutputOpen(false)} />}

      <GridControls layout={layout} zoomMode={zoomMode} currentZoom={currentZoom} onZoomChange={handleZoomChange} multiSelectIds={multiSelectIds} />

      <div className="bp-body">
        <Palette
          isCorpBase={isCorpBase}
          armedKey={armedKey}
          armedVariantChoice={armedVariantChoice}
          armedMaterialChoice={armedMaterialChoice}
          armedOptionsChoice={armedOptionsChoice}
          armedRecipeChoice={armedRecipeChoice}
          armedItemChoice={armedItemChoice}
          onArm={handleArm}
          onSetVariant={(key, value) => {
            setArmedVariantChoice((c) => ({ ...c, [key]: value }))
            setArmedMaterialChoice((c) => ({ ...c, [key]: '' }))
          }}
          onSetMaterial={(key, value) => setArmedMaterialChoice((c) => ({ ...c, [key]: value }))}
          onSetOption={(key, fieldKey, value) =>
            setArmedOptionsChoice((c) => ({ ...c, [key]: { ...c[key], [fieldKey]: value } }))
          }
          onSetRecipe={(key, value) => setArmedRecipeChoice((c) => ({ ...c, [key]: value }))}
          onSetItem={(key, value) => setArmedItemChoice((c) => ({ ...c, [key]: value }))}
        />

        <div className={`canvas-wrap${armedKey ? ' armed' : ''}`} ref={canvasWrapRef}>
          {/* Sized to the natural grid dimensions scaled by zoom, and centered via
              margin:auto in the flex canvas-wrap (see CSS) — margin:auto rather than
              justify-content/align-items on the parent, since the latter has a known
              Chromium bug that clips scrollable overflow when zoomed in past "fit". */}
          <div className="grid-scaler" style={{ width: layout.cols * layout.cell * currentZoom, height: layout.rows * layout.cell * currentZoom }}>
            <div style={{ transform: `scale(${currentZoom})`, transformOrigin: 'top left' }}>
              <GridCanvas
                layout={layout}
                zoom={currentZoom}
                armedKey={armedKey}
                armedRot={armedRot}
                selectedId={selectedId}
                multiSelectIds={multiSelectIds}
                onPlace={handlePlace}
                onSelectBuilding={(id) => {
                  setMultiSelectIds(new Set())
                  setSelectedId(id)
                }}
                onToggleMultiSelect={(id) => {
                  setSelectedId(null)
                  setMultiSelectIds((cur) => {
                    const next = new Set(cur)
                    if (next.has(id)) next.delete(id)
                    else next.add(id)
                    return next
                  })
                }}
                onClearSelection={() => {
                  setSelectedId(null)
                  setMultiSelectIds(new Set())
                }}
                onMoveBuilding={moveBuilding}
                gridRef={gridRef}
              />
            </div>
            {/* These are children of grid-scaler (not the transform-scaled inner div, so
                their own text/controls don't get scaled) so their col/row*cell*zoom-based
                positioning stays correct regardless of how grid-scaler is centered above. */}
            {selectedId !== null && (
              <FloatToolbar layout={layout} selectedId={selectedId} zoom={currentZoom} onRotate={handleRotateSelected} onDelete={handleDeleteSelected} />
            )}
            <BulkToolbar layout={layout} multiSelectIds={multiSelectIds} onClear={() => setMultiSelectIds(new Set())} />
          </div>
        </div>

        <div className="bp-side">
          <SummaryPanel layout={layout} bonusFootprint={bonusFootprint} />
          <MaterialsPanel layout={layout} selectedIds={multiSelectIds} />
          <PowerBreakdownPanel layout={layout} selectedIds={multiSelectIds} />
          <CountsPanel layout={layout} selectedIds={multiSelectIds} />
          <ProductionRatesPanel layout={layout} selectedIds={multiSelectIds} />
        </div>
      </div>
    </div>
  )
}
