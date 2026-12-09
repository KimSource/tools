import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { imageFile } from './image-fixtures'
import {
  metadataImage,
  pngColorConflict,
  privateText,
  records,
  webpFixture,
} from '../fixtures/image-metadata'

const route = '/tools/#/image-metadata-cleaner'
const clean = (page: Page) =>
  page.getByRole('button', { name: 'Clean metadata' })
const preview = (page: Page) => page.getByAltText('Result image preview')
const picker = (page: Page) =>
  page.locator('image-metadata-cleaner-tool input[type=file]')
const webpInput = {
  name: 'source.webp',
  mimeType: 'image/webp',
  buffer: webpFixture,
}

async function downloadResult(page: Page, filename: string) {
  const waiting = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download cleaned file' }).click()
  const download = await waiting
  expect(download.suggestedFilename()).toBe(filename)
  const bytes = await readFile((await download.path())!)
  const previewBytes = await preview(page).evaluate(async (image) => {
    const response = await fetch((image as HTMLImageElement).src)
    return [...new Uint8Array(await response.arrayBuffer())]
  })
  expect(bytes).toEqual(Buffer.from(previewBytes))
  return bytes
}

async function samplePixels(page: Page, bytes: Buffer, format: string) {
  return page.evaluate(
    async ({ bytes, format }) => {
      const blob = new Blob([new Uint8Array(bytes)], {
        type: `image/${format}`,
      })
      const bitmap = await createImageBitmap(blob)
      const { width, height } = bitmap
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const context = canvas.getContext('2d')!
      context.drawImage(bitmap, 0, 0)
      bitmap.close()
      const samples = [
        [3, 3],
        [width - 4, 3],
        [3, height - 4],
        [width - 4, height - 4],
      ].map(([x, y]) => [...context.getImageData(x!, y!, 1, 1).data])
      return { size: [width, height], samples }
    },
    { bytes: [...bytes], format },
  )
}

for (const format of ['jpeg', 'png', 'webp'] as const) {
  test(`cleans ${format} metadata and preserves the compressed image without pixel correction`, async ({
    page,
  }) => {
    await page.goto(route)
    await expect(clean(page)).toBeDisabled()
    await expect(
      page.getByText('The cleaned image will appear here.'),
    ).toBeVisible()
    const image = format === 'webp' ? webpInput : await imageFile(page, format)
    const input = {
      ...image,
      name: 'holiday.bin',
      mimeType: 'application/octet-stream',
      buffer: metadataImage(image.buffer, format),
    }
    const choosing = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: 'Choose an image' }).click()
    await (await choosing).setFiles(input)
    await expect(page.getByLabel('Keep orientation tag only')).toBeChecked()
    await expect(page.getByLabel('Keep ICC color profile')).toBeChecked()
    await expect(page.getByText('holiday.bin')).toBeVisible()
    const extension = format === 'jpeg' ? 'jpg' : format
    await clean(page).click()
    await expect(preview(page)).toBeVisible()
    await expect(
      page.getByText('Cleaned without re-encoding the image data.'),
    ).toBeVisible()
    await expect(page.locator('dd').last()).toContainText(
      'EXIF orientation tag',
    )
    const retained = await downloadResult(page, `holiday-cleaned.${extension}`)
    expect(retained.includes(Buffer.from(privateText))).toBe(false)
    if (format === 'jpeg')
      expect(retained.includes(Buffer.from('Exif\0\0'))).toBe(true)
    else
      expect(records(retained, format).map((part) => part.name)).toContain(
        format === 'png' ? 'eXIf' : 'EXIF',
      )
    if (format === 'jpeg')
      expect((await samplePixels(page, retained, format)).size).toEqual([
        40, 60,
      ])

    await page.getByLabel('Remove orientation · no correction').check()
    await expect(
      page.getByText('Without the tag, the image may look rotated or flipped.'),
    ).toBeVisible()
    await expect(
      page.getByRole('button', { name: 'Download cleaned file' }),
    ).toHaveCount(0)
    await clean(page).click()
    const stripped = await downloadResult(page, `holiday-cleaned.${extension}`)
    expect(stripped.includes(Buffer.from(privateText))).toBe(false)
    if (format === 'jpeg') {
      expect(stripped.includes(Buffer.from('Exif\0\0'))).toBe(false)
      const sos = Buffer.of(255, 218)
      expect(stripped.subarray(stripped.indexOf(sos))).toEqual(
        image.buffer.subarray(image.buffer.indexOf(sos)),
      )
    } else {
      const names = format === 'png' ? ['IDAT'] : ['VP8 ', 'VP8L', 'ALPH']
      const payloads = (bytes: Buffer) =>
        records(bytes, format).filter(({ name }) => names.includes(name))
      expect(payloads(stripped)).toEqual(payloads(image.buffer))
      expect(
        records(stripped, format).some((part) =>
          ['EXIF', 'XMP ', 'eXIf', 'tEXt', 'vpAg', 'tEST'].includes(part.name),
        ),
      ).toBe(false)
    }
    expect(await samplePixels(page, stripped, format)).toEqual(
      await samplePixels(page, image.buffer, format),
    )
  })
}

