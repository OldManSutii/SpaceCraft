import { useMemo, useState } from 'react'
import { isItemVisible } from '../features/craftingCalculator/dataAccess'
import { useBlueprintOwnershipStore } from '../features/craftingCalculator/blueprintStore'
import { PERMITS_BY_ID, SELECTABLE_PERMITS, type PermitDef } from '../features/craftingCalculator/permits'
import { CORP_LICENSES } from '../features/basePlanner/corpLicenses'
import OwnershipBadge from './OwnershipBadge'
import { useEscapeKey } from '../lib/useEscapeKey'

/** "Wire#0" -> "Wire". Permits are described by what they let you make, not by recipe index. */
function itemNameOf(recipeKey: string): string {
  return recipeKey.slice(0, recipeKey.lastIndexOf('#'))
}

/**
 * The distinct, currently-visible item names a permit unlocks — what the
 * player actually recognises it by — a permit name alone rarely says which
 * hull pieces or ingots it turns on.
 */
function unlockedItemNames(permit: PermitDef): string[] {
  return [...new Set(permit.recipeKeys.map(itemNameOf))].filter(isItemVisible).sort()
}

/**
 * Permit ownership panel — the character-level unlocks that grant whole
 * groups of recipes at once.
 *
 * Lists only the 45 permits a player actually earns. The other 58 in the data
 * are auto-granted by the game (triggered by possessing a material, never
 * shown as permits) and are resolved from these rather than toggled — owning
 * "Ship of Steel" is what makes the Thermal Steel hull pieces craftable, with
 * no `P_ThermalPlating` row for the user to find. See permits.ts.
 */
export default function PermitManager({ onClose }: { onClose: () => void }): React.JSX.Element {
  const [query, setQuery] = useState('')
  const ownedPermits = useBlueprintOwnershipStore((s) => s.ownedPermits)
  const setPermitOwned = useBlueprintOwnershipStore((s) => s.setPermitOwned)
  const markAllPermitsOwned = useBlueprintOwnershipStore((s) => s.markAllPermitsOwned)
  const markAllPermitsUnowned = useBlueprintOwnershipStore((s) => s.markAllPermitsUnowned)
  const ownedCorpLicenses = useBlueprintOwnershipStore((s) => s.ownedCorpLicenses)
  const setCorpLicenseOwned = useBlueprintOwnershipStore((s) => s.setCorpLicenseOwned)

  const permits = useMemo(() => {
    const q = query.trim().toLowerCase()
    return SELECTABLE_PERMITS.filter((p) => {
      if (!q) return true
      if ((p.name ?? p.id).toLowerCase().includes(q)) return true
      // Searching by what it unlocks matters more than by permit name --
      // players look for "Levinium", not "Very Light Alloys".
      return unlockedItemNames(p).some((n) => n.toLowerCase().includes(q))
    }).sort((a, b) => (a.name ?? a.id).localeCompare(b.name ?? b.id))
  }, [query])

  useEscapeKey(onClose)
  return (
    <div
      className="prompt-dialog-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="prompt-dialog-panel blueprint-manager-panel">
        <div className="prompt-dialog-title">Permit Manager</div>
        <div className="prompt-dialog-message">
          Permits are earned on your character and unlock whole groups of recipes at once. Checking one also checks
          everything it requires, since the game makes you take the chain in order. Recipes from individual Blueprint
          drops are managed in the Blueprint Manager.
        </div>

        <div className="blueprint-manager-bulk-row">
          <button type="button" className="btn" onClick={markAllPermitsOwned}>
            Mark all owned
          </button>
          <button type="button" className="btn" onClick={markAllPermitsUnowned}>
            Mark all unowned
          </button>
        </div>

        <input
          type="text"
          className="search-input"
          placeholder="Filter by permit or what it unlocks…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />

        <div className="blueprint-manager-list">
          {permits.length === 0 && <div className="no-results">No permits match your filter.</div>}
          {permits.map((permit) => {
            const owned = ownedPermits.has(permit.id)
            const unlocks = unlockedItemNames(permit)
            const prereqs = permit.requiresPermits.map((id) => PERMITS_BY_ID[id]?.name ?? id).filter(Boolean)
            return (
              <div className="blueprint-manager-item" key={permit.id}>
                <label className="blueprint-manager-recipe-row permit-row">
                  <input type="checkbox" checked={owned} onChange={(e) => setPermitOwned(permit.id, e.target.checked)} />
                  <span className="permit-row-main">
                    <span className="blueprint-manager-item-name">
                      {permit.name ?? permit.id}
                      {permit.cost > 0 && <span className="sub"> · ₵{permit.cost.toLocaleString()}</span>}
                    </span>
                    {prereqs.length > 0 && <span className="sub permit-row-prereqs">Requires: {prereqs.join(', ')}</span>}
                    <span className="sub permit-row-unlocks">
                      {unlocks.length > 0 ? `Unlocks: ${unlocks.join(', ')}` : 'Unlocks nothing currently visible'}
                    </span>
                  </span>
                  <OwnershipBadge owned={owned} />
                </label>
              </div>
            )
          })}
        </div>

        {/* Kept out of the search box and the bulk buttons above, both of
            which act on recipe permits: corp licences are a different
            currency (LP), a different owner (the corporation), and grant a
            numeric effect rather than recipes. Bundling them would make
            "Mark all owned" quietly hand out base capacity. */}
        <div className="corp-license-section">
          <div className="corp-license-heading">Corp Licenses</div>
          <div className="prompt-dialog-message">
            Bought by the corporation with Licence Points. Their effects apply only to bases marked as a Corp Base in the
            Base Planner.
          </div>
          {CORP_LICENSES.map((license) => {
            const owned = ownedCorpLicenses.has(license.id)
            return (
              <div className="blueprint-manager-item" key={license.id}>
                <label className="blueprint-manager-recipe-row permit-row">
                  <input type="checkbox" checked={owned} onChange={(e) => setCorpLicenseOwned(license.id, e.target.checked)} />
                  <span className="permit-row-main">
                    <span className="blueprint-manager-item-name">
                      {license.name}
                      <span className="sub"> · {license.costLP.toLocaleString()} LP</span>
                    </span>
                    <span className="sub permit-row-unlocks">{license.effect}</span>
                  </span>
                  <OwnershipBadge owned={owned} />
                </label>
              </div>
            )
          })}
        </div>

        <div className="prompt-dialog-actions">
          <button type="button" className="prompt-dialog-btn prompt-dialog-btn--primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  )
}
