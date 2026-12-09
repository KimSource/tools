import { describe, expect, it } from 'vitest'
import { deflateSync } from 'node:zlib'
import {
  exifWithGps,
  iccFixture,
  jpegSegment,
  metadataImage,
  pngColorConflict,
  pngRecord,
  privateText,
  records,
  riff,
  webpRecord,
} from '../../../tests/fixtures/image-metadata'
import {
  cleanedFilename,
  inspect,
  metadataChanges,
  rewrite,
} from './cleaner.core'
import { pngChunk } from './png'

const bareJpeg = Buffer.concat([
  Buffer.of(0xff, 0xd8),
  jpegSegment(0xc2, Buffer.of(8, 0, 2, 0, 4, 1, 1, 0x11, 0)),
  jpegSegment(0xda, Buffer.of(1, 1, 0, 0, 0, 0)),
  Buffer.of(0x11, 0xff, 0, 0x22, 0xff, 0xd0, 0x33),
  jpegSegment(0xda, Buffer.of(1, 1, 0, 1, 63, 0)),
  Buffer.of(0x22, 0x33, 0xff, 0xd9),
])
const pngHeader = Buffer.of(137, 80, 78, 71, 13, 10, 26, 10)
const pngImage = Buffer.concat([
  pngHeader,
  pngRecord('IHDR', Buffer.of(0, 0, 0, 4, 0, 0, 0, 2, 8, 6, 0, 0, 0)),
  pngRecord('IDAT', deflateSync(Buffer.alloc(34))),
  pngRecord('IEND', Buffer.alloc(0)),
])
const vp8 = webpRecord('VP8 ', Buffer.of(0, 0, 0, 0x9d, 1, 0x2a, 4, 0, 2, 0, 0))
const webpImage = riff([vp8])

const stripped = { direction: 'strip', keepIcc: false } as const
const retained = { direction: 'keep', keepIcc: true } as const

