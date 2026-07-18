import { BMAP } from '../data'
import { useBasePlannerStore } from '../store'
import type { LayoutData } from '../types'

export default function BulkToolbar({
  layout,
  multiSelectIds,
  onClear
}: {
  layout: LayoutData
  multiSelectIds: Set<number>
  onClear: () => void
}): React.JSX.Element | null {
  const bulkUpdateSettings = useBasePlannerStore((s) => s.bulkUpdateSettings)
  const deleteBuildings = useBasePlannerStore((s) => s.deleteBuildings)

  const items = Array.from(multiSelectIds)
    .map((id) => layout.placed.find((p) => p.id === id))
    .filter((p): p is NonNullable<typeof p> => !!p)
  if (items.length < 2) return null

  const keys = new Set(items.map((p) => p.key))
  const uniformDef = keys.size === 1 ? BMAP[items[0].key] : null
  const isVariant = uniformDef?.config?.type === 'variant'

  let typeSelect: React.JSX.Element | null = null
  if (isVariant && uniformDef?.config?.type === 'variant') {
    const config = uniformDef.config
    const field = config.field
    const values = new Set(items.map((p) => p.settings?.[field] || config.default))
    const singleValue = values.size === 1 ? (Array.from(values)[0] as string) : null
    const matsMap = singleValue ? config.options[singleValue]?.materials : undefined
    const matValues = new Set(items.map((p) => p.settings?.material || ''))

    typeSelect = (
      <>
        <select
          title={config.label || 'Type'}
          value={singleValue || ''}
          onChange={(e) => bulkUpdateSettings(Array.from(multiSelectIds), { [field]: e.target.value, material: undefined })}
        >
          {values.size > 1 && (
            <option value="" disabled>
              — mixed —
            </option>
          )}
          {Object.keys(config.options).map((optKey) => (
            <option key={optKey} value={optKey}>
              {optKey}
            </option>
          ))}
        </select>
        {matsMap && (
          <select
            title="Material"
            value={matValues.size === 1 ? Array.from(matValues)[0] : ''}
            onChange={(e) =>
              bulkUpdateSettings(Array.from(multiSelectIds), { material: e.target.value || undefined })
            }
          >
            <option value="">{matValues.size > 1 ? '— mixed —' : `— any ${singleValue!.toLowerCase()} —`}</option>
            {Object.keys(matsMap).map((matName) => (
              <option key={matName} value={matName}>
                {matName}
              </option>
            ))}
          </select>
        )}
      </>
    )
  }

  return (
    <div id="bulkToolbar">
      <span>{items.length} selected</span>
      {typeSelect}
      <button
        type="button"
        className="danger"
        onClick={() => {
          deleteBuildings(Array.from(multiSelectIds))
          onClear()
        }}
      >
        🗑 Delete {items.length}
      </button>
      <button type="button" onClick={onClear}>
        Clear
      </button>
    </div>
  )
}
