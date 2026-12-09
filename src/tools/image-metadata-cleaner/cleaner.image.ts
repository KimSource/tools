import {
  assertSize,
  detectFormat,
  MAX_FILE_BYTES,
  mimeTypes,
  type ImageFormat,
  type Size,
} from '../../image/image-format'
import { decodeImage, readFileBytes } from '../../services/files'
import {
  inspect,
  metadataChanges,
  rewrite,
  type CleanSettings,
  type CleanerSource,
} from './cleaner.core'
import { join, validIcc } from './container'
import {
  orientationMatrix,
  orientedSize,
  type Orientation,
} from './orientation'

function imageBlob(bytes: Uint8Array<ArrayBuffer>, format: ImageFormat): Blob {
  return new Blob([bytes], { type: mimeTypes[format] })
}

async function checkedBitmap(
  blob: Blob,
  ...sizes: Size[]
): Promise<ImageBitmap> {
  let bitmap: ImageBitmap
  try {
    bitmap = await decodeImage(blob)
  } catch {
    throw new Error('imageInvalid')
  }
  try {
    assertSize(bitmap)
    if (
      !sizes.some(
        ({ width, height }) =>
          bitmap.width === width && bitmap.height === height,
      )
    )
      throw new Error('imageInvalid')
    return bitmap
  } catch (error) {
    bitmap.close()
    throw error
  }
}

export async function loadSource(file: File): Promise<CleanerSource> {
  if (file.size > MAX_FILE_BYTES) throw new Error('fileSize')
  const source = inspect(await readFileBytes(file))
  // Validate the pixels in raw orientation, independently of removable metadata.
  const bytes = rewrite(source, { direction: 'strip', keepIcc: false })
  const bitmap = await checkedBitmap(imageBlob(bytes, source.format), source)
  bitmap.close()
  return source
}

async function checkPngProfile(source: CleanerSource): Promise<void> {
  const profile = source.container.pngProfile
  if (!profile) return
  const limit = 16 * 1024 * 1024
  try {
    const compressed = new Blob([new Uint8Array(profile)])
    const reader = compressed
      .stream()
      .pipeThrough(new DecompressionStream('deflate'))
      .getReader()
    const parts: Uint8Array[] = []
    let length = 0
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      length += value.byteLength
      if (length > limit) {
        await reader.cancel()
        throw new Error('icc')
      }
      parts.push(value)
    }
    if (!validIcc(join(parts))) throw new Error('icc')
  } catch {
    throw new Error('icc')
  }
}

async function correctPixels(
  input: Blob,
  source: CleanerSource,
  orientation: Orientation,
): Promise<Blob> {
  if (!source.container.canRotate) throw new Error('advancedColor')
  const bitmap = await checkedBitmap(input, source)
  const canvas = document.createElement('canvas')
  const size = orientedSize(source, orientation)
  canvas.width = size.width
  canvas.height = size.height
  try {
    const context = canvas.getContext('2d', { colorSpace: 'srgb' })
    if (!context) throw new Error('encode')
    context.setTransform(...orientationMatrix(source, orientation))
    context.drawImage(bitmap, 0, 0)
    const encoded = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, mimeTypes[source.format], 0.92)
    })
    if (!encoded || encoded.type !== mimeTypes[source.format])
      throw new Error('sameFormat')
    return encoded
  } finally {
    bitmap.close()
    canvas.width = canvas.height = 0
  }
}

export async function cleanSource(
  source: CleanerSource,
  settings: CleanSettings,
) {
  let bytes = rewrite(source, settings)
  if (settings.keepIcc) await checkPngProfile(source)
  const orientation = source.orientation ?? 1
  const reencoded = settings.direction === 'correct' && orientation !== 1
  if (reencoded) {
    const encoded = await correctPixels(
      imageBlob(bytes, source.format),
      source,
      orientation,
    )
    const encodedBytes = new Uint8Array(await encoded.arrayBuffer())
    if (detectFormat(encodedBytes) !== source.format)
      throw new Error('sameFormat')
    // The encoder can add resolution, color profiles and other container metadata.
    const generated = inspect(encodedBytes, Number.POSITIVE_INFINITY)
    bytes = rewrite(generated, { direction: 'strip', keepIcc: false })
  }
  const output = inspect(bytes, Number.POSITIVE_INFINITY)
  const dimensions =
    settings.direction === 'strip' ? source : orientedSize(source, orientation)
  const expectedRaw = reencoded ? dimensions : source
  if (
    output.format !== source.format ||
    output.width !== expectedRaw.width ||
    output.height !== expectedRaw.height
  )
    throw new Error('encode')

  const blob = imageBlob(bytes, source.format)
  // EXIF orientation in PNG and WebP can be ignored by some decoders.
  const bitmap = await checkedBitmap(blob, dimensions, expectedRaw)
  const previewDimensions = { width: bitmap.width, height: bitmap.height }
  bitmap.close()
  return {
    blob,
    ...previewDimensions,
    reencoded,
    ...metadataChanges(source, output),
  }
}
