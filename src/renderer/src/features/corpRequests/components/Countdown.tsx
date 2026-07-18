import { useEffect, useState } from 'react'
import { useCorpRequestsStore } from '../store'

export default function Countdown(): React.JSX.Element {
  const deadline = useCorpRequestsStore((s) => s.state.deadline)
  const rolloverIfNeeded = useCorpRequestsStore((s) => s.rolloverIfNeeded)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    if (now >= deadline) rolloverIfNeeded()
  }, [now, deadline, rolloverIfNeeded])

  const remaining = deadline - now
  const urgent = remaining <= 0 || remaining < 24 * 3600 * 1000

  let time: string
  let sub: string
  if (remaining <= 0) {
    time = 'EXPIRED'
    sub = 'Rolling over to next week…'
  } else {
    const d = Math.floor(remaining / (24 * 3600 * 1000))
    const h = Math.floor((remaining % (24 * 3600 * 1000)) / (3600 * 1000))
    const m = Math.floor((remaining % (3600 * 1000)) / (60 * 1000))
    const s = Math.floor((remaining % (60 * 1000)) / 1000)
    time = `${d}d ${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`
    sub = `Deadline: ${new Date(deadline).toLocaleString()}`
  }

  return (
    <div className={`chrono${urgent ? ' urgent' : ''}`}>
      <div>
        <div className="chrono-label">Contracts expire in</div>
        <div className="chrono-time">{time}</div>
      </div>
      <div className="chrono-sub">{sub}</div>
    </div>
  )
}
