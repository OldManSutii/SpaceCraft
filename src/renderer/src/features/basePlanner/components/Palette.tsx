import { useState } from 'react'
import { BUILDINGS, CATEGORY_ORDER } from '../data'
import { resolvePower } from '../layoutLogic'
import { recipeOptionsForMachine, outputPerHour, BUILDING_TO_MACHINE } from '../../../data/machineRecipes'
import { fmt } from '../../craftingCalculator/format'
import { useOwnedRecipes } from '../../../components/useOwnedRecipes'
import OwnershipBadge from '../../../components/OwnershipBadge'
import type { BuildingDef, PlacedSettings } from '../types'
import BuildingIcon from './BuildingIcon'
import OverlayCounters from './OverlayCounters'
import RecipePickerModal from './RecipePickerModal'
import ItemPickerModal from './ItemPickerModal'

/** Builds the same settings shape a placed instance would carry, from whatever's currently armed in the palette — lets resolvePower() (layoutLogic.ts) preview real power for a not-yet-placed building instead of a vague "varies" placeholder. */
function armedSettingsFor(
  b: BuildingDef,
  armedVariantChoice: Record<string, string>,
  armedMaterialChoice: Record<string, string>,
  armedOptionsChoice: Record<string, Record<string, string>>,
  armedRecipeChoice: Record<string, string>,
  armedItemChoice: Record<string, string>
): PlacedSettings | undefined {
  const config = b.config
  if (!config) return undefined
  if (config.type === 'variant') {
    return { [config.field]: armedVariantChoice[b.key] || config.default, material: armedMaterialChoice[b.key] || undefined }
  }
  if (config.type === 'options') {
    const settings: PlacedSettings = {}
    for (const f of config.fields) settings[f.key] = armedOptionsChoice[b.key]?.[f.key] || f.default
    return settings
  }
  if (config.type === 'recipe') {
    return { [config.field]: armedRecipeChoice[b.key] || config.default }
  }
  if (config.type === 'itemPicker') {
    return armedItemChoice[b.key] ? { [config.field]: armedItemChoice[b.key] } : undefined
  }
  return undefined
}

function powerLabel(pw: number): string {
  if (pw === 0) return ' '
  return pw < 0 ? `⚡+${-pw}` : `⚡-${pw}`
}
function footprintLabel(b: BuildingDef): string {
  if (b.footprint === 0) return ''
  return b.footprint < 0 ? `▦+${-b.footprint}` : `▦-${b.footprint}`
}

