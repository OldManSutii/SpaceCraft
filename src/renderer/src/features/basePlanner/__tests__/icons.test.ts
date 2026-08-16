import { describe, expect, it } from 'vitest'
import { iconKeyForItemName, iconUrl } from '../icons'

describe('iconKeyForItemName', () => {
  it('resolves a real item name to a bundled icon key with a real asset behind it', () => {
    const key = iconKeyForItemName('Iron Ore')
    expect(key).toBeTruthy()
    expect(iconUrl(key)).toBeTruthy()
  })
  it('returns null for a name with no bundled icon (and for empty/undefined input)', () => {
    expect(iconKeyForItemName('Definitely Not A Real Item')).toBeNull()
    expect(iconKeyForItemName(undefined)).toBeNull()
    expect(iconKeyForItemName('')).toBeNull()
  })
})
