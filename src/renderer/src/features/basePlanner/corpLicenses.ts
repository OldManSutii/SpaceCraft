import type { Layout } from './types'

/**
 * Corporation licences — corp-wide upgrades bought with Licence Points,
 * distinct from the character permits in permits.ts in three ways: they are
 * bought with **LP** rather than credits, they belong to the corporation
 * rather than the player, and they grant a numeric effect rather than
 * unlocking recipes. That's why they live here and are hand-defined rather
 * than generated from the CDB's `permit` sheet like the recipe permits are.
 *
 * `footprintBonus` applies to every base marked `corp` (see Layout.corp) —
 * a personal base gets nothing from a corporation's licences.
 */
export interface CorpLicenseDef {
  id: string
  name: string
  /** What the licence does, in the game's own wording. */
  effect: string
  /** Price in Licence Points. Not credits — corp licences use their own currency. */
  costLP: number
  /** Extra footprint capacity granted to each corp base. */
  footprintBonus: number
}

export const CORP_LICENSES: CorpLicenseDef[] = [
  {
    id: 'industrial-centers',
    name: 'Industrial Centers',
    effect: 'Footprint Capacity +50',
    costLP: 2000,
    footprintBonus: 50
  }
]

export const CORP_LICENSES_BY_ID: Record<string, CorpLicenseDef> = Object.fromEntries(
  CORP_LICENSES.map((l) => [l.id, l])
)

/**
 * Extra footprint capacity this layout gets from the corp licences held.
 * Zero for a base that isn't a corp base, however many licences are owned —
 * the licences are the corporation's, and only its own sites benefit.
 */
export function corpFootprintBonus(layout: Pick<Layout, 'corp'> | undefined, ownedLicenses: ReadonlySet<string>): number {
  if (!layout?.corp) return 0
  let bonus = 0
  for (const id of ownedLicenses) bonus += CORP_LICENSES_BY_ID[id]?.footprintBonus ?? 0
  return bonus
}
