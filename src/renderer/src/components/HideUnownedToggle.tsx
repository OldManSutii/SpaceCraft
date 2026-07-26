import { useHideUnownedStore } from './useOwnedRecipes'

/**
 * Checkbox controlling the shared "hide unowned recipes" preference (see
 * useOwnedRecipes.ts). Self-contained — reads/writes the shared store
 * directly, so it can be dropped identically into any tool's toolbar.
 */
export default function HideUnownedToggle(): React.JSX.Element {
  const hideUnowned = useHideUnownedStore((s) => s.hideUnowned)
  const toggleHideUnowned = useHideUnownedStore((s) => s.toggleHideUnowned)

  return (
    <label className={`hide-unowned-toggle${hideUnowned ? ' active' : ''}`}>
      <input type="checkbox" checked={hideUnowned} onChange={toggleHideUnowned} />
      Hide unowned recipes
    </label>
  )
}