describe('image metadata cleanup', () => {
  it('removes metadata between JPEG scans without copying the JFIF thumbnail or changing compressed scans', () => {
    const jfif = jpegSegment(
      0xe0,
      Buffer.concat([
        Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\x01\x01'),
        Buffer.of(0x33, 0x44, 0x55),
      ]),
    )
    const metadata = metadataImage(bareJpeg, 'jpeg', 6, true)
    const gap = metadata.indexOf(Buffer.of(0x33, 0xff, 0xda)) + 1
    const bytes = Buffer.concat([
      metadata.subarray(0, 2),
      jfif,
      metadata.subarray(2, gap),
      jpegSegment(0xe3, Buffer.from(privateText)),
      metadata.subarray(gap),
    ])
    const original = Buffer.from(bytes)
    const parsed = inspect(bytes)
    const output = Buffer.from(rewrite(parsed, stripped))
    const expectedJfif = jpegSegment(
      0xe0,
      Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0'),
    )
    expect(output).toEqual(
      Buffer.concat([
        bareJpeg.subarray(0, 2),
        expectedJfif,
        bareJpeg.subarray(2),
      ]),
    )
    expect(bytes).toEqual(original)
    expect(metadataChanges(parsed, inspect(output))).toEqual({
      removed: expect.arrayContaining([
        'exif',
        'orientation',
        'thumbnail',
        'icc',
        'iptc',
        'xmp',
        'comment',
        'other',
      ]),
      kept: [],
    })
  })

  it.each([
    ['jpeg', bareJpeg],
    ['png', pngImage],
    ['webp', webpImage],
  ] as const)(
    'keeps only the orientation and ICC for %s, and strips both on request',
    (format, bare) => {
      const bytes = metadataImage(bare, format, 7, true)
      const source = inspect(bytes)
      const kept = Buffer.from(rewrite(source, retained))
      const parsed = inspect(kept)
      expect(parsed.orientation).toBe(7)
      expect(parsed.otherExif).toBe(false)
      expect(parsed.container.exif[0]).toHaveLength(26)
      expect(metadataChanges(source, parsed).kept).toEqual([
        'orientation',
        'icc',
      ])
      expect(
        parsed.container.parts
          .filter((part) => part.metadata)
          .map((part) => part.metadata)
          .sort(),
      ).toEqual(['exif', 'icc'])
      if (format === 'png') {
        const chunks = records(kept, format)
        expect(chunks.map((chunk) => chunk.name)).toEqual([
          'IHDR',
          'eXIf',
          'iCCP',
          'IDAT',
          'IEND',
        ])
        expect(chunks[3]!.payload).toEqual(records(bare, format)[1]!.payload)
      }
      if (format === 'webp') {
        const chunks = records(kept, format)
        expect(chunks.map((chunk) => chunk.name)).toEqual([
          'VP8X',
          'ICCP',
          'VP8 ',
          'EXIF',
        ])
        expect(chunks[0]!.payload[0]).toBe(0x28)
        expect(chunks[1]!.payload).toEqual(iccFixture())
        expect(kept.readUInt32LE(4)).toBe(kept.length - 8)
      }
      expect(Buffer.from(rewrite(source, stripped))).toEqual(bare)
    },
  )

  it('reads big-endian EXIF and removes rather than re-emits an identity orientation', () => {
    const withExif = (value: number) =>
      Buffer.concat([
        pngImage.subarray(0, 33),
        pngRecord('eXIf', exifWithGps(value, false)),
        pngImage.subarray(33),
      ])
    expect(inspect(withExif(4)).orientation).toBe(4)
    const identity = inspect(withExif(1))
    expect(Buffer.from(rewrite(identity, retained))).toEqual(pngImage)
  })

  it('can discard bounded damaged EXIF or ICC but refuses to keep them', () => {
    const malformed = Buffer.concat([
      bareJpeg.subarray(0, 2),
      jpegSegment(0xe1, Buffer.from('Exif\0\0broken')),
      jpegSegment(0xe2, Buffer.from('ICC_PROFILE\0\x02\x02broken')),
      bareJpeg.subarray(2),
    ])
    const source = inspect(malformed)
    expect(() => rewrite(source, retained)).toThrow('orientation')
    expect(() => rewrite(source, { ...retained, direction: 'strip' })).toThrow(
      'icc',
    )
    expect(Buffer.from(rewrite(source, stripped))).toEqual(bareJpeg)
  })

  it('removes all bytes after the parsed JPEG EOI and preserves the scans', () => {
    const fakeEoi = Buffer.of(0xff, 0xd9)
    const input = Buffer.concat([
      bareJpeg.subarray(0, 2),
      jpegSegment(0xe3, fakeEoi),
      bareJpeg.subarray(2),
      Buffer.from(privateText),
      fakeEoi,
      bareJpeg,
    ])
    const source = inspect(input)
    const output = Buffer.from(rewrite(source, retained))
    expect(output).toEqual(bareJpeg)
    expect(metadataChanges(source, inspect(output)).removed).toEqual([
      'other',
      'trailing',
    ])
  })

  it('rejects a truncated JPEG with EOI-like bytes in an APP segment or stuffed scan data', () => {
    const apparentEoi = jpegSegment(0xe3, Buffer.of(0xff, 0xd9))
    const noEoi = Buffer.concat([
      bareJpeg.subarray(0, 2),
      apparentEoi,
      bareJpeg.subarray(2, -2),
      Buffer.of(0xff, 0x00, 0xd9),
    ])
    expect(() => inspect(noEoi)).toThrow('imageInvalid')
    expect(() =>
      inspect(
        Buffer.concat([
          bareJpeg.subarray(0, 2),
          Buffer.of(0xff, 0xe3, 0x00, 0x30, 0xff, 0xd9),
        ]),
      ),
    ).toThrow('imageInvalid')
  })

  it.each([
    ['iCCP before sRGB', false],
    ['sRGB before iCCP', true],
  ] as const)(
    'handles a PNG color profile conflict with %s',
    (_order, srgbFirst) => {
      const source = inspect(pngColorConflict(pngImage, srgbFirst))
      expect(() => rewrite(source, retained)).toThrow('iccConflict')
      const output = Buffer.from(
        rewrite(source, { ...retained, keepIcc: false }),
      )
      const expected = Buffer.concat([
        pngImage.subarray(0, 33),
        pngRecord('sRGB', Buffer.of(1)),
        pngImage.subarray(33),
      ])
      expect(output).toEqual(expected)
      expect(metadataChanges(source, inspect(output)).removed).toEqual(['icc'])
    },
  )

  it('keeps rejecting a malformed PNG sRGB chunk even when the ICC profile can be removed', () => {
    const input = pngColorConflict(pngImage, true)
    expect(() =>
      inspect(
        Buffer.concat([
          input.subarray(0, 33),
          pngRecord('sRGB', Buffer.of(4)),
          input.subarray(46),
        ]),
      ),
    ).toThrow('imageInvalid')
  })

  it('rejects duplicate orientation, invalid bounds, unknown critical chunks and PNG/WebP trailing data', () => {
    const record = pngRecord('eXIf', exifWithGps(6))
    const duplicate = Buffer.concat([
      pngImage.subarray(0, 33),
      record,
      record,
      pngImage.subarray(33),
    ])
    expect(() => rewrite(inspect(duplicate), retained)).toThrow('orientation')
    const invalidCrc = Buffer.from(pngImage)
    invalidCrc[29] = invalidCrc[29]! ^ 0x1
    expect(() => inspect(invalidCrc)).toThrow('imageInvalid')
    expect(() =>
      inspect(
        Buffer.concat([
          pngImage.subarray(0, 33),
          pngRecord('ABCD', Buffer.alloc(1)),
          pngImage.subarray(33),
        ]),
      ),
    ).toThrow('imageInvalid')
    for (const bytes of [bareJpeg, pngImage, webpImage]) {
      expect(() => inspect(bytes.subarray(0, -1))).toThrow('imageInvalid')
    }
    for (const bytes of [pngImage, webpImage]) {
      expect(() => inspect(Buffer.concat([bytes, Buffer.of(1)]))).toThrow(
        'imageInvalid',
      )
    }
  })

  it('rejects APNG and animated WebP before producing a still', () => {
    expect(() =>
      inspect(
        Buffer.concat([
          pngImage.subarray(0, 33),
          pngRecord('acTL', Buffer.of(0, 0, 0, 1, 0, 0, 0, 0)),
          pngImage.subarray(33),
        ]),
      ),
    ).toThrow('animation')
    expect(() =>
      inspect(
        riff([
          webpRecord('VP8X', Buffer.of(2, 0, 0, 0, 3, 0, 0, 1, 0, 0)),
          vp8,
        ]),
      ),
    ).toThrow('animation')
  })

  it.each([
    ['MPF', jpegSegment(0xe2, Buffer.from('MPF\0'))],
    [
      'ISO gain map',
      jpegSegment(0xe2, Buffer.from('urn:iso:std:iso:ts:21496:-1\0')),
    ],
    [
      'XMP gain map',
      jpegSegment(
        0xe1,
        Buffer.from(
          'http://ns.adobe.com/xap/1.0/\0<rdf:Description xmlns:hdrgm="http://ns.adobe.com/hdr-gain-map/1.0/" hdrgm:Version="1.0" />',
        ),
      ),
    ],
  ] as const)(
    'rejects JPEG with %s metadata even when the base image has a valid EOI',
    (_kind, segment) => {
      expect(() =>
        inspect(
          Buffer.concat([
            bareJpeg.subarray(0, 2),
            segment,
            bareJpeg.subarray(2),
            bareJpeg,
          ]),
        ),
      ).toThrow('advancedImage')
    },
  )

  it('retains WebP alpha bytes and writes the animation-free feature flags', () => {
    const extended = webpRecord(
      'VP8X',
      Buffer.of(0x10, 0, 0, 0, 3, 0, 0, 1, 0, 0),
    )
    const alpha = webpRecord('ALPH', Buffer.of(0, 255, 0, 255, 0))
    const input = riff([
      extended,
      alpha,
      vp8,
      webpRecord('priv', Buffer.from(privateText)),
    ])
    expect(Buffer.from(rewrite(inspect(input), stripped))).toEqual(
      riff([extended, alpha, vp8]),
    )
  })

  it('keeps HDR and 16-bit PNG in the rewriting path and generates valid new chunk CRCs', () => {
    expect(Buffer.from(pngChunk('eXIf', exifWithGps(2)))).toEqual(
      pngRecord('eXIf', exifWithGps(2)),
    )
    const hdr = Buffer.concat([
      pngImage.subarray(0, 33),
      pngRecord('cICP', Buffer.of(9, 16, 0, 1)),
      pngImage.subarray(33),
    ])
    expect(inspect(hdr).container.canRotate).toBe(false)
    const sixteen = Buffer.concat([
      pngHeader,
      pngRecord('IHDR', Buffer.of(0, 0, 0, 4, 0, 0, 0, 2, 16, 6, 0, 0, 0)),
      pngImage.subarray(33),
    ])
    expect(inspect(sixteen).container.canRotate).toBe(false)
    expect(Buffer.from(rewrite(inspect(hdr), stripped))).toEqual(hdr)
    expect(cleanedFilename('사진.png', 'jpeg')).toBe('사진-cleaned.jpg')
  })
})
