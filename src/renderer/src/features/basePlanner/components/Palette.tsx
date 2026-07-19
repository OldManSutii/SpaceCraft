import { BUILDINGS, CATEGORY_ORDER } from '../data'
import type { BuildingDef } from '../types'
import BuildingIcon from './BuildingIcon'
import OverlayCounters from './OverlayCounters'

function powerLabel(b: BuildingDef): string {
  if (b.config) return '⚡ varies'
  if (b.power === 0) return ' '
  return b.power < 0 ? `⚡+${-b.power}` : `⚡-${b.power}`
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
  onArm,
  onSetVariant,
  onSetMaterial,
  onSetOption
}: {
  armedKey: string | null
  armedVariantChoice: Record<string, string>
  armedMaterialChoice: Record<string, string>
  armedOptionsChoice: Record<string, Record<string, string>>
  onArm: (key: string) => void
  onSetVariant: (key: string, value: string) => void
  onSetMaterial: (key: string, value: string) => void
  onSetOption: (key: string, fieldKey: string, value: string) => void
}): React.JSX.Element {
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

              return (
                <div key={b.key} className={`item${armedKey === b.key ? ' armed' : ''}`} onClick={() => onArm(b.key)}>
                  <div className="ic">
                    <BuildingIcon def={b} variantVal={typeVal} material={armedMaterialChoice[b.key]} />
                  </div>
                  <div className="meta">
                    <div className="nm">{b.name}</div>
                    <div className="sz">
                      {b.w}x{b.h}
                    </div>
                  </div>
                  <div className="stats">
                    <div className={`pw${b.config ? '' : b.power < 0 ? ' gen' : b.power > 0 ? ' use' : ''}`}>{powerLabel(b)}</div>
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
                </div>
              )
            })}
          </div>
        )
      })}

      <div className="cat-label">Support Items</div>
      <div className="support-hint">Place-anywhere — just track how many you&apos;re using</div>
      <OverlayCounters />
    </div>
  )
}
