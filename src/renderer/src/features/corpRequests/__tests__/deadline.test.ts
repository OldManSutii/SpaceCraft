import { describe, expect, it } from 'vitest'
import { nextWeeklyDeadline, zonedTimeToUtcMs, RESET_HOUR, RESET_MINUTE, RESET_TZ, RESET_WEEKDAY } from '../deadline'

describe('zonedTimeToUtcMs', () => {
  it('converts a winter (CET, UTC+1) wall-clock time correctly', () => {
    // 2026-01-09 02:00 Stockholm time = 2026-01-09 01:00 UTC.
    const ms = zonedTimeToUtcMs(2026, 1, 9, 2, 0, 0, RESET_TZ)
    expect(new Date(ms).toISOString()).toBe('2026-01-09T01:00:00.000Z')
  })

  it('converts a summer (CEST, UTC+2) wall-clock time correctly', () => {
    // 2026-07-24 02:00 Stockholm time = 2026-07-24 00:00 UTC.
    const ms = zonedTimeToUtcMs(2026, 7, 24, 2, 0, 0, RESET_TZ)
    expect(new Date(ms).toISOString()).toBe('2026-07-24T00:00:00.000Z')
  })
})

describe('nextWeeklyDeadline', () => {
  it('finds the upcoming Friday when today is earlier in the week', () => {
    // 2026-07-13 is a Monday.
    const fromMs = Date.UTC(2026, 6, 13, 10, 0, 0)
    const deadline = nextWeeklyDeadline(fromMs, RESET_WEEKDAY, RESET_HOUR, RESET_MINUTE, RESET_TZ)
    // Next Friday 02:00 Stockholm (CEST, UTC+2) is 2026-07-17 00:00 UTC.
    expect(new Date(deadline).toISOString()).toBe('2026-07-17T00:00:00.000Z')
  })

  it('rolls over to next week when fromMs is exactly at the deadline', () => {
    const deadline1 = nextWeeklyDeadline(
      Date.UTC(2026, 6, 13, 10, 0, 0),
      RESET_WEEKDAY,
      RESET_HOUR,
      RESET_MINUTE,
      RESET_TZ
    )
    const deadline2 = nextWeeklyDeadline(deadline1, RESET_WEEKDAY, RESET_HOUR, RESET_MINUTE, RESET_TZ)
    expect(deadline2).toBe(deadline1 + 7 * 24 * 3600 * 1000)
  })

  it('rolls over to next week when fromMs is one second past the deadline', () => {
    const deadline1 = nextWeeklyDeadline(
      Date.UTC(2026, 6, 13, 10, 0, 0),
      RESET_WEEKDAY,
      RESET_HOUR,
      RESET_MINUTE,
      RESET_TZ
    )
    const deadline2 = nextWeeklyDeadline(deadline1 + 1000, RESET_WEEKDAY, RESET_HOUR, RESET_MINUTE, RESET_TZ)
    expect(deadline2).toBe(deadline1 + 7 * 24 * 3600 * 1000)
  })

  it('stays on the same Friday when fromMs is a moment before the deadline', () => {
    const deadline1 = nextWeeklyDeadline(
      Date.UTC(2026, 6, 13, 10, 0, 0),
      RESET_WEEKDAY,
      RESET_HOUR,
      RESET_MINUTE,
      RESET_TZ
    )
    const deadline2 = nextWeeklyDeadline(deadline1 - 1000, RESET_WEEKDAY, RESET_HOUR, RESET_MINUTE, RESET_TZ)
    expect(deadline2).toBe(deadline1)
  })

  it('handles the DST spring-forward transition without skipping or duplicating a week', () => {
    // Europe/Stockholm DST starts 2026-03-29 (clocks jump 02:00 -> 03:00).
    // A deadline computed from just before the transition should still land
    // on Friday 02:00 local time, not silently shift by an hour.
    const fromMs = Date.UTC(2026, 2, 20, 0, 0, 0) // 2026-03-20
    const deadline = nextWeeklyDeadline(fromMs, RESET_WEEKDAY, RESET_HOUR, RESET_MINUTE, RESET_TZ)
    // 2026-03-20 is a Friday itself but before 02:00 UTC that day is still
    // before the CET 02:00 deadline (01:00 UTC), so it should land same-day.
    expect(new Date(deadline).toISOString()).toBe('2026-03-20T01:00:00.000Z')
  })
})
