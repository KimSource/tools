import { ascii, assertSize, type Size } from '../../image/image-format'
import {
  assertPartCount,
  hasPrefix,
  invalid,
  view,
  type Container,
  type Part,
} from './container'

const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) {
    value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0)
  }
  return value
})

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (const byte of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 0xff]!
  return (crc ^ 0xffffffff) >>> 0
}

export function pngChunk(name: string, payload: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(12 + payload.length)
  const data = view(chunk)
  data.setUint32(0, payload.length)
  chunk.set(
    [...name].map((character) => character.charCodeAt(0)),
    4,
  )
  chunk.set(payload, 8)
  data.setUint32(chunk.length - 4, crc32(chunk.subarray(4, -4)))
  return chunk
}

const bitDepths: Readonly<Record<number, readonly number[]>> = {
  0: [1, 2, 4, 8, 16],
  2: [8, 16],
  3: [1, 2, 4, 8],
  4: [8, 16],
  6: [8, 16],
}
const channels: Readonly<Record<number, number>> = {
  0: 1,
  2: 3,
  3: 3,
  4: 2,
  6: 4,
}
const colorLengths: Readonly<Record<string, number>> = {
  gAMA: 4,
  cHRM: 32,
  sRGB: 1,
  cICP: 4,
  mDCv: 24,
  cLLi: 8,
}
const textChunks = ['tEXt', 'zTXt', 'iTXt']

export function parsePng(bytes: Uint8Array): Container {
  const data = view(bytes)
  const parts: Part[] = [{ bytes: bytes.subarray(0, 8) }]
  const exif: Uint8Array[] = []
  const seen = new Set<string>()
  let size: Size | undefined
  let color = 0
  let depth = 0
  let palette = 0
  let idatBytes = 0
  let idatEnded = false
  let iccValid = true
  let pngProfile: Uint8Array | undefined
  let hdr = false
  let offset = 8

  while (offset < bytes.length) {
    assertPartCount(parts.length)
    if (offset + 12 > bytes.length) invalid()
    const length = data.getUint32(offset)
    const end = offset + length + 12
    if (length > 0x7fffffff || end > bytes.length) invalid()
    const name = ascii(bytes, offset + 4, 4)
    if (
      !/^[A-Za-z]{2}[A-Z][A-Za-z]$/.test(name) ||
      crc32(bytes.subarray(offset + 4, end - 4)) !== data.getUint32(end - 4)
    )
      invalid()
    if (['acTL', 'fcTL', 'fdAT'].includes(name)) throw new Error('animation')
    if (!size && name !== 'IHDR') invalid()
    const payload = bytes.subarray(offset + 8, end - 4)
    const part: Part = { bytes: bytes.subarray(offset, end) }
    if (name !== 'IDAT' && seen.has('IDAT')) idatEnded = true

    if (name === 'IHDR') {
      if (size || length !== 13) invalid()
      size = {
        width: data.getUint32(offset + 8),
        height: data.getUint32(offset + 12),
      }
      assertSize(size)
      depth = payload[8]!
      color = payload[9]!
      if (
        !bitDepths[color]?.includes(depth) ||
        payload[10] !== 0 ||
        payload[11] !== 0 ||
        payload[12]! > 1
      )
        invalid()
    } else if (name === 'PLTE') {
      if (
        palette ||
        color === 0 ||
        color === 4 ||
        seen.has('IDAT') ||
        seen.has('tRNS') ||
        seen.has('bKGD') ||
        !length ||
        length % 3 ||
        length > 768
      )
        invalid()
      palette = length / 3
      if (color === 3 && palette > 2 ** depth) invalid()
    } else if (name === 'IDAT') {
      if (idatEnded || (color === 3 && !palette)) invalid()
      idatBytes += length
    } else if (name === 'IEND') {
      if (!size || !idatBytes || length !== 0 || end !== bytes.length) invalid()
      parts.push(part)
      return {
        ...size,
        parts,
        exif,
        iccValid,
        iccConflict: seen.has('iCCP') && seen.has('sRGB'),
        pngProfile,
        canRotate: depth < 16 && !hdr,
      }
    } else if (name === 'eXIf') {
      exif.push(payload)
      part.metadata = 'exif'
    } else if (textChunks.includes(name)) {
      const keyword = payload.subarray(
        0,
        Math.max(0, Math.min(payload.indexOf(0), 79)),
      )
      part.metadata =
        hasPrefix(keyword, 'XML:com.adobe.xmp') ||
        hasPrefix(keyword, 'Raw profile type xmp')
          ? 'xmp'
          : hasPrefix(keyword, 'Raw profile type iptc')
            ? 'iptc'
            : 'text'
    } else if (name === 'iCCP') {
      const separator = payload.subarray(0, 80).indexOf(0)
      if (
        seen.has(name) ||
        palette ||
        seen.has('IDAT') ||
        separator < 1 ||
        separator + 2 >= length ||
        payload[separator + 1] !== 0
      ) {
        iccValid = false
      } else {
        pngProfile = payload.subarray(separator + 2)
      }
      part.metadata = 'icc'
    } else if (name === 'tRNS' || name === 'bKGD') {
      if (seen.has(name) || seen.has('IDAT') || (color === 3 && !palette))
        invalid()
      const expected = color === 3 ? 1 : color === 0 || color === 4 ? 2 : 6
      if (name === 'bKGD') {
        if (length !== expected || (color === 3 && payload[0]! >= palette))
          invalid()
      } else if (
        color === 4 ||
        color === 6 ||
        (color === 3 ? length === 0 || length > palette : length !== expected)
      ) {
        invalid()
      }
    } else if (name === 'sBIT') {
      if (
        seen.has(name) ||
        palette ||
        seen.has('IDAT') ||
        length !== channels[color] ||
        payload.some(
          (value) => value === 0 || value > (color === 3 ? 8 : depth),
        )
      )
        invalid()
    } else if (Object.hasOwn(colorLengths, name)) {
      if (
        seen.has(name) ||
        palette ||
        seen.has('IDAT') ||
        length !== colorLengths[name]
      )
        invalid()
      if (name === 'sRGB' && payload[0]! > 3) invalid()
      if (name === 'gAMA' && view(payload).getUint32(0) === 0) invalid()
      if (name === 'cICP' && (payload[2] !== 0 || payload[3]! > 1)) invalid()
      hdr ||=
        name === 'mDCv' ||
        name === 'cLLi' ||
        (name === 'cICP' && (payload[1] === 16 || payload[1] === 18))
    } else {
      if (name[0] === name[0]?.toUpperCase()) invalid()
      part.metadata = 'other'
    }
    seen.add(name)
    parts.push(part)
    offset = end
  }
  return invalid()
}
