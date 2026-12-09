import {
  detectFormat,
  imageOutputFilename,
  MAX_FILE_BYTES,
  type ImageInfo,
} from '../../image/image-format'
import { hasPrefix, join, type Container, type Metadata } from './container'
import { jpegExif, parseJpeg } from './jpeg'
import { parsePng, pngChunk } from './png'
import { parseWebp, writeWebp } from './webp'
import {
  orientationExif,
  readOrientation,
  type Orientation,
} from './orientation'

export type DirectionMode = 'keep' | 'strip' | 'correct'
export interface CleanSettings {
  direction: DirectionMode
  keepIcc: boolean
}

export interface CleanerSource extends ImageInfo {
  container: Container
  orientation: Orientation | null
  invalidOrientation: boolean
  otherExif: boolean
}

export function inspect(
  bytes: Uint8Array,
  byteLimit = MAX_FILE_BYTES,
): CleanerSource {
  if (bytes.byteLength > byteLimit) throw new Error('fileSize')
  const format = detectFormat(bytes)
  const container = { jpeg: parseJpeg, png: parsePng, webp: parseWebp }[format](
    bytes,
  )
  let orientation: Orientation | null = null
  let otherExif = false
  let invalidOrientation = container.exif.length > 1
  if (container.exif.length === 1) {
    try {
      const parsed = readOrientation(container.exif[0]!)
      orientation = parsed.value
      otherExif = parsed.otherExif
    } catch {
      invalidOrientation = true
    }
  }
  return {
    format,
    width: container.width,
    height: container.height,
    container,
    orientation,
    invalidOrientation,
    otherExif,
  }
}

export function rewrite(
  source: CleanerSource,
  { direction, keepIcc }: CleanSettings,
): Uint8Array<ArrayBuffer> {
  if (direction !== 'strip' && source.invalidOrientation)
    throw new Error('orientation')
  if (keepIcc) {
    if (source.container.iccConflict) throw new Error('iccConflict')
    if (source.container.iccValid === false) throw new Error('icc')
  }
  const parts = source.container.parts
    .filter((part) => !part.metadata || (part.metadata === 'icc' && keepIcc))
    .map((part) => part.bytes)
  const exif =
    direction === 'keep' && source.orientation && source.orientation !== 1
      ? orientationExif(source.orientation)
      : null
  if (source.format === 'webp') return writeWebp(source, parts, exif)
  if (exif) {
    if (source.format === 'png') {
      parts.splice(2, 0, pngChunk('eXIf', exif))
    } else {
      const position =
        parts[1] && hasPrefix(parts[1].subarray(4), 'JFIF\0') ? 2 : 1
      parts.splice(position, 0, jpegExif(exif))
    }
  }
  return join(parts)
}

export function metadataChanges(source: CleanerSource, output: CleanerSource) {
  const removed = new Set<Metadata>()
  const keptIcc = output.container.parts.some((part) => part.metadata === 'icc')
  for (const { metadata } of source.container.parts) {
    if (!metadata) continue
    if (metadata === 'exif' && !source.otherExif && !source.invalidOrientation)
      continue
    if (metadata === 'icc' && keptIcc) continue
    removed.add(metadata)
  }
  const kept: Metadata[] = []
  if (output.orientation !== null) kept.push('orientation')
  else if (source.orientation !== null) removed.add('orientation')
  if (keptIcc) kept.push('icc')
  return { removed: [...removed], kept }
}

export function cleanedFilename(
  name: string,
  format: CleanerSource['format'],
): string {
  return imageOutputFilename(name, format, 'cleaned')
}
