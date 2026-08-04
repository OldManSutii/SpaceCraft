import { describe, expect, it } from 'vitest'
import { isRecipeVisible } from '../useOwnedRecipes'

describe('isRecipeVisible', () => {
  it('is always visible when owned, regardless of the hide-unowned preference', () => {
    expect(isRecipeVisible(true, false)).toBe(true)
    expect(isRecipeVisible(true, true)).toBe(true)
  })

  it('is visible when unowned only if hide-unowned is off', () => {
    expect(isRecipeVisible(false, false)).toBe(true)
    expect(isRecipeVisible(false, true)).toBe(false)
  })
})
