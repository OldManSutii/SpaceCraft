import { useState } from 'react'
import { BMAP } from '../data'
import { useBasePlannerStore } from '../store'
import { BUILDING_TO_MACHINE, recipeOptionsForMachine } from '../../../data/machineRecipes'
import RecipePickerModal from './RecipePickerModal'
import ItemPickerModal from './ItemPickerModal'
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
  const bulkSetPoweredOn = useBasePlannerStore((s) => s.bulkSetPoweredOn)
  const deleteBuildings = useBasePlannerStore((s) => s.deleteBuildings)
  const [recipePickerOpen, setRecipePickerOpen] = useState(false)
  const [itemPickerOpen, setItemPickerOpen] = useState(false)

  const items = Array.from(multiSelectIds)
    .map((id) => layout.placed.find((p) => p.id === id))
    .filter((p): p is NonNullable<typeof p> => !!p)
  // Shows from a single multi-selected building too -- shift/ctrl-clicking one building used to
  // land in a dead end (FloatToolbar only renders for a plain-click selectedId, and this used to
  // require 2+), leaving no toolbar at all for a one-building multi-selection.
  if (items.length < 1) return null

  // Same eligibility rule as FloatToolbar's single-selection toggle -- only buildings that can
  // actually contribute power or item rates get one.
  const toggleable = items.filter((p) => {
    const def = BMAP[p.key]
    return !!def && (def.power !== 0 || !!def.config)
  })
  const allOn = toggleable.length > 0 && toggleable.every((p) => p.poweredOn !== false)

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

  // Multi-field additive-power settings (e.g. Xenic Farm's Lighting/Temperature) -- one <select>
  // per field, same uniform-type gating as the variant/recipe blocks above.
  let optionsSelect: React.JSX.Element | null = null
  if (uniformDef?.config?.type === 'options') {
    const config = uniformDef.config
    optionsSelect = (
      <>
        {config.fields.map((f) => {
          const values = new Set(items.map((p) => p.settings?.[f.key] || f.default))
          const singleValue = values.size === 1 ? (Array.from(values)[0] as string) : null
          return (
            <select
              key={f.key}
              title={f.label}
              value={singleValue || ''}
              onChange={(e) => bulkUpdateSettings(Array.from(multiSelectIds), { [f.key]: e.target.value })}
            >
              {values.size > 1 && (
                <option value="" disabled>
                  — mixed —
                </option>
              )}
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
          )
        })}
      </>
    )
  }

  // Only when the selection is entirely one building type that actually has a recipe -- a mixed
  // selection, or a type with no recipe config (e.g. Warehouse), gets no recipe control at all
  // rather than one that would silently do nothing or apply to the wrong buildings.
  let recipeSelect: React.JSX.Element | null = null
  if (uniformDef?.config?.type === 'recipe') {
    const recipeConfig = uniformDef.config
    const field = recipeConfig.field
    const machineName = BUILDING_TO_MACHINE[uniformDef.name] || uniformDef.name
    const options = recipeOptionsForMachine(machineName)
    const values = new Set(items.map((p) => p.settings?.[field] || recipeConfig.default))
    const singleKey = values.size === 1 ? (Array.from(values)[0] as string) : null
    const selected = singleKey ? options.find((o) => o.key === singleKey) : null

    recipeSelect = (
      <>
        <button type="button" className="btn" title="Recipe" onClick={() => setRecipePickerOpen(true)}>
          {values.size > 1 ? '— mixed —' : selected ? selected.itemName : '— choose a recipe —'}
        </button>
        {recipePickerOpen && (
          <RecipePickerModal
            machineName={machineName}
            selectedKey={singleKey ?? ''}
            onSelect={(key) => bulkUpdateSettings(Array.from(multiSelectIds), { [field]: key })}
            onClose={() => setRecipePickerOpen(false)}
          />
        )}
      </>
    )
  }

  // Same uniform-type gating as the recipe block above -- a mixed selection or a building with
  // no itemPicker config gets no control at all.
  let itemSelect: React.JSX.Element | null = null
  if (uniformDef?.config?.type === 'itemPicker') {
    const itemConfig = uniformDef.config
    const field = itemConfig.field
    const values = new Set(items.map((p) => p.settings?.[field] || ''))
    const singleName = values.size === 1 ? (Array.from(values)[0] as string) : null
    const noun = itemConfig.liquidOnly ? 'liquid' : 'item'

    itemSelect = (
      <>
        <button type="button" className="btn" title={itemConfig.label || 'Item'} onClick={() => setItemPickerOpen(true)}>
          {values.size > 1 ? '— mixed —' : singleName || `— choose a ${noun} —`}
        </button>
        {itemPickerOpen && (
          <ItemPickerModal
            liquidOnly={itemConfig.liquidOnly}
            selectedName={singleName ?? ''}
            onSelect={(name) => bulkUpdateSettings(Array.from(multiSelectIds), { [field]: name })}
            onClose={() => setItemPickerOpen(false)}
          />
        )}
      </>
    )
  }

  return (
    <div id="bulkToolbar">
      <span>{items.length} selected</span>
      {typeSelect}
      {optionsSelect}
      {recipeSelect}
      {itemSelect}
      {toggleable.length > 0 && (
        <button
          type="button"
          className={`power-toggle-btn${allOn ? ' active' : ''}`}
          title={
            allOn
              ? `Turn off — stop contributing these ${toggleable.length} buildings' power/production to totals`
              : `Turn on — resume contributing these ${toggleable.length} buildings' power/production to totals`
          }
          onClick={() => bulkSetPoweredOn(toggleable.map((p) => p.id), !allOn)}
        >
          {allOn ? `Turn off ${toggleable.length}` : `Turn on ${toggleable.length}`}
        </button>
      )}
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
