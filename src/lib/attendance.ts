const validDate = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = new Date(`${value}T00:00:00.000Z`)
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

const partsAt = (instant: Date, timezone: string) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(instant)
  const get = (key: Intl.DateTimeFormatPartTypes) => parts.find(part => part.type === key)?.value ?? '00'
  return { year: get('year'), month: get('month'), day: get('day'), hour: get('hour'), minute: get('minute'), second: get('second') }
}

export function localDateTimeToIso(date: string, time: string, timezone: string): string {
  if (!validDate(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error('Enter a valid local date and time.')
  const [year, month, day] = date.split('-').map(Number)
  const [hour, minute] = time.split(':').map(Number)
  const desiredUtc = Date.UTC(year, month - 1, day, hour, minute)
  let candidate = desiredUtc
  try {
    for (let index = 0; index < 3; index++) {
      const local = partsAt(new Date(candidate), timezone)
      const displayedAsUtc = Date.UTC(Number(local.year), Number(local.month) - 1, Number(local.day), Number(local.hour), Number(local.minute), Number(local.second))
      const next = desiredUtc - (displayedAsUtc - candidate)
      if (next === candidate) break
      candidate = next
    }
    const actual = partsAt(new Date(candidate), timezone)
    if (`${actual.year}-${actual.month}-${actual.day}` !== date || `${actual.hour}:${actual.minute}` !== time) {
      throw new Error('That local time does not exist because of a daylight-saving clock change.')
    }
  } catch (error) {
    if (error instanceof RangeError) throw new Error('Choose a valid time zone in Preferences.', { cause: error })
    throw error
  }
  return new Date(candidate).toISOString()
}

export function datesInRange(start: string, end: string, excludedWeekdays: number[], excludedDates: Iterable<string>): string[] {
  if (!validDate(start) || !validDate(end) || end < start) throw new Error('Choose a valid date range with the end on or after the start.')
  const startMs = Date.parse(`${start}T00:00:00.000Z`)
  const endMs = Date.parse(`${end}T00:00:00.000Z`)
  const dayCount = Math.floor((endMs - startMs) / 86_400_000) + 1
  if (dayCount > 3660) throw new Error('Bulk attendance is limited to a 10-year date range.')
  const excluded = new Set(excludedDates)
  return Array.from({ length: dayCount }, (_, offset) => new Date(startMs + offset * 86_400_000).toISOString().slice(0, 10))
    .filter(date => !excluded.has(date) && !excludedWeekdays.includes(new Date(`${date}T00:00:00.000Z`).getUTCDay()))
}

export function localTimeForInstant(instant: string, timezone: string): string {
  const local = partsAt(new Date(instant), timezone)
  return `${local.hour}:${local.minute}`
}

export function moveInstantToWorkDate(instant: string | null, oldWorkDate: string, newWorkDate: string, timezone: string): string | null {
  if (!instant) return null
  if (!validDate(oldWorkDate) || !validDate(newWorkDate)) throw new Error('Choose a valid attendance date.')
  const local = partsAt(new Date(instant), timezone)
  const localDate = `${local.year}-${local.month}-${local.day}`
  const dayOffset = Math.round((Date.parse(`${localDate}T00:00:00.000Z`) - Date.parse(`${oldWorkDate}T00:00:00.000Z`)) / 86_400_000)
  const targetDate = new Date(Date.parse(`${newWorkDate}T00:00:00.000Z`) + dayOffset * 86_400_000).toISOString().slice(0, 10)
  return localDateTimeToIso(targetDate, `${local.hour}:${local.minute}`, timezone)
}

export function changeInstantLocalTime(instant: string, oldWorkDate: string, newWorkDate: string, time: string, timezone: string): string {
  if (!validDate(oldWorkDate) || !validDate(newWorkDate)) throw new Error('Choose a valid attendance date.')
  const local = partsAt(new Date(instant), timezone)
  const localDate = `${local.year}-${local.month}-${local.day}`
  const dayOffset = Math.round((Date.parse(`${localDate}T00:00:00.000Z`) - Date.parse(`${oldWorkDate}T00:00:00.000Z`)) / 86_400_000)
  const targetDate = new Date(Date.parse(`${newWorkDate}T00:00:00.000Z`) + dayOffset * 86_400_000).toISOString().slice(0, 10)
  return localDateTimeToIso(targetDate, time, timezone)
}
