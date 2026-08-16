import { useState } from 'react'
import { BMAP } from '../data'
import { useBasePlannerStore } from '../store'
import { resolvePower } from '../layoutLogic'
import { recipeOptionsForMachine, outputPerHour, BUILDING_TO_MACHINE } from '../../../data/machineRecipes'
import { fmt } from '../../craftingCalculator/format'
import { useOwnedRecipes } from '../../../components/useOwnedRecipes'
import OwnershipBadge from '../../../components/OwnershipBadge'
import RecipePickerModal from './RecipePickerModal'
import ItemPickerModal from './ItemPickerModal'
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
  const setPoweredOn = useBasePlannerStore((s) => s.setPoweredOn)
  const { isOwned } = useOwnedRecipes()
  const [recipePickerOpen, setRecipePickerOpen] = useState(false)
  const [itemPickerOpen, setItemPickerOpen] = useState(false)

  const p = layout.placed.find((x) => x.id === selectedId)
  if (!p) return null
  const def = BMAP[p.key]
  if (!def) return null
  // Only buildings that can actually contribute power or item rates get a toggle -- a static
  // decorative/storage building with no power and no config has nothing for it to switch off.
  const canTogglePower = def.power !== 0 || !!def.config
  const isOn = p.poweredOn !== false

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

      {def.config?.type === 'recipe' &&
        (() => {
          const recipeConfig = def.config
          const machineName = BUILDING_TO_MACHINE[def.name] || def.name
          const options = recipeOptionsForMachine(machineName)
          const selectedKey = p.settings?.[recipeConfig.field] || recipeConfig.default
          const selected = options.find((o) => o.key === selectedKey)
          return (
            <>
              <button
                type="button"
                className="btn"
                title="Recipe"
                onClick={(e) => {
                  e.stopPropagation()
                  setRecipePickerOpen(true)
                }}
              >
                {selected ? selected.itemName : '— choose a recipe —'}
              </button>
              {selected && (
                <button
                  type="button"
                  className="btn"
                  title="Clear the selected recipe"
                  onClick={(e) => {
                    e.stopPropagation()
                    updateBuildingSettings(p.id, { [recipeConfig.field]: '' })
                  }}
                >
                  Clear
                </button>
              )}
              {selected && (
                <span className="recipe-output-info" title="Raw output at 100% uptime — doesn't account for stalls waiting on inputs">
                  {fmt(outputPerHour(selected.recipe))} {selected.itemName}/hr · {resolvePower(def, p.settings)} power
                  <OwnershipBadge owned={isOwned(selected.key)} />
                </span>
              )}
              {recipePickerOpen && (
                <RecipePickerModal
                  machineName={machineName}
                  selectedKey={selectedKey}
                  onSelect={(key) => updateBuildingSettings(p.id, { [recipeConfig.field]: key })}
                  onClose={() => setRecipePickerOpen(false)}
                />
              )}
            </>
          )
        })()}

      {def.config?.type === 'itemPicker' &&
        (() => {
          const itemConfig = def.config
          const selectedName = p.settings?.[itemConfig.field] || ''
          return (
            <>
              <button
                type="button"
                className="btn"
                title={itemConfig.label || 'Item'}
                onClick={(e) => {
                  e.stopPropagation()
                  setItemPickerOpen(true)
                }}
              >
                {selectedName || `— choose a ${itemConfig.liquidOnly ? 'liquid' : 'item'} —`}
              </button>
              {selectedName && (
                <button
                  type="button"
                  className="btn"
                  title={`Clear the selected ${itemConfig.liquidOnly ? 'liquid' : 'item'}`}
                  onClick={(e) => {
                    e.stopPropagation()
                    updateBuildingSettings(p.id, { [itemConfig.field]: undefined })
                  }}
                >
                  Clear
                </button>
              )}
              {itemPickerOpen && (
                <ItemPickerModal
                  liquidOnly={itemConfig.liquidOnly}
                  selectedName={selectedName}
                  onSelect={(name) => updateBuildingSettings(p.id, { [itemConfig.field]: name })}
                  onClose={() => setItemPickerOpen(false)}
                />
              )}
            </>
          )
        })()}

      {canTogglePower && (
        <button
          type="button"
          className={`power-toggle-btn${isOn ? ' active' : ''}`}
          title={
            isOn
              ? 'Turn off — stop contributing this building’s power/production to totals'
              : 'Turn on — resume contributing this building’s power/production to totals'
          }
          onClick={() => setPoweredOn(p.id, !isOn)}
        >
          {isOn ? 'Turn off' : 'Turn on'}
        </button>
      )}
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