test('corrects all eight orientations with the expected corner positions and removes EXIF', async ({
  page,
}) => {
  await page.goto(route)
  const bare = Buffer.from(
    await page.evaluate(async () => {
      const canvas = document.createElement('canvas')
      canvas.width = 48
      canvas.height = 32
      const context = canvas.getContext('2d')!
      for (const [index, color] of [
        'red',
        'lime',
        'blue',
        'rgba(255, 255, 255, 0.5)',
      ].entries()) {
        context.fillStyle = color
        context.fillRect((index % 2) * 24, Math.floor(index / 2) * 16, 24, 16)
      }
      const blob = await new Promise<Blob>((resolve) =>
        canvas.toBlob((data) => resolve(data!), 'image/png'),
      )
      return [...new Uint8Array(await blob.arrayBuffer())]
    }),
  )
  const original = await samplePixels(page, bare, 'png')
  const expectedCorners = [
    [0, 1, 2, 3],
    [1, 0, 3, 2],
    [3, 2, 1, 0],
    [2, 3, 0, 1],
    [0, 2, 1, 3],
    [2, 0, 3, 1],
    [3, 1, 2, 0],
    [1, 3, 0, 2],
  ]
  for (const [index, corners] of expectedCorners.entries()) {
    await picker(page).setInputFiles({
      name: `orient-${index + 1}.png`,
      mimeType: 'image/png',
      buffer: metadataImage(bare, 'png', index + 1),
    })
    await expect(
      page.getByText(`orient-${index + 1}.png`, { exact: true }),
    ).toBeVisible()
    await page.getByLabel('Remove orientation · correct pixels').check()
    await clean(page).click()
    const bytes = await downloadResult(page, `orient-${index + 1}-cleaned.png`)
    expect(records(bytes, 'png').map((part) => part.name)).not.toContain('eXIf')
    const result = await samplePixels(page, bytes, 'png')
    expect(result.size).toEqual(index < 4 ? [48, 32] : [32, 48])
    expect(result.samples).toEqual(
      corners.map((corner) => original.samples[corner]),
    )
    if (index === 0)
      await expect(
        page.getByText('Cleaned without re-encoding the image data.'),
      ).toBeVisible()
    else
      await expect(
        page.getByText('Pixel orientation corrected and image re-encoded.'),
      ).toBeVisible()
  }
})

for (const format of ['jpeg', 'webp'] as const) {
  test(`corrects ${format} in the same format and strips the encoder output`, async ({
    page,
  }) => {
    await page.goto(route)
    const image = format === 'webp' ? webpInput : await imageFile(page, format)
    const encoder = await imageFile(page, format)
    await picker(page).setInputFiles({
      ...image,
      buffer: metadataImage(image.buffer, format),
    })
    await page.getByLabel('Remove orientation · correct pixels').check()
    await expect(
      page.getByText(/Re-encoding can change image quality/),
    ).toBeVisible()
    await clean(page).click()
    if (
      format === 'webp' &&
      encoder.buffer.subarray(8, 12).toString() !== 'WEBP'
    ) {
      await expect(page.getByRole('alert')).toContainText(
        'cannot re-encode the image in the original format',
      )
      await expect(
        page.getByRole('button', { name: 'Download cleaned file' }),
      ).toHaveCount(0)
      return
    }
    const bytes = await downloadResult(
      page,
      `source-cleaned.${format === 'jpeg' ? 'jpg' : 'webp'}`,
    )
    if (format === 'jpeg') {
      expect(bytes.subarray(0, 2)).toEqual(Buffer.of(255, 216))
      expect(bytes.includes(Buffer.from('Exif\0\0'))).toBe(false)
    } else {
      expect(bytes.subarray(8, 12).toString()).toBe('WEBP')
      expect(records(bytes, format).map((part) => part.name)).not.toContain(
        'EXIF',
      )
    }
    const output = await samplePixels(page, bytes, format)
    const original = await samplePixels(page, image.buffer, format)
    expect(output.size).toEqual([40, 60])
    output.samples.forEach((sample, i) => {
      const reference = original.samples[[2, 0, 3, 1][i]!]!
      sample.forEach((channel, j) =>
        expect(Math.abs(channel - reference[j]!)).toBeLessThanOrEqual(20),
      )
    })
  })
}

