import { describe, expect, it } from 'vitest'
import { extractMapsCid } from './google-maps-cid.core'

const airportDecimal = '11885663895765773631'
const airportHex = '0xa4f25c571acded3f'
const airportPlaceData = `!4m3!3m2!1s0x808f778c55555555:${airportHex}!12e1`
const airportResult = {
  decimal: airportDecimal,
  hexadecimal: airportHex,
  mapsUrl: `https://maps.google.com/?cid=${airportDecimal}`,
}

describe('extractMapsCid', () => {
  it.each([
    `  000${airportDecimal}  `,
    '0X000A4F25C571ACDED3F',
    `https://maps.google.com/?cid=${airportDecimal}`,
    `https://www.google.co.kr/maps?hl=ko&cid=0${airportDecimal}`,
    `https://www.google.com/maps/place/Airport/data=${airportPlaceData}`,
    `https://www.google.com/maps/place/Airport/data=${airportPlaceData.replaceAll('!', '%21').replace(':', '%3A')}`,
    `https://www.google.com/maps/place/Airport?data=${encodeURIComponent(airportPlaceData)}&cid=${airportDecimal}`,
  ])('extracts the same precise CID from %s', (input) => {
    expect(extractMapsCid(input)).toEqual(airportResult)
  })

  it.each([
    ['0', '0', '0x0'],
    ['18446744073709551615', '18446744073709551615', '0xffffffffffffffff'],
    ['0xFFFFFFFFFFFFFFFF', '18446744073709551615', '0xffffffffffffffff'],
  ])(
    'accepts the unsigned 64-bit boundary %s',
    (input, decimal, hexadecimal) => {
      expect(extractMapsCid(input)).toMatchObject({ decimal, hexadecimal })
    },
  )

  it.each([
    ['18446744073709551616', 'range'],
    ['0x10000000000000000', 'range'],
    ['9'.repeat(100), 'range'],
    ['  ', 'empty'],
    ['0x', 'invalid'],
    ['-1', 'invalid'],
    ['3.14', 'invalid'],
    ['1e3', 'invalid'],
    ['ChIJ0YrSQYF4hYARs1jJd5Z3Hok', 'invalid'],
    ['https://maps.app.goo.gl/short-link', 'shortUrl'],
    ['https://goo.gl/maps/short-link', 'shortUrl'],
    ['https://www.google.com/maps.evil?cid=1', 'unsupportedUrl'],
    ['https://maps.google.com.example.org/?cid=1', 'unsupportedUrl'],
    ['https://maps.google.com@example.org/?cid=1', 'unsupportedUrl'],
    ['ftp://maps.google.com/?cid=1', 'unsupportedUrl'],
    [
      'https://www.google.com/maps/search/?api=1&query_place_id=ChIJExample',
      'missingCid',
    ],
    ['https://www.google.com/maps/place/Sample#!1s0x12:0x34', 'missingCid'],
    ['https://www.google.com/maps/place/!1s0x12:0x34', 'missingCid'],
    ['https://www.google.com/maps/dir/A/B/data=!1s0x12:0x34', 'missingCid'],
    [
      'https://www.google.com/maps/place/Sample/data=!1s0x12:0x34x',
      'missingCid',
    ],
    ['https://www.google.com/maps/place/Sample/data=%ZZ', 'invalid'],
    ['https://maps.google.com/?cid=', 'invalid'],
    ['https://maps.google.com/?cid=1&cid=2', 'conflictingCid'],
    [
      'https://www.google.com/maps/place/Sample/data=!1s0x12:0x34!1s0x56:0x78',
      'conflictingCid',
    ],
    [
      `https://www.google.com/maps/place/Airport/data=${airportPlaceData}?cid=1`,
      'conflictingCid',
    ],
  ])('reports the input problem for %s', (input, error) => {
    expect(extractMapsCid(input)).toEqual({ error })
  })

  it('accepts repeated forms of the same CID', () => {
    expect(
      extractMapsCid('https://maps.google.com/?cid=52&cid=052'),
    ).toMatchObject({
      decimal: '52',
      hexadecimal: '0x34',
    })
  })
})
