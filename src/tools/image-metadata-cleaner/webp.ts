import { ascii, assertSize, type Size } from '../../image/image-format'
import {
  assertPartCount,
  hasPrefix,
  invalid,
  join,
  validIcc,
  view,
  type Container,
  type Part,
} from './container'

function uint24(bytes: Uint8Array, offset: number): number {
  return bytes[offset]! | (bytes[offset + 1]! << 8) | (bytes[offset + 2]! << 16)
}

function writeUint24(bytes: Uint8Array, offset: number, value: number): void {
  bytes[offset] = value
  bytes[offset + 1] = value >>> 8
  bytes[offset + 2] = value >>> 16
}

function webpChunk(name: string, payload: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(8 + payload.length + (payload.length % 2))
  chunk.set([...name].map((character) => character.charCodeAt(0)))
  view(chunk).setUint32(4, payload.length, true)
  chunk.set(payload, 8)
  return chunk
}

export function parseWebp(bytes: Uint8Array): Container {
  const data = view(bytes)
  if (bytes.length < 20 || data.getUint32(4, true) + 8 !== bytes.length)
    invalid()
  const parts: Part[] = []
  const exif: Uint8Array[] = []
  let size: Size | undefined
  let canvas: Size | undefined
  let flags = 0
  let alphaChunk = false
  let icc = false
  let iccValid = true
  let xmp = false
  let offset = 12

  while (offset < bytes.length) {
    assertPartCount(parts.length)
    if (offset + 8 > bytes.length) invalid()
    const name = ascii(bytes, offset, 4)
    const length = data.getUint32(offset + 4, true)
    const end = offset + 8 + length + (length % 2)
    if (end > bytes.length || (length % 2 && bytes[end - 1] !== 0)) invalid()
    const payload = bytes.subarray(offset + 8, offset + 8 + length)
    const part: Part = { bytes: bytes.subarray(offset, end) }
    if (name === 'ANIM' || name === 'ANMF') throw new Error('animation')
    if (name === 'VP8X') {
      if (offset !== 12 || length !== 10) invalid()
      flags = payload[0]!
      if (flags & 2) throw new Error('animation')
      if (flags & 0xc1 || uint24(payload, 1) !== 0) invalid()
      canvas = { width: uint24(payload, 4) + 1, height: uint24(payload, 7) + 1 }
      assertSize(canvas)
      offset = end
      continue
    }
    if (name === 'ICCP') {
      if (icc || !canvas || size || alphaChunk) invalid()
      icc = true
      iccValid = validIcc(payload)
      part.metadata = 'icc'
    } else if (name === 'ALPH') {
      if (alphaChunk || !canvas || size || length < 2 || payload[0]! & 0xc0)
        invalid()
      alphaChunk = true
    } else if (name === 'VP8 ' || name === 'VP8L') {
      if (size) invalid()
      if (name === 'VP8 ') {
        if (
          length < 10 ||
          payload[0]! & 1 ||
          !hasPrefix(payload.subarray(3), '\x9d\x01\x2a')
        )
          invalid()
        const frame = view(payload)
        size = {
          width: frame.getUint16(6, true) & 0x3fff,
          height: frame.getUint16(8, true) & 0x3fff,
        }
        if (canvas && Boolean(flags & 0x10) !== alphaChunk) invalid()
      } else {
        if (alphaChunk || length < 5 || payload[0] !== 0x2f) invalid()
        const bits = view(payload).getUint32(1, true)
        if (bits >>> 29) invalid()
        size = {
          width: (bits & 0x3fff) + 1,
          height: ((bits >>> 14) & 0x3fff) + 1,
        }
      }
      assertSize(size)
      if (
        canvas &&
        (canvas.width !== size.width || canvas.height !== size.height)
      )
        invalid()
    } else if (name === 'EXIF') {
      if (!canvas) invalid()
      exif.push(hasPrefix(payload, 'Exif\0\0') ? payload.subarray(6) : payload)
      part.metadata = 'exif'
    } else if (name === 'XMP ') {
      if (!canvas) invalid()
      xmp = true
      part.metadata = 'xmp'
    } else {
      part.metadata = 'other'
    }
    parts.push(part)
    offset = end
  }
  if (
    !size ||
    Boolean(flags & 0x20) !== icc ||
    Boolean(flags & 0x08) !== exif.length > 0 ||
    Boolean(flags & 0x04) !== xmp
  )
    invalid()
  return { ...size, parts, exif, canRotate: true, iccValid }
}

export function writeWebp(
  size: Size,
  parts: readonly Uint8Array[],
  exif: Uint8Array | null,
): Uint8Array<ArrayBuffer> {
  const hasIcc = parts.some((part) => hasPrefix(part, 'ICCP'))
  const hasAlphaChunk = parts.some((part) => hasPrefix(part, 'ALPH'))
  const lossless = parts.find((part) => hasPrefix(part, 'VP8L'))
  const hasAlpha = hasAlphaChunk || Boolean(lossless && lossless[12]! & 0x10)
  const header = Uint8Array.of(82, 73, 70, 70, 0, 0, 0, 0, 87, 69, 66, 80)
  const output: Uint8Array[] = [header]
  if (hasIcc || hasAlphaChunk || exif) {
    const extended = new Uint8Array(10)
    extended[0] =
      (hasIcc ? 0x20 : 0) | (hasAlpha ? 0x10 : 0) | (exif ? 0x08 : 0)
    writeUint24(extended, 4, size.width - 1)
    writeUint24(extended, 7, size.height - 1)
    output.push(webpChunk('VP8X', extended))
  }
  const bytes = join(
    exif
      ? [...output, ...parts, webpChunk('EXIF', exif)]
      : [...output, ...parts],
  )
  view(bytes).setUint32(4, bytes.length - 8, true)
  return bytes
}
