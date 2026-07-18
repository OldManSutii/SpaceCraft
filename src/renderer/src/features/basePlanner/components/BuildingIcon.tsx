import type { BuildingDef } from '../types'
import { IconImg, SplitIconImg } from './IconImg'

function resolveMaterialIcon(def: BuildingDef, typeVal: string, materialName?: string): string | null {
  if (!materialName) return null
  if (def.config?.type !== 'variant') return null
  const opt = def.config.options[typeVal]
  return opt?.materials?.[materialName] || null
}

/** Picks the right icon renderer for a building: split-tile for variant buildings, plain icon otherwise. */
export default function BuildingIcon({
  def,
  variantVal,
  material
}: {
  def: BuildingDef
  /** current/chosen variant option (e.g. Smelter's Type) — defaults to the config default. */
  variantVal?: string
  /** specific material chosen within the variant, if any. */
  material?: string
}): React.JSX.Element {
  if (def.config?.type === 'variant') {
    const val = variantVal || def.config.default
    const opt = def.config.options[val]
    const materialIcon = resolveMaterialIcon(def, val, material)
    return <SplitIconImg leftIcon={def.icon} leftName={def.name} rightIcon={materialIcon || opt?.icon} rightName={val} />
  }
  return <IconImg icon={def.icon} name={def.name} />
}

export { resolveMaterialIcon }