test('blocks a silent encoder fallback and still allows cleanup without re-encoding', async ({
  page,
}) => {
  await page.goto(route)
  const input = webpInput
  await picker(page).setInputFiles({
    ...input,
    buffer: metadataImage(input.buffer, 'webp'),
  })
  await page.evaluate(() => {
    const encode = HTMLCanvasElement.prototype.toBlob
    HTMLCanvasElement.prototype.toBlob = function (callback) {
      encode.call(this, callback, 'image/png')
    }
  })
  await page.getByLabel('Remove orientation · correct pixels').check()
  await clean(page).click()
  await expect(page.getByRole('alert')).toContainText(
    'cannot re-encode the image in the original format',
  )
  await expect(
    page.getByRole('button', { name: 'Download cleaned file' }),
  ).toHaveCount(0)
  await page.getByLabel('Remove orientation · no correction').check()
  await clean(page).click()
  const bytes = await downloadResult(page, 'source-cleaned.webp')
  expect(bytes.subarray(8, 12).toString()).toBe('WEBP')
})

test('removes a JPEG motion photo payload and downloads the unchanged still scan', async ({
  page,
}) => {
  await page.goto(route)
  const jpeg = await imageFile(page, 'jpeg')
  const tail = Buffer.concat([
    Buffer.from('\0\0\0\x18ftypmp42' + privateText),
    Buffer.of(0xff, 0xd9),
  ])
  await picker(page).setInputFiles({
    ...jpeg,
    name: 'motion.jpg',
    buffer: Buffer.concat([jpeg.buffer, tail]),
  })
  await expect(
    page.getByText(
      'The result contains only the still image. Any video from a motion photo stays in the original file.',
    ),
  ).toBeVisible()
  await clean(page).click()
  await expect(page.locator('dd').first()).toContainText(
    'Data after the end of the JPEG image',
  )
  const output = await downloadResult(page, 'motion-cleaned.jpg')
  const scan = Buffer.of(0xff, 0xda)
  expect(output.subarray(output.indexOf(scan))).toEqual(
    jpeg.buffer.subarray(jpeg.buffer.indexOf(scan)),
  )
  expect(output.includes(tail)).toBe(false)
})

for (const srgbFirst of [false, true]) {
  test(`preserves PNG sRGB and pixels when resolving a conflict with ${srgbFirst ? 'sRGB' : 'iCCP'} first`, async ({
    page,
  }) => {
    await page.goto(route)
    const png = await imageFile(page)
    const input = pngColorConflict(png.buffer, srgbFirst)
    await picker(page).setInputFiles({ ...png, buffer: input })
    const keepIcc = page.getByLabel('Keep ICC color profile')
    await expect(keepIcc).toBeChecked()
    await expect(keepIcc).toHaveAccessibleDescription(
      /conflicting iCCP and sRGB/,
    )
    await clean(page).click()
    const alert = page.getByRole('alert')
    await expect(alert).toContainText('Clear “Keep ICC color profile”')
    await expect(preview(page)).toHaveCount(0)
    await expect(
      page.getByRole('button', { name: 'Download cleaned file' }),
    ).toHaveCount(0)
    await keepIcc.uncheck()
    await clean(page).click()
    const output = await downloadResult(page, 'source-cleaned.png')
    const colorAndImage = (bytes: Buffer) =>
      records(bytes, 'png').filter(
        ({ name }) => name === 'sRGB' || name === 'IDAT',
      )
    expect(colorAndImage(output)).toEqual(colorAndImage(input))
    expect(records(output, 'png').some(({ name }) => name === 'iCCP')).toBe(
      false,
    )
    await expect(page.locator('dd').first()).toContainText('ICC color profile')
  })
}

test('clears the old result when a replacement fails and keeps the current selection and settings', async ({
  page,
}) => {
  await page.goto(route)
  const image = await imageFile(page)
  await picker(page).setInputFiles({ ...image, name: 'original.png' })
  const direction = page.getByLabel('Remove orientation · no correction')
  const keepIcc = page.getByLabel('Keep ICC color profile')
  await direction.check()
  await keepIcc.uncheck()
  await clean(page).click()
  await expect(preview(page)).toBeVisible()
  const oldPreview = await preview(page).getAttribute('src')
  await expect(
    page.getByRole('button', { name: 'Download cleaned file' }),
  ).toBeVisible()

  await picker(page).setInputFiles({
    ...image,
    name: 'damaged.png',
    buffer: image.buffer.subarray(0, -6),
  })
  await expect(page.getByRole('alert')).toContainText(
    'Could not open the new file. The current selection is “original.png”.',
  )
  await expect(page.getByText('original.png', { exact: true })).toBeVisible()
  await expect(direction).toBeChecked()
  await expect(keepIcc).not.toBeChecked()
  await expect(preview(page)).toHaveCount(0)
  await expect(
    page.getByRole('button', { name: 'Download cleaned file' }),
  ).toHaveCount(0)
  expect(
    await page.evaluate(async (url) => {
      try {
        await fetch(url!)
        return false
      } catch {
        return true
      }
    }, oldPreview),
  ).toBe(true)

  await clean(page).click()
  await downloadResult(page, 'original-cleaned.png')
})

