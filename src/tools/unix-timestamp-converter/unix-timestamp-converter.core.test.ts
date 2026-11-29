import { describe, expect, it } from 'vitest'
import {
  convertTimestamp,
  formatTimestampSeconds,
} from './unix-timestamp-converter.core'

describe('Unix timestamp conversion', () => {
  it('detects units by significant digits and uses seconds for fractions', () => {
    expect(convertTimestamp(' +0001704067200 ', 'auto')).toEqual({
      milliseconds: 1704067200000,
      format: 'seconds',
      alternateUnit: 'milliseconds',
    })
    expect(convertTimestamp('-9999999999', 'auto')).toEqual({
      milliseconds: -9999999999000,
      format: 'seconds',
      alternateUnit: 'milliseconds',
    })
    expect(convertTimestamp('10000000000', 'auto')).toEqual({
      milliseconds: 10000000000,
      format: 'milliseconds',
      alternateUnit: 'seconds',
    })
    expect(convertTimestamp('-1704067200000', 'auto')).toEqual({
      milliseconds: -1704067200000,
      format: 'milliseconds',
      alternateUnit: 'seconds',
    })
    expect(convertTimestamp('0', 'auto')).toMatchObject({ milliseconds: 0 })
    expect(convertTimestamp('1704067200.5', 'auto')).toEqual({
      milliseconds: 1704067200500,
      format: 'seconds',
      alternateUnit: null,
    })
  })

  it('handles manual units, fractional seconds, and bounds without rounding', () => {
    expect(convertTimestamp('-0.001', 'seconds')).toEqual({
      milliseconds: -1,
      format: 'seconds',
      alternateUnit: null,
    })
    expect(formatTimestampSeconds(-1)).toBe('-0.001')
    expect(
      convertTimestamp(formatTimestampSeconds(1704067200123), 'seconds'),
    ).toMatchObject({ milliseconds: 1704067200123 })
    expect(convertTimestamp('8640000000000000', 'auto')).toEqual({
      milliseconds: 8640000000000000,
      format: 'milliseconds',
      alternateUnit: null,
    })
    expect(convertTimestamp('8640000000000001', 'milliseconds')).toEqual({
      error: 'range',
    })
    expect(convertTimestamp('8640000000001', 'seconds')).toEqual({
      error: 'range',
    })
    expect(convertTimestamp('1.1', 'milliseconds')).toEqual({
      error: 'invalid',
    })
    expect(convertTimestamp('1e3', 'seconds')).toEqual({ error: 'invalid' })
    expect(convertTimestamp('  ', 'auto')).toEqual({ error: 'empty' })
  })

  it('detects ISO dates, validates them, and interprets explicit offsets', () => {
    expect(convertTimestamp('2024-01-01T09:00:00.123+09:00', 'auto')).toEqual({
      milliseconds: 1704067200123,
      format: 'iso',
      alternateUnit: null,
    })
    expect(convertTimestamp('2024-02-29T00:00Z', 'iso')).toMatchObject({
      milliseconds: Date.parse('2024-02-29T00:00Z'),
    })
    for (const value of [
      '1704067200',
      '2023-02-29T00:00Z',
      '2024-01-01T00:00',
      '2024-13-01T00:00Z',
      '2024-01-01T24:00Z',
      '2024-01-01T00:00:00.1234Z',
    ])
      expect(convertTimestamp(value, 'iso')).toEqual({ error: 'invalid' })
  })
})
