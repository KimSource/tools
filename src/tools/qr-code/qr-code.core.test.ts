import { describe, expect, it } from 'vitest'
import QRCode from 'qrcode'
import { createMailto, createQr, decodeQr, safeUrl } from './qr-code.core'

describe('email QR content', () => {
  it('requires one recipient and omits blank optional fields', () => {
    expect(createMailto(' ', '', '')).toEqual({ error: 'recipientRequired' })
    expect(createMailto('  user@example.com  ', ' ', '\n\t')).toEqual({
      uri: 'mailto:user@example.com',
    })
    expect(createMailto('user@example.com', 'Hi', '')).toEqual({
      uri: 'mailto:user@example.com?subject=Hi',
    })
    expect(createMailto('user@example.com', '', 'Hi')).toEqual({
      uri: 'mailto:user@example.com?body=Hi',
    })
  })

  it.each(['예시.com', 'xn--vv4b11d.com', '예시。COM'])(
    'normalizes the domain %s to the same ASCII form',
    (domain) => {
      expect(createMailto(`User@${domain}`, '', '')).toEqual({
        uri: 'mailto:User@xn--vv4b11d.com',
      })
    },
  )

  it('keeps numeric domain labels without interpreting them as IP addresses', () => {
    expect(createMailto('user@0177', '', '')).toEqual({
      uri: 'mailto:user@0177',
    })
  })

  it.each([
    'user.example.com',
    'user@',
    'user@@example.com',
    'user..name@example.com',
    'user@example-.com',
    'user@exam_ple.com',
    'user@example..com',
    'user@example.com\n',
    'user @example.com',
    'user@example.com,other@example.com',
    'Name <user@example.com>',
    '한글@example.com',
    '한글@예시.com',
    'user@예시-.com',
    'user@xn----hi5f94f.com',
    'user@예시..com',
    'user@예시\u200d.com',
    'user@ع.１.com',
    'user@xn--a.com',
    'user@xn--8i7caa.com',
    'user@예시.com.invalid/path',
    'user@예시.com.invalid\\path',
    'user@예시.com:443',
    'user@예시%2Ecom',
    'user@example.com?bcc=other@example.com',
    `user@${'예'.repeat(60)}.com`,
    `${'u'.repeat(64)}@${'a'.repeat(63)}.${'b'.repeat(63)}.${'c'.repeat(55)}.예시`,
  ])('rejects an unsupported address (%j)', (address) => {
    expect(createMailto(address, '', '')).toEqual({ error: 'recipientInvalid' })
  })

  it('encodes Unicode and reserved characters without changing the field structure', () => {
    expect(
      createMailto(
        'user+tag#?%@example.com',
        ' 한글 😀 &+#?=% ',
        'x\r\ny\nz\rw',
      ),
    ).toEqual({
      uri:
        'mailto:user%2Btag%23%3F%25@example.com' +
        '?subject=%20%ED%95%9C%EA%B8%80%20%F0%9F%98%80%20%26%2B%23%3F%3D%25%20' +
        '&body=x%0D%0Ay%0D%0Az%0D%0Aw',
    })
    expect(createMailto('user@example.com', '%0A&bcc=x', 'a\t\n\nb\n')).toEqual(
      {
        uri: 'mailto:user@example.com?subject=%250A%26bcc%3Dx&body=a%09%0D%0A%0D%0Ab%0D%0A',
      },
    )
  })

  it('returns a field error for unsupported characters', () => {
    expect(createMailto('user@example.com', 'Hi\r\nBcc: other', '')).toEqual({
      error: 'subjectInvalid',
    })
    expect(createMailto('user@example.com', '\ud800', '')).toEqual({
      error: 'subjectInvalid',
    })
    expect(createMailto('user@example.com', '', 'a\u0000b')).toEqual({
      error: 'bodyInvalid',
    })
    expect(createMailto('user@example.com', '', '\ud800')).toEqual({
      error: 'bodyInvalid',
    })
  })
})

describe('QR core', () => {
  it('rejects empty generation before accessing the canvas', async () => {
    await expect(createQr('', 256)).rejects.toThrow('empty')
  })
  it('decodes Unicode from a QR image and returns null for blank pixels', () => {
    const value = '안녕하세요 🌍 https://example.com'
    const matrix = QRCode.create(value, { errorCorrectionLevel: 'M' }).modules
    const scale = 5,
      margin = 4,
      width = (matrix.size + margin * 2) * scale
    const data = new Uint8ClampedArray(width * width * 4).fill(255)
    for (let y = 0; y < matrix.size; y++)
      for (let x = 0; x < matrix.size; x++) {
        if (!matrix.get(y, x)) continue
        for (let dy = 0; dy < scale; dy++)
          for (let dx = 0; dx < scale; dx++) {
            const i =
              (((y + margin) * scale + dy) * width +
                (x + margin) * scale +
                dx) *
              4
            data[i] = data[i + 1] = data[i + 2] = 0
          }
      }
    expect(decodeQr({ data, width, height: width, colorSpace: 'srgb' })).toBe(
      value,
    )
    expect(
      decodeQr({
        data: new Uint8ClampedArray(100 * 100 * 4).fill(255),
        width: 100,
        height: 100,
        colorSpace: 'srgb',
      }),
    ).toBeNull()
  })
  it('only exposes absolute HTTP(S) links', () => {
    expect(safeUrl('https://example.com/path')).toBe('https://example.com/path')
    for (const input of [
      'javascript:alert(1)',
      'data:text/html,hi',
      '/relative',
      'example.com',
      'mailto:a@example.com',
    ])
      expect(safeUrl(input)).toBeNull()
  })
})
