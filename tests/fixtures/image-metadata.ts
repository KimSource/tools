import { deflateSync } from 'node:zlib'

export const privateText = 'fixture-private-location'

// Canvas-generated 60 × 40 lossily encoded WebP, independent of the test browser's encoder.
export const webpFixture = Buffer.from(
  'UklGRoAAAABXRUJQVlA4IHQAAAAwBQCdASo8ACgAPm0wlEckIyIhKqgAgA2JYwDUEY21J/DNmAGSAASRQykY0bS3pMkfgAD+8JtD/kF/E6vbt/8gP/ID/yA//j5z6sf9Dz/q6SlDxKuBMZf9//t5lVzsSsv//bzKrnY23m6fk+WrxqhozAAAAA==',
  'base64',
)

export function exifWithGps(orientation: number, little = true): Buffer {
  const tiff = Buffer.alloc(56)
  const data = new DataView(tiff.buffer, tiff.byteOffset, tiff.length)
  tiff.write(little ? 'II' : 'MM')
  data.setUint16(2, 42, little)
  data.setUint32(4, 8, little)
  data.setUint16(8, 2, little)
  data.setUint16(10, 0x0112, little)
  data.setUint16(12, 3, little)
  data.setUint32(14, 1, little)
  data.setUint16(18, orientation, little)
  data.setUint16(22, 0x8825, little)
  data.setUint16(24, 4, little)
  data.setUint32(26, 1, little)
  data.setUint32(30, 38, little)
  // The GPS IFD points to a three-rational latitude value.
  const profile = Buffer.concat([tiff, Buffer.alloc(24)])
  const full = new DataView(profile.buffer, profile.byteOffset, profile.length)
  full.setUint16(38, 1, little)
  full.setUint16(40, 2, little)
  full.setUint16(42, 5, little)
  full.setUint32(44, 3, little)
  full.setUint32(48, 56, little)
  for (let i = 56; i < 80; i += 8) {
    full.setUint32(i, 23, little)
    full.setUint32(i + 4, 1, little)
  }
  return profile
}

// A structurally valid ICC header and private tag for testing exact retention.
export function iccFixture(): Buffer {
  const tag = Buffer.from('text\0\0\0\0' + privateText + '\0')
  const profile = Buffer.alloc(144 + Math.ceil(tag.length / 4) * 4)
  profile.writeUInt32BE(profile.length)
  profile.write('acsp', 36)
  profile.writeUInt32BE(1, 128)
  profile.write('priv', 132)
  profile.writeUInt32BE(144, 136)
  profile.writeUInt32BE(tag.length, 140)
  tag.copy(profile, 144)
  return profile
}

export function jpegSegment(marker: number, payload: Buffer): Buffer {
  const header = Buffer.from([0xff, marker, 0, 0])
  header.writeUInt16BE(payload.length + 2, 2)
  return Buffer.concat([header, payload])
}

export function pngRecord(name: string, payload: Buffer): Buffer {
  const record = Buffer.alloc(12 + payload.length)
  record.writeUInt32BE(payload.length)
  record.write(name, 4)
  payload.copy(record, 8)
  let crc = 0xffffffff
  for (const byte of record.subarray(4, -4)) {
    crc ^= byte
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
  }
  record.writeUInt32BE((crc ^ 0xffffffff) >>> 0, record.length - 4)
  return record
}

function pngIccRecord(profile: Buffer): Buffer {
  return pngRecord(
    'iCCP',
    Buffer.concat([Buffer.from('Test ICC\0\0'), deflateSync(profile)]),
  )
}

export function pngColorConflict(bytes: Buffer, srgbFirst: boolean): Buffer {
  const icc = pngIccRecord(iccFixture())
  const srgb = pngRecord('sRGB', Buffer.of(1))
  return Buffer.concat([
    bytes.subarray(0, 33),
    ...(srgbFirst ? [srgb, icc] : [icc, srgb]),
    ...records(bytes, 'png')
      .slice(1)
      .filter(({ name }) => name !== 'iCCP' && name !== 'sRGB')
      .map(({ name, payload }) => pngRecord(name, payload)),
  ])
}

export function webpRecord(name: string, payload: Buffer): Buffer {
  const record = Buffer.alloc(8 + payload.length + (payload.length % 2))
  record.write(name)
  record.writeUInt32LE(payload.length, 4)
  payload.copy(record, 8)
  return record
}

