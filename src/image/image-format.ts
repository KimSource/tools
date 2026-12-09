export const MAX_FILE_BYTES = 10 * 1024 * 1024
export const MAX_PIXELS = 16_000_000
export const MAX_SIDE = 8192
export const imageFormats = ['png', 'jpeg', 'webp'] as const
export type ImageFormat = (typeof imageFormats)[number]
export const mimeTypes: Record<ImageFormat, string> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
}
export interface Size {
  width: number
  height: number
}
export interface ImageInfo extends Size {
  format: ImageFormat
}
export function assertSize({ width, height }: Size): void {
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > MAX_SIDE ||
    height > MAX_SIDE ||
    width * height > MAX_PIXELS
  )
    throw new Error('imageSize')
}

export function ascii(
  bytes: Uint8Array,
  start: number,
  length: number,
): string {
  return String.fromCharCode(...bytes.subarray(start, start + length))
}

export function detectFormat(bytes: Uint8Array): ImageFormat {
  if (
    bytes.length >= 8 &&
    [137, 80, 78, 71, 13, 10, 26, 10].every((b, i) => bytes[i] === b)
  )
    return 'png'
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg'
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP')
    return 'webp'
  throw new Error('fileType')
}

export function imageOutputFilename(
  name: string,
  format: ImageFormat,
  suffix: string,
): string {
  const stem =
    [...name.replace(/\.[^.]*$/, '')]
      .map((character) =>
        character.charCodeAt(0) < 32 || character === '/' || character === '\\'
          ? '_'
          : character,
      )
      .join('') || 'image'
  return `${stem}-${suffix}.${format === 'jpeg' ? 'jpg' : format}`
}
