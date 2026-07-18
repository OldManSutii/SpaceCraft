export function slug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-')
}

export function fmt(n: number): string {
  if (Math.abs(n - Math.round(n)) < 1e-9) return Math.round(n).toLocaleString()
  return (Math.round(n * 1000) / 1000).toLocaleString(undefined, { maximumFractionDigits: 3 })
}

export function fmtSigned(n: number): string {
  if (Math.abs(n) < 1e-9) return '₵0'
  const sign = n < 0 ? '-' : '+'
  return sign + '₵' + fmt(Math.abs(n))
}

/** Parses game duration strings like "3m", "1h 30m", "4.5m", "2s" into total seconds. */
export function parseDuration(str: string | null | undefined): number {
  if (!str) return 0
  let total = 0
  const re = /(\d+(?:\.\d+)?)\s*(h|m|s)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(str))) {
    const val = parseFloat(m[1])
    if (m[2] === 'h') total += val * 3600
    else if (m[2] === 'm') total += val * 60
    else total += val
  }
  return total
}

/** Formats a number of seconds back into a compact "1h 30m 5s" style string, dropping zero units. */
export function formatDuration(totalSeconds: number): string {
  if (!totalSeconds || totalSeconds < 0.5) return '0s'
  let s = Math.round(totalSeconds)
  const h = Math.floor(s / 3600)
  s -= h * 3600
  const m = Math.floor(s / 60)
  s -= m * 60
  const parts: string[] = []
  if (h) parts.push(`${h}h`)
  if (m) parts.push(`${m}m`)
  if (s || parts.length === 0) parts.push(`${s}s`)
  return parts.join(' ')
}
