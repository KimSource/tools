import type { Size } from '../../image/image-format'
import { invalid, view } from './container'

export type Orientation = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8

export interface ExifOrientation {
  value: Orientation | null
  otherExif: boolean
}

export function readOrientation(bytes: Uint8Array): ExifOrientation {
  const data = view(bytes)
  const little = bytes[0] === 0x49 && bytes[1] === 0x49
  if (
    bytes.length < 8 ||
    (!little && !(bytes[0] === 0x4d && bytes[1] === 0x4d)) ||
    data.getUint16(2, little) !== 42
  )
    invalid()

  const start = data.getUint32(4, little)
  if (start < 8 || start + 2 > bytes.length) invalid()
  const count = data.getUint16(start, little)
  const end = start + 2 + count * 12
  if (end + 4 > bytes.length) invalid()

  let value: Orientation | null = null
  for (let offset = start + 2; offset < end; offset += 12) {
    if (data.getUint16(offset, little) !== 0x0112) continue
    const orientation = data.getUint16(offset + 8, little)
    if (
      value !== null ||
      data.getUint16(offset + 2, little) !== 3 ||
      data.getUint32(offset + 4, little) !== 1 ||
      orientation < 1 ||
      orientation > 8
    )
      invalid()
    value = orientation as Orientation
  }
  return {
    value,
    otherExif:
      count !== 1 ||
      value === null ||
      start !== 8 ||
      end + 4 !== bytes.length ||
      data.getUint32(end, little) !== 0,
  }
}

export function orientationExif(value: Orientation): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array([
    0x49, 0x49, 42, 0, 8, 0, 0, 0, 1, 0, 0x12, 0x01, 3, 0, 1, 0, 0, 0, 1, 0, 0,
    0, 0, 0, 0, 0,
  ])
  bytes[18] = value
  return bytes
}

export function orientedSize(size: Size, orientation: Orientation): Size {
  return orientation >= 5
    ? { width: size.height, height: size.width }
    : { width: size.width, height: size.height }
}

type Matrix = [number, number, number, number, number, number]

export function orientationMatrix(
  { width, height }: Size,
  orientation: Orientation,
): Matrix {
  const matrices: Record<Orientation, Matrix> = {
    1: [1, 0, 0, 1, 0, 0],
    2: [-1, 0, 0, 1, width, 0],
    3: [-1, 0, 0, -1, width, height],
    4: [1, 0, 0, -1, 0, height],
    5: [0, 1, 1, 0, 0, 0],
    6: [0, 1, -1, 0, height, 0],
    7: [0, -1, -1, 0, height, width],
    8: [0, -1, 1, 0, 0, width],
  }
  return matrices[orientation]
}
