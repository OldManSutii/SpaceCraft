import { useHideUnownedStore } from './useOwnedRecipes'

/**
 * Toggle button controlling the shared "hide unowned recipes" preference
 * (see useOwnedRecipes.ts). Self-contained — reads/writes the shared store
 * directly, so it can be dropped identically into any tool's toolbar.
 */
export default function HideUnownedToggle(): React.JSX.Element {
  const hideUnowned = useHideUnownedStore((s) => s.hideUnowned)
  const toggleHideUnowned = useHideUnownedStore((s) => s.toggleHideUnowned)

  return (
    <button
      type="button"
      className={`hide-unowned-toggle${hideUnowned ? ' active' : ''}`}
      aria-pressed={hideUnowned}
      onClick={toggleHideUnowned}
    >
      Hide unowned recipes
    </button>
  )
}