export default function Palette({
  armedKey,
  armedVariantChoice,
  armedMaterialChoice,
  armedOptionsChoice,
  armedRecipeChoice,
  armedItemChoice,
  onArm,
  isCorpBase,
  onSetVariant,
  onSetMaterial,
  onSetOption,
  onSetRecipe,
  onSetItem
}: {
  armedKey: string | null
  armedVariantChoice: Record<string, string>
  armedMaterialChoice: Record<string, string>
  armedOptionsChoice: Record<string, Record<string, string>>
  armedRecipeChoice: Record<string, string>
  armedItemChoice: Record<string, string>
  onArm: (key: string) => void
  /** Whether the open layout is a corporation base — corpOnly buildings are shown but not armable elsewhere. */
  isCorpBase: boolean
  onSetVariant: (key: string, value: string) => void
  onSetMaterial: (key: string, value: string) => void
  onSetOption: (key: string, fieldKey: string, value: string) => void
  onSetRecipe: (key: string, value: string) => void
  onSetItem: (key: string, value: string) => void
}): React.JSX.Element {
  const { isOwned } = useOwnedRecipes()
  const [recipePickerFor, setRecipePickerFor] = useState<{ buildingKey: string; machineName: string } | null>(null)
  const [itemPickerFor, setItemPickerFor] = useState<{ buildingKey: string; liquidOnly: boolean } | null>(null)

  return (
    <div id="palette" className="palette">
      {CATEGORY_ORDER.map((cat) => {
        const items = BUILDINGS.filter((b) => b.category === cat && !b.overlay)
        if (items.length === 0) return null
        return (
          <div key={cat}>
            <div className="cat-label">{cat}</div>
            {items.map((b) => {
              const isVariant = b.config?.type === 'variant'
              const typeVal = isVariant ? armedVariantChoice[b.key] || (b.config as { default: string }).default : undefined
              const matsMap = isVariant && typeVal ? b.config?.type === 'variant' && b.config.options[typeVal]?.materials : undefined
              const settings = armedSettingsFor(b, armedVariantChoice, armedMaterialChoice, armedOptionsChoice, armedRecipeChoice, armedItemChoice)
              const pw = resolvePower(b, settings)

              const isRecipe = b.config?.type === 'recipe'
              const machineName = isRecipe ? BUILDING_TO_MACHINE[b.name] || b.name : ''
              const recipeOptions = isRecipe ? recipeOptionsForMachine(machineName) : []
              const selectedRecipeKey = isRecipe ? armedRecipeChoice[b.key] || (b.config as { default: string }).default : ''
              const selectedRecipe = recipeOptions.find((o) => o.key === selectedRecipeKey)

              const isItemPicker = b.config?.type === 'itemPicker'
              const selectedItemName = isItemPicker ? armedItemChoice[b.key] || '' : ''
              const itemPickerLiquidOnly = isItemPicker ? (b.config as { liquidOnly: boolean }).liquidOnly : false
              const itemPickerLabel = isItemPicker ? (b.config as { label?: string }).label : undefined

              // Shown but not armable off a corp base, rather than hidden:
              // the player should be able to see what a corp base would let
              // them build before deciding to mark one.
              const corpBlocked = !!b.corpOnly && !isCorpBase
              return (
                <div
                  key={b.key}
                  className={`item${armedKey === b.key ? ' armed' : ''}${corpBlocked ? ' item--corp-locked' : ''}`}
                  title={corpBlocked ? `${b.name} can only be built on a base marked as a Corp Base.` : undefined}
                  onClick={() => !corpBlocked && onArm(b.key)}
                >
                  <div className="ic">
                    <BuildingIcon def={b} settings={settings} />
                  </div>
                  <div className="meta">
                    <div className="nm">{b.name}</div>
                    <div className="sz">
                      {b.w}x{b.h}
                    </div>
                  </div>
                  <div className="stats">
                    <div className={`pw${pw < 0 ? ' gen' : pw > 0 ? ' use' : ''}`}>{powerLabel(pw)}</div>
                    <div className={`fp${b.footprint < 0 ? ' gen' : b.footprint > 0 ? ' use' : ''}`}>{footprintLabel(b)}</div>
                  </div>
                  {isVariant && b.config?.type === 'variant' && (
                    <>
                      <select
                        className="prep-variant"
                        title="Type to place"
                        value={typeVal}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => onSetVariant(b.key, e.target.value)}
                      >
                        {Object.keys(b.config.options).map((optKey) => (
                          <option key={optKey} value={optKey}>
                            {optKey}
                          </option>
                        ))}
                      </select>
                      {matsMap && (
                        <select
                          className="prep-variant"
                          title="Material"
                          value={armedMaterialChoice[b.key] || ''}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => onSetMaterial(b.key, e.target.value)}
                        >
                          <option value="">— any {typeVal!.toLowerCase()} —</option>
                          {Object.keys(matsMap).map((matName) => (
                            <option key={matName} value={matName}>
                              {matName}
                            </option>
                          ))}
                        </select>
                      )}
                    </>
                  )}
                  {b.config?.type === 'options' &&
                    b.config.fields.map((f) => (
                      <select
                        key={f.key}
                        className="prep-variant"
                        title={f.label}
                        value={armedOptionsChoice[b.key]?.[f.key] || f.default}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => onSetOption(b.key, f.key, e.target.value)}
                      >
                        {Object.keys(f.options).map((optKey) => (
                          <option key={optKey} value={optKey}>
                            {f.label}: {optKey}
                          </option>
                        ))}
                      </select>
                    ))}
                  {isRecipe && (
                    <>
                      <button
                        type="button"
                        className="prep-variant btn"
                        title="Recipe to place with"
                        onClick={(e) => {
                          e.stopPropagation()
                          setRecipePickerFor({ buildingKey: b.key, machineName })
                        }}
                      >
                        {selectedRecipe ? selectedRecipe.itemName : '— choose a recipe —'}
                      </button>
                      {selectedRecipe && (
                        <span
                          className="recipe-output-info"
                          title="Raw output at 100% uptime — doesn't account for stalls waiting on inputs"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {fmt(outputPerHour(selectedRecipe.recipe))} {selectedRecipe.itemName}/hr
                          <OwnershipBadge owned={isOwned(selectedRecipe.key)} />
                        </span>
                      )}
                    </>
                  )}
                  {isItemPicker && (
                    <button
                      type="button"
                      className="prep-variant btn"
                      title={`${itemPickerLabel || 'Item'} to place with`}
                      onClick={(e) => {
                        e.stopPropagation()
                        setItemPickerFor({ buildingKey: b.key, liquidOnly: itemPickerLiquidOnly })
                      }}
                    >
                      {selectedItemName || `— choose a ${itemPickerLiquidOnly ? 'liquid' : 'item'} —`}
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        )
      })}

      <div className="cat-label">Support Items</div>
      <div className="support-hint">Place-anywhere — just track how many you&apos;re using</div>
      <OverlayCounters />

      {recipePickerFor && (
        <RecipePickerModal
          machineName={recipePickerFor.machineName}
          selectedKey={armedRecipeChoice[recipePickerFor.buildingKey] || ''}
          onSelect={(key) => onSetRecipe(recipePickerFor.buildingKey, key)}
          onClose={() => setRecipePickerFor(null)}
        />
      )}
      {itemPickerFor && (
        <ItemPickerModal
          liquidOnly={itemPickerFor.liquidOnly}
          selectedName={armedItemChoice[itemPickerFor.buildingKey] || ''}
          onSelect={(name) => onSetItem(itemPickerFor.buildingKey, name)}
          onClose={() => setItemPickerFor(null)}
        />
      )}
    </div>
  )
}
