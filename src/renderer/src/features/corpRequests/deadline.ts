export const RESET_TZ = 'Europe/Stockholm'
export const RESET_WEEKDAY = 5 // Friday (Sun=0 ... Sat=6, matches Date.getDay())
export const RESET_HOUR = 2
export const RESET_MINUTE = 0

interface ZonedParts {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
  weekday: number
}

export function getZonedParts(date: Date, timeZone: string): ZonedParts {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    weekday: 'short'
  })
  const map: Record<string, string> = {}
  dtf.formatToParts(date).forEach((p) => {
    if (p.type !== 'literal') map[p.type] = p.value
  })
  const weekdayMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }
  return {
    year: parseInt(map.year, 10),
    month: parseInt(map.month, 10),
    day: parseInt(map.day, 10),
    hour: parseInt(map.hour, 10) % 24,
    minute: parseInt(map.minute, 10),
    second: parseInt(map.second, 10),
    weekday: weekdayMap[map.weekday]
  }
}

/**
 * Converts a desired wall-clock time in `timeZone` to the correct UTC ms
 * timestamp, accounting for that zone's DST offset on that particular date.
 */
export function zonedTimeToUtcMs(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  timeZone: string
): number {
  let guessMs = Date.UTC(year, month - 1, day, hour, minute, second)
  const targetMs = guessMs
  for (let i = 0; i < 2; i++) {
    const zp = getZonedParts(new Date(guessMs), timeZone)
    const zpAsUtcMs = Date.UTC(zp.year, zp.month - 1, zp.day, zp.hour, zp.minute, zp.second)
    guessMs += targetMs - zpAsUtcMs
  }
  return guessMs
}

/** Finds the next occurrence (at or after `fromMs`) of `weekday`/`hour`/`minute` in `timeZone`. */
export function nextWeeklyDeadline(
  fromMs: number,
  weekday: number,
  hour: number,
  minute: number,
  timeZone: string
): number {
  const zp = getZonedParts(new Date(fromMs), timeZone)
  const dayDiff = (weekday - zp.weekday + 7) % 7
  let candidate = zonedTimeToUtcMs(zp.year, zp.month, zp.day + dayDiff, hour, minute, 0, timeZone)
  if (candidate <= fromMs) {
    candidate = zonedTimeToUtcMs(zp.year, zp.month, zp.day + dayDiff + 7, hour, minute, 0, timeZone)
  }
  return candidate
}
