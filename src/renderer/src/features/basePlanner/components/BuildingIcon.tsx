import type { BuildingDef, PlacedSettings } from '../types'
import { IconImg, SplitIconImg } from './IconImg'
import { iconKeyForItemName } from '../icons'
import { recipeForKey } from '../../../data/machineRecipes'

function resolveMaterialIcon(def: BuildingDef, typeVal: string, materialName?: string): string | null {
  if (!materialName) return null
  if (def.config?.type !== 'variant') return null
  const opt = def.config.options[typeVal]
  return opt?.materials?.[materialName] || null
}

/** Picks the right icon renderer for a building: split-tile for variant/recipe/itemPicker buildings (chosen material, recipe output, or stored item on the right half), plain icon otherwise. */
export default function BuildingIcon({ def, settings }: { def: BuildingDef; settings?: PlacedSettings }): React.JSX.Element {
  const config = def.config
  if (config?.type === 'variant') {
    const val = settings?.[config.field] || config.default
    const opt = config.options[val]
    const materialIcon = resolveMaterialIcon(def, val, settings?.material)
    return <SplitIconImg leftIcon={def.icon} leftName={def.name} rightIcon={materialIcon || opt?.icon} rightName={val} />
  }
  if (config?.type === 'recipe') {
    const resolved = recipeForKey(settings?.[config.field])
    if (resolved) {
      return <SplitIconImg leftIcon={def.icon} leftName={def.name} rightIcon={iconKeyForItemName(resolved.itemName)} rightName={resolved.itemName} />
    }
  }
  if (config?.type === 'itemPicker') {
    const itemName = settings?.[config.field]
    if (itemName) {
      return <SplitIconImg leftIcon={def.icon} leftName={def.name} rightIcon={iconKeyForItemName(itemName)} rightName={itemName} />
    }
  }
  return <IconImg icon={def.icon} name={def.name} />
}

export { resolveMaterialIcon }
