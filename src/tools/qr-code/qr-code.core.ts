import QRCode from 'qrcode'
import jsQR from 'jsqr'
import { toASCII } from 'tr46'

type MailtoResult =
  | { uri: string }
  | {
      error:
        | 'recipientRequired'
        | 'recipientInvalid'
        | 'subjectInvalid'
        | 'bodyInvalid'
    }

const addressAtom = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+$/

function encodeMailtoValue(value: string) {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  )
}

function hasUnsupportedCharacters(value: string, allowBodyWhitespace = false) {
  for (const character of value) {
    const code = character.charCodeAt(0)
    if (character.length === 1 && code >= 0xd800 && code <= 0xdfff) return true
    if (code >= 32 && (code < 127 || code > 159)) continue
    if (
      allowBodyWhitespace &&
      (character === '\t' || character === '\n' || character === '\r')
    )
      continue
    return true
  }
  return false
}

export function createMailto(
  recipient: string,
  subject: string,
  body: string,
): MailtoResult {
  if (hasUnsupportedCharacters(recipient)) return { error: 'recipientInvalid' }
  const address = recipient.trim()
  if (!address) return { error: 'recipientRequired' }

  const [local, domain, extra] = address.split('@')
  if (
    !local ||
    !domain ||
    extra !== undefined ||
    local.length > 64 ||
    !local.split('.').every((atom) => addressAtom.test(atom))
  )
    return { error: 'recipientInvalid' }

  const asciiDomain = toASCII(domain, {
    checkBidi: true,
    checkHyphens: true,
    checkJoiners: true,
    useSTD3ASCIIRules: true,
    verifyDNSLength: true,
  })
  if (!asciiDomain || local.length + 1 + asciiDomain.length > 254)
    return { error: 'recipientInvalid' }

  if (hasUnsupportedCharacters(subject)) return { error: 'subjectInvalid' }
  if (hasUnsupportedCharacters(body, true)) return { error: 'bodyInvalid' }

  const fields = []
  if (subject.trim()) fields.push(`subject=${encodeMailtoValue(subject)}`)
  if (body.trim()) {
    const normalizedBody = body.replace(/\r\n|\r|\n/g, '\r\n')
    fields.push(`body=${encodeMailtoValue(normalizedBody)}`)
  }

  const query = fields.length ? `?${fields.join('&')}` : ''
  return { uri: `mailto:${encodeMailtoValue(local)}@${asciiDomain}${query}` }
}

export async function createQr(
  text: string,
  size: number,
): Promise<{ svg: string; png: Blob }> {
  if (!text) throw new Error('empty')
  const options = { width: size, margin: 4, errorCorrectionLevel: 'M' as const }
  let svg: string
  const canvas = document.createElement('canvas')
  try {
    svg = await QRCode.toString(text, { ...options, type: 'svg' })
    await QRCode.toCanvas(canvas, text, options)
  } catch {
    throw new Error('capacity')
  }
  const png = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/png'),
  )
  if (!png) throw new Error('imageInvalid')
  return { svg, png }
}

export function decodeQr(image: ImageData): string | null {
  return jsQR(image.data, image.width, image.height)?.data ?? null
}

export function safeUrl(text: string): string | null {
  try {
    const url = new URL(text)
    return (url.protocol === 'http:' || url.protocol === 'https:') &&
      url.hostname
      ? url.href
      : null
  } catch {
    return null
  }
}
