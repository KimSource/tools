import type { Size } from '../../image/image-format'

export type Metadata =
  | 'exif'
  | 'orientation'
  | 'xmp'
  | 'iptc'
  | 'comment'
  | 'thumbnail'
  | 'text'
  | 'icc'
  | 'other'
  | 'trailing'

export interface Part {
  bytes: Uint8Array
  metadata?: Metadata
}

export interface Container extends Size {
  parts: Part[]
  exif: Uint8Array[]
  canRotate: boolean
  iccValid?: boolean
  iccConflict?: boolean
  pngProfile?: Uint8Array
}

export function invalid(): never {
  throw new Error('imageInvalid')
}

export function view(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
}

export function hasPrefix(bytes: Uint8Array, prefix: string): boolean {
  return [...prefix].every(
    (character, i) => bytes[i] === character.charCodeAt(0),
  )
}

export function join(parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(
    parts.reduce((length, part) => length + part.length, 0),
  )
  let offset = 0
  for (const part of parts) {
    bytes.set(part, offset)
    offset += part.length
  }
  return bytes
}

// Limit segment bookkeeping even when a small file contains many empty records.
export function assertPartCount(count: number): void {
  if (count >= 65_536) invalid()
}

export function validIcc(bytes: Uint8Array): boolean {
  if (bytes.length < 132 || !hasPrefix(bytes.subarray(36), 'acsp')) return false
  const data = view(bytes)
  if (data.getUint32(0) !== bytes.length) return false
  const count = data.getUint32(128)
  const tableEnd = 132 + count * 12
  if (tableEnd > bytes.length) return false
  for (let i = 132; i < tableEnd; i += 12) {
    const offset = data.getUint32(i + 4)
    const length = data.getUint32(i + 8)
    if (
      offset < tableEnd ||
      offset % 4 !== 0 ||
      length < 8 ||
      offset + length > bytes.length
    )
      return false
  }
  return true
}
