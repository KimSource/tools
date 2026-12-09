import { assertSize, type Size } from '../../image/image-format'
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

const exifHeader = 'Exif\0\0'
const iccHeader = 'ICC_PROFILE\0'
const gainMapHeader = 'urn:iso:std:iso:ts:21496:-1\0'
const gainMapNamespace = 'http://ns.adobe.com/hdr-gain-map/1.0/'
const xmpDecoder = new TextDecoder()
const xmpHeaders = [
  'http://ns.adobe.com/xap/1.0/\0',
  'http://ns.adobe.com/xmp/extension/\0',
]

export function jpegExif(exif: Uint8Array): Uint8Array {
  const segment = new Uint8Array(10 + exif.length)
  segment.set([0xff, 0xe1, 0, 0, 69, 120, 105, 102, 0, 0])
  view(segment).setUint16(2, segment.length - 2)
  segment.set(exif, 10)
  return segment
}

function endOfScan(bytes: Uint8Array, begin: number): number {
  for (let offset = begin; offset < bytes.length;) {
    const marker = bytes.indexOf(0xff, offset)
    if (marker === -1) break
    offset = marker + 1
    while (bytes[offset] === 0xff) offset++
    const code = bytes[offset++]
    if (code === 0 || (code !== undefined && code >= 0xd0 && code <= 0xd7))
      continue
    if (marker > begin && code !== undefined) return marker
    break
  }
  return invalid()
}

function checkTables(payload: Uint8Array, huffman: boolean): void {
  if (!payload.length) invalid()
  let offset = 0
  while (offset < payload.length) {
    const descriptor = payload[offset++]!
    const mode = descriptor >>> 4
    if (mode > 1 || (descriptor & 15) > 3) invalid()
    if (huffman) {
      if (offset + 16 > payload.length) invalid()
      let symbols = 0
      for (let i = 0; i < 16; i++) symbols += payload[offset + i]!
      if (symbols > 256) invalid()
      offset += 16 + symbols
    } else {
      offset += mode === 1 ? 128 : 64
    }
  }
  if (offset !== payload.length) invalid()
}

export function parseJpeg(bytes: Uint8Array): Container {
  const data = view(bytes)
  const parts: Part[] = [{ bytes: bytes.subarray(0, 2) }]
  const exif: Uint8Array[] = []
  const profiles = new Map<number, Uint8Array>()
  let profileCount = 0
  let iccValid = true
  let jfif: Uint8Array | undefined
  let adobe = false
  let size: Size | undefined
  let components = 0
  let scans = 0

  for (let offset = 2; offset < bytes.length;) {
    assertPartCount(parts.length)
    if (bytes[offset++] !== 0xff) invalid()
    while (bytes[offset] === 0xff) offset++
    const marker = bytes[offset++]
    if (marker === 0xd9) {
      if (!size || scans === 0) invalid()
      if (jfif) parts.splice(1, 0, { bytes: jfif })
      parts.push({ bytes: Uint8Array.of(0xff, marker) })
      // Only bytes after the EOI reached through the marker and scan parser are optional.
      if (offset < bytes.length)
        parts.push({ bytes: bytes.subarray(offset), metadata: 'trailing' })
      if (profiles.size > 0) {
        const ordered = Array.from({ length: profileCount }, (_, i) =>
          profiles.get(i + 1),
        )
        iccValid &&=
          ordered.every((part) => part !== undefined) &&
          validIcc(join(ordered as Uint8Array[]))
      }
      return { ...size, parts, exif, canRotate: true, iccValid }
    }
    if (marker === undefined || offset + 2 > bytes.length) invalid()
    const length = data.getUint16(offset)
    const end = offset + length
    if (length < 2 || end > bytes.length) invalid()
    const segment = bytes.subarray(offset - 2, end)
    const payload = bytes.subarray(offset + 2, end)
    offset = end

    if ([0xc0, 0xc1, 0xc2].includes(marker)) {
      if (size || payload.length < 6 || payload[0] !== 8) invalid()
      components = payload[5]!
      if (
        ![1, 3, 4].includes(components) ||
        payload.length !== 6 + components * 3
      )
        invalid()
      const frame = view(payload)
      size = { width: frame.getUint16(3), height: frame.getUint16(1) }
      assertSize(size)
    } else if (marker === 0xda) {
      const count = payload[0] ?? 0
      if (
        !size ||
        count < 1 ||
        count > components ||
        payload.length !== 4 + count * 2
      )
        invalid()
      offset = endOfScan(bytes, end)
      scans++
      parts.push({ bytes: segment }, { bytes: bytes.subarray(end, offset) })
      continue
    } else if (marker === 0xe0 && hasPrefix(payload, 'JFIF\0')) {
      if (jfif || payload.length < 14 || payload[7]! > 2) invalid()
      const thumbnail = payload[12]! * payload[13]!
      if (payload.length !== 14 + thumbnail * 3) invalid()
      jfif = new Uint8Array(segment.subarray(0, 18))
      view(jfif).setUint16(2, 16)
      jfif.fill(0, 16)
      if (thumbnail) parts.push({ bytes: segment, metadata: 'thumbnail' })
      continue
    } else if (marker === 0xee && hasPrefix(payload, 'Adobe')) {
      if (adobe || payload.length !== 12 || payload[11]! > 2) invalid()
      adobe = true
      const canonical = new Uint8Array(segment)
      canonical.fill(0, 11, 15) // Preserve the version and color transform, clear unused flags.
      parts.push({ bytes: canonical })
      continue
    } else if (marker === 0xfe) {
      parts.push({ bytes: segment, metadata: 'comment' })
      continue
    } else if (marker >= 0xe0 && marker <= 0xef) {
      let metadata: Part['metadata'] = 'other'
      if (marker === 0xe1 && hasPrefix(payload, exifHeader)) {
        exif.push(payload.subarray(exifHeader.length))
        metadata = 'exif'
      } else if (
        marker === 0xe1 &&
        xmpHeaders.some((header) => hasPrefix(payload, header))
      ) {
        if (xmpDecoder.decode(payload).includes(gainMapNamespace))
          throw new Error('advancedImage')
        metadata = 'xmp'
      } else if (marker === 0xe2 && hasPrefix(payload, iccHeader)) {
        const index = payload[12] ?? 0
        const count = payload[13] ?? 0
        if (
          (!profileCount || count === profileCount) &&
          index >= 1 &&
          index <= count &&
          !profiles.has(index) &&
          payload.length > 14
        ) {
          profiles.set(index, payload.subarray(14))
          profileCount = count
        } else {
          iccValid = false
        }
        metadata = 'icc'
      } else if (
        marker === 0xe2 &&
        (hasPrefix(payload, 'MPF\0') || hasPrefix(payload, gainMapHeader))
      ) {
        throw new Error('advancedImage')
      } else if (marker === 0xed && hasPrefix(payload, 'Photoshop 3.0\0')) {
        metadata = 'iptc'
      } else if (marker === 0xe0 && hasPrefix(payload, 'JFXX\0')) {
        metadata = 'thumbnail'
      }
      parts.push({ bytes: segment, metadata })
      continue
    } else if (marker === 0xc4 || marker === 0xdb) {
      checkTables(payload, marker === 0xc4)
    } else if (marker !== 0xdd || payload.length !== 2) {
      invalid()
    }
    parts.push({ bytes: segment })
  }
  return invalid()
}
