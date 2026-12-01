import { describe, expect, it } from 'vitest'
import { changeInstantLocalTime, datesInRange, localDateTimeToIso, localTimeForInstant, moveInstantToWorkDate } from './attendance'

describe('attendance date editing and bulk ranges', () => {
  it('filters selected weekdays and date exceptions from an inclusive range', () => {
    expect(datesInRange('2026-11-02', '2026-11-08', [0, 6], ['2026-11-04'])).toEqual([
      '2026-11-02', '2026-11-03', '2026-11-05', '2026-11-06',
    ])
  })

  it('rejects invalid ranges and bounds bulk updates to ten years', () => {
    expect(() => datesInRange('2026-11-09', '2026-11-08', [], [])).toThrow('valid date range')
    expect(() => datesInRange('2010-01-01', '2026-01-01', [], [])).toThrow('10-year')
  })

  it('converts user-entered times through the selected IANA timezone', () => {
    const instant = localDateTimeToIso('2026-11-02', '10:15', 'Asia/Kolkata')
    expect(instant).toBe('2026-11-02T04:45:00.000Z')
    expect(localTimeForInstant(instant, 'Asia/Kolkata')).toBe('10:15')
  })

  it('rejects wall times skipped by daylight-saving transitions', () => {
    expect(() => localDateTimeToIso('2026-03-08', '02:30', 'America/New_York')).toThrow('daylight-saving')
  })

  it('moves an existing attendance time and overnight date offsets together', () => {
    const moved = moveInstantToWorkDate('2026-11-02T04:45:00.000Z', '2026-11-02', '2026-11-05', 'Asia/Kolkata')
    expect(moved).toBe('2026-11-05T04:45:00.000Z')
  })

  it('changes a break time while preserving its next-day offset when the work date changes', () => {
    const moved = changeInstantLocalTime('2026-11-03T19:30:00.000Z', '2026-11-02', '2026-11-05', '02:15', 'Asia/Kolkata')
    expect(moved).toBe('2026-11-06T20:45:00.000Z')
    expect(localTimeForInstant(moved, 'Asia/Kolkata')).toBe('02:15')
  })

  it('rejects invalid manually entered break times', () => {
    expect(() => changeInstantLocalTime('2026-11-02T04:45:00.000Z', '2026-11-02', '2026-11-02', '25:00', 'Asia/Kolkata')).toThrow('valid local date and time')
  })
})
