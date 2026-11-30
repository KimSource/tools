type CidError =
  | 'empty'
  | 'invalid'
  | 'range'
  | 'unsupportedUrl'
  | 'shortUrl'
  | 'missingCid'
  | 'conflictingCid'

type Failure = { error: CidError }
type CidResult = { decimal: string; hexadecimal: string; mapsUrl: string }

const maxCid = (1n << 64n) - 1n
const decimalPattern = /^\d+$/
const hexPattern = /^0x[\da-f]+$/i
const googleMapsHost = /^(?:(www|maps)\.)?google\.(?:com|co\.kr)$/

function parseCid(input: string): bigint | Failure {
  const hex = hexPattern.test(input)
  if (!hex && !decimalPattern.test(input)) return { error: 'invalid' }

  const digits = (hex ? input.slice(2) : input).replace(/^0+/, '') || '0'
  if (digits.length > (hex ? 16 : 20)) return { error: 'range' }
  const cid = BigInt(hex ? `0x${digits}` : digits)
  return cid <= maxCid ? cid : { error: 'range' }
}

function parseMapsUrl(url: URL): bigint | Failure {
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.port
  ) {
    return { error: 'unsupportedUrl' }
  }
  if (
    url.hostname === 'maps.app.goo.gl' ||
    (url.hostname === 'goo.gl' && url.pathname.startsWith('/maps/'))
  ) {
    return { error: 'shortUrl' }
  }

  const host = googleMapsHost.exec(url.hostname)
  const mapsPath = /^\/maps(?=\/|$)/
  if (!host || (host[1] !== 'maps' && !mapsPath.test(url.pathname))) {
    return { error: 'unsupportedUrl' }
  }

  const candidates = url.searchParams.getAll('cid')
  if (candidates.some((value) => !decimalPattern.test(value)))
    return { error: 'invalid' }
  const path = url.pathname.replace(mapsPath, '')
  if (path.startsWith('/place/')) {
    let data: string[]
    try {
      const pathData = path
        .split('/')
        .filter((segment) => segment.startsWith('data='))
        .map((segment) => decodeURIComponent(segment.slice(5)))
      data = [...pathData, ...url.searchParams.getAll('data')]
    } catch {
      return { error: 'invalid' }
    }

    // A Google Maps place data field can contain a pair whose second value is the CID.
    for (const payload of data) {
      for (const match of payload.matchAll(
        /!1s0x[\da-f]{1,16}:(0x[\da-f]+)(?=!|$)/gi,
      )) {
        if (match[1]) candidates.push(match[1])
      }
    }
  }

  let cid: bigint | undefined
  for (const value of candidates) {
    const parsed = parseCid(value)
    if (typeof parsed !== 'bigint') return parsed
    if (cid !== undefined && parsed !== cid) return { error: 'conflictingCid' }
    cid = parsed
  }
  return cid ?? { error: 'missingCid' }
}

export function extractMapsCid(input: string): CidResult | Failure {
  const value = input.trim()
  if (!value) return { error: 'empty' }

  let url: URL | undefined
  try {
    url = new URL(value)
  } catch {
    // A CID entered directly is not a URL.
  }
  const cid = url ? parseMapsUrl(url) : parseCid(value)
  if (typeof cid !== 'bigint') return cid

  const decimal = cid.toString()
  return {
    decimal,
    hexadecimal: `0x${cid.toString(16)}`,
    mapsUrl: `https://maps.google.com/?cid=${decimal}`,
  }
}
