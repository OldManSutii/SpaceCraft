/**
 * Small "Unowned" flag for a recipe that hasn't been marked owned in the
 * Blueprint Manager. Renders nothing when owned, so it's safe to drop next
 * to every recipe unconditionally — flags rather than hides, per the
 * "flag, don't gate" requirement (roadmap foundational task #6).
 */
export default function OwnershipBadge({ owned }: { owned: boolean }): React.JSX.Element | null {
  if (owned) return null
  return (
    <span className="ownership-badge" title="Blueprint not marked as owned">
      Unowned
    </span>
  )
}