test('keeps or removes the PNG ICC profile and reports the actual choice', async ({
  page,
}) => {
  await page.goto(route)
  const image = await imageFile(page)
  const input = metadataImage(image.buffer, 'png', 1, true)
  await picker(page).setInputFiles({ ...image, buffer: input })
  await clean(page).click()
  const kept = await downloadResult(page, 'source-cleaned.png')
  expect(records(kept, 'png').find((part) => part.name === 'iCCP')).toEqual(
    records(input, 'png').find((part) => part.name === 'iCCP'),
  )
  await expect(page.locator('dd').last()).toHaveText('ICC color profile')
  await page.getByLabel('Keep ICC color profile').uncheck()
  await expect(
    page.getByText('Removing the color profile may change how colors appear.'),
  ).toBeVisible()
  await clean(page).click()
  const stripped = await downloadResult(page, 'source-cleaned.png')
  expect(records(stripped, 'png').map((part) => part.name)).not.toContain(
    'iCCP',
  )
  await expect(page.locator('dd').first()).toContainText('ICC color profile')
  await expect(page.locator('dd').last()).toHaveText('None')
})

test('supports drop and keyboard on a dark Korean mobile layout and rejects damaged input', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 820 })
  await page.addInitScript(() => {
    localStorage.setItem('local-tools:locale', 'ko')
    localStorage.setItem('local-tools:theme', 'dark')
  })
  await page.goto('/tools/')
  await page.getByRole('searchbox', { name: '도구 검색' }).fill('exif 정리')
  const card = page.locator('[data-tool-id="image-metadata-cleaner"]')
  await expect(
    card.getByRole('heading', { name: '이미지 메타데이터 클리너' }),
  ).toBeVisible()
  await card.getByRole('button', { name: '열기' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  const image = await imageFile(page)
  const data = await page.evaluateHandle(
    ({ name, mimeType, bytes }) => {
      const transfer = new DataTransfer()
      transfer.items.add(
        new File([new Uint8Array(bytes)], name, { type: mimeType }),
      )
      return transfer
    },
    { name: image.name, mimeType: image.mimeType, bytes: [...image.buffer] },
  )
  await page.locator('.drop').dispatchEvent('drop', { dataTransfer: data })
  await data.dispose()
  await expect(page.getByLabel('방향 태그만 유지')).toBeChecked()
  await page.getByLabel('방향 태그만 유지').focus()
  await page.keyboard.press('ArrowDown')
  await expect(page.getByLabel('방향 제거 · 보정 없음')).toBeChecked()
  const start = page.getByRole('button', {
    name: '메타데이터 정리',
    exact: true,
  })
  await start.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByAltText('결과 이미지 미리보기')).toBeVisible()
  expect(
    (await page.locator('image-metadata-cleaner-tool .input').boundingBox())!.y,
  ).toBeLessThan(
    (await page.locator('image-metadata-cleaner-tool .result').boundingBox())!
      .y,
  )
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  )

  await picker(page).setInputFiles({
    ...image,
    name: 'damaged.png',
    buffer: image.buffer.subarray(0, -6),
  })
  await expect(page.getByRole('alert')).toContainText(
    `새 파일을 열 수 없습니다. 현재 선택된 파일은 “${image.name}”입니다.`,
  )
  await expect(page.getByText(image.name, { exact: true })).toBeVisible()
  await expect(page.getByAltText('결과 이미지 미리보기')).toHaveCount(0)
  await expect(
    page.getByRole('button', { name: '정리한 파일 다운로드' }),
  ).toHaveCount(0)
  await page.setViewportSize({ width: 1280, height: 900 })
  const input = (await page
    .locator('image-metadata-cleaner-tool .input')
    .boundingBox())!
  const result = (await page
    .locator('image-metadata-cleaner-tool .result')
    .boundingBox())!
  expect(input.y).toBe(result.y)
  expect(input.x + input.width).toBeLessThan(result.x)
})