export function riff(records: Buffer[]): Buffer {
  const bytes = Buffer.concat([Buffer.from('RIFF\0\0\0\0WEBP'), ...records])
  bytes.writeUInt32LE(bytes.length - 8, 4)
  return bytes
}

function jpegFixtureSegments(bytes: Buffer, injectIcc: boolean): Buffer[] {
  const parts: Buffer[] = []
  let offset = 2
  while (bytes[offset] === 0xff && bytes[offset + 1] !== 0xda) {
    const marker = bytes[offset + 1]
    const end = offset + 2 + bytes.readUInt16BE(offset + 2)
    const payload = bytes.subarray(offset + 4, end)
    const nativeExif =
      marker === 0xe1 && payload.subarray(0, 6).equals(Buffer.from('Exif\0\0'))
    const nativeIcc =
      marker === 0xe2 &&
      payload.subarray(0, 12).equals(Buffer.from('ICC_PROFILE\0'))
    if (!nativeExif && !(injectIcc && nativeIcc))
      parts.push(bytes.subarray(offset, end))
    offset = end
  }
  parts.push(bytes.subarray(offset))
  return parts
}

export function metadataImage(
  bytes: Buffer,
  format: 'jpeg' | 'png' | 'webp',
  orientation = 6,
  includeIcc = false,
): Buffer {
  const exif = exifWithGps(orientation)
  const profile = iccFixture()
  if (format === 'jpeg') {
    return Buffer.concat([
      bytes.subarray(0, 2),
      jpegSegment(0xe1, Buffer.concat([Buffer.from('Exif\0\0'), exif])),
      jpegSegment(
        0xe1,
        Buffer.from('http://ns.adobe.com/xmp/extension/\0' + privateText),
      ),
      jpegSegment(0xed, Buffer.from('Photoshop 3.0\0' + privateText)),
      jpegSegment(0xfe, Buffer.from(privateText)),
      ...(includeIcc
        ? [
            jpegSegment(
              0xe2,
              Buffer.concat([Buffer.from('ICC_PROFILE\0\x01\x01'), profile]),
            ),
          ]
        : []),
      ...jpegFixtureSegments(bytes, includeIcc),
    ])
  }
  if (format === 'png') {
    return Buffer.concat([
      bytes.subarray(0, 33),
      pngRecord('eXIf', exif),
      pngRecord('tEXt', Buffer.from('Comment\0' + privateText)),
      ...(includeIcc ? [pngIccRecord(profile)] : []),
      pngRecord('vpAg', Buffer.from(privateText)),
      ...records(bytes, 'png')
        .slice(1)
        .filter(
          ({ name }) =>
            name !== 'eXIf' && !(includeIcc && ['iCCP', 'sRGB'].includes(name)),
        )
        .map(({ name, payload }) => pngRecord(name, payload)),
    ])
  }
  const hasExtended = bytes.subarray(12, 16).toString() === 'VP8X'
  const extended = hasExtended
    ? Buffer.from(bytes.subarray(20, 30))
    : Buffer.alloc(10)
  if (!hasExtended) {
    if (bytes.subarray(12, 16).toString() !== 'VP8 ')
      throw new Error('Expected a VP8 fixture')
    extended.writeUIntLE((bytes.readUInt16LE(26) & 0x3fff) - 1, 4, 3)
    extended.writeUIntLE((bytes.readUInt16LE(28) & 0x3fff) - 1, 7, 3)
  }
  extended[0] = extended[0]! | 0x0c | (includeIcc ? 0x20 : 0)
  return riff([
    webpRecord('VP8X', extended),
    ...(includeIcc ? [webpRecord('ICCP', profile)] : []),
    bytes.subarray(hasExtended ? 30 : 12),
    webpRecord('EXIF', exif),
    webpRecord('XMP ', Buffer.from(privateText)),
    webpRecord('tEST', Buffer.from(privateText)),
  ])
}

export function records(bytes: Buffer, format: 'png' | 'webp') {
  const webp = format === 'webp'
  let offset = webp ? 12 : 8
  const parts: { name: string; payload: Buffer }[] = []
  while (offset < bytes.length) {
    const length = webp
      ? bytes.readUInt32LE(offset + 4)
      : bytes.readUInt32BE(offset)
    const start = offset + (webp ? 0 : 4)
    parts.push({
      name: bytes.subarray(start, start + 4).toString(),
      payload: bytes.subarray(offset + 8, offset + 8 + length),
    })
    offset += 8 + length + (webp ? length % 2 : 4)
  }
  if (offset !== bytes.length) throw new Error('Invalid fixture length')
  return parts
}
