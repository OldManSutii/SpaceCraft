import { BMAP } from '../data'
import { useBasePlannerStore } from '../store'
import type { LayoutData } from '../types'

export default function FloatToolbar({
  layout,
  selectedId,
  zoom,
  onRotate,
  onDelete
}: {
  layout: LayoutData
  selectedId: number
  zoom: number
  onRotate: () => void
  onDelete: () => void
}): React.JSX.Element | null {
  const updateBuildingSettings = useBasePlannerStore((s) => s.updateBuildingSettings)
  const setCustomPower = useBasePlannerStore((s) => s.setCustomPower)

  const p = layout.placed.find((x) => x.id === selectedId)
  if (!p) return null
  const def = BMAP[p.key]
  if (!def) return null

  const left = p.col * layout.cell * zoom
  const top = p.row * layout.cell * zoom - 34

  return (
    <div id="floatToolbar" style={{ left, top }}>
      {def.config?.type === 'options' &&
        def.config.fields.map((f) => (
          <select
            key={f.key}
            title={f.label}
            value={p.settings?.[f.key] || f.default}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => updateBuildingSettings(p.id, { [f.key]: e.target.value })}
          >
            {Object.keys(f.options).map((optKey) => {
              const v = f.options[optKey]
              return (
                <option key={optKey} value={optKey}>
                  {optKey} ({v >= 0 ? '+' : ''}
                  {v})
                </option>
              )
            })}
          </select>
        ))}

      {def.config?.type === 'customPower' && (
        <input
          type="number"
          title="Power (+ draws, − generates)"
          style={{ width: 58 }}
          value={p.customPower ?? def.config.default ?? 0}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => setCustomPower(p.id, parseFloat(e.target.value) || 0)}
        />
      )}

      {def.config?.type === 'variant' &&
        (() => {
          const variantConfig = def.config
          const curType = p.settings?.[variantConfig.field] || variantConfig.default
          const matsMap = variantConfig.options[curType]?.materials
          return (
            <>
              <select
                title={variantConfig.label || 'Type'}
                value={curType}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => updateBuildingSettings(p.id, { [variantConfig.field]: e.target.value, material: undefined })}
              >
                {Object.keys(variantConfig.options).map((optKey) => {
                  const v = variantConfig.options[optKey].power
                  return (
                    <option key={optKey} value={optKey}>
                      {optKey} ({v >= 0 ? '-' : '+'}
                      {Math.abs(v)} power)
                    </option>
                  )
                })}
              </select>
              {matsMap && (
                <select
                  title="Material"
                  value={p.settings?.material || ''}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => updateBuildingSettings(p.id, { material: e.target.value || undefined })}
                >
                  <option value="">— any {curType.toLowerCase()} —</option>
                  {Object.keys(matsMap).map((matName) => (
                    <option key={matName} value={matName}>
                      {matName}
                    </option>
                  ))}
                </select>
              )}
            </>
          )
        })()}

      {def.w !== def.h && (
        <button type="button" onClick={onRotate}>
          ⟳ Rotate
        </button>
      )}
      <button type="button" className="danger" onClick={onDelete}>
        🗑 Delete
      </button>
    </div>
  )
}
