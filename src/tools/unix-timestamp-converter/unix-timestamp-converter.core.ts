type TimestampUnit = 'seconds' | 'milliseconds'
export type TimestampFormat = 'auto' | TimestampUnit | 'iso'
type Conversion =
  | {
      milliseconds: number
      format: Exclude<TimestampFormat, 'auto'>
      alternateUnit: TimestampUnit | null
    }
  | { error: 'empty' | 'invalid' | 'range' }

const LIMIT = 8640000000000000n

export function convertTimestamp(
  input: string,
  format: TimestampFormat,
): Conversion {
  const value = input.trim()
  if (!value) return { error: 'empty' }

  const match = /^([+-]?)(\d+)(?:\.(\d{1,3}))?$/.exec(value)
  if (format === 'iso' || (format === 'auto' && !match)) {
    const milliseconds = dateToMilliseconds(value)
    return milliseconds === null
      ? { error: 'invalid' }
      : { milliseconds, format: 'iso', alternateUnit: null }
  }

  if (!match) return { error: 'invalid' }
  const [, sign, digits, fraction] = match
  const significantDigits = digits!.replace(/^0+/, '') || '0'
  const detectedUnit =
    fraction || significantDigits.length <= 10 ? 'seconds' : 'milliseconds'
  const unit = format === 'auto' ? detectedUnit : format
  if (unit === 'milliseconds' && fraction) return { error: 'invalid' }

  const whole = BigInt(significantDigits)
  const magnitude =
    unit === 'seconds'
      ? whole * 1000n + (fraction ? BigInt(fraction.padEnd(3, '0')) : 0n)
      : whole
  if (magnitude > LIMIT) return { error: 'range' }

  let alternateUnit: TimestampUnit | null = null
  if (format === 'auto' && !fraction) {
    if (unit === 'seconds') alternateUnit = 'milliseconds'
    else if (whole <= LIMIT / 1000n) alternateUnit = 'seconds'
  }

  return {
    milliseconds: Number(sign === '-' ? -magnitude : magnitude),
    format: unit,
    alternateUnit,
  }
}

function dateToMilliseconds(value: string): number | null {
  const match =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2})$/.exec(
      value,
    )
  if (!match) return null
  const [, year, month, day, hour, minute, second = '0', , zone] = match
  const y = Number(year),
    m = Number(month),
    d = Number(day)
  const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0)
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
  if (
    m < 1 ||
    m > 12 ||
    d < 1 ||
    d > days[m - 1]! ||
    Number(hour) > 23 ||
    Number(minute) > 59 ||
    Number(second) > 59 ||
    (zone !== 'Z' &&
      (Number(zone!.slice(1, 3)) > 23 || Number(zone!.slice(4)) > 59))
  )
    return null
  const ms = Date.parse(value)
  return Number.isFinite(ms) ? ms : null
}

export function formatTimestampSeconds(ms: number): string {
  const sign = ms < 0 ? '-' : ''
  const absolute = Math.abs(ms)
  const fraction = absolute % 1000
  return `${sign}${Math.floor(absolute / 1000)}${fraction ? `.${String(fraction).padStart(3, '0').replace(/0+$/, '')}` : ''}`
}
