import type { CorpRequestRewards } from '../types'

export default function RewardsRow({ rewards }: { rewards?: CorpRequestRewards }): React.JSX.Element | null {
  if (!rewards) return null
  const tokenLabel = rewards.tokenLabel || 'LP'
  return (
    <div className="rewards-row">
      <div className="reward-chip currency">
        <span className="dot" />
        {rewards.currency.toLocaleString()} CC
      </div>
      <div className="reward-chip tokens">
        <span className="dot" />
        {rewards.tokens.toLocaleString()} {tokenLabel}
      </div>
      <div className="reward-chip xp">
        <span className="dot" />+{rewards.xp} XP
      </div>
    </div>
  )
}
