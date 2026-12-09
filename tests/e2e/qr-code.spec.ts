import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'

test('generates, downloads and reads a QR image', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/tools/#/qr-code')
  await page.getByRole('button', { name: 'Generate QR code' }).click()
  await expect(page.getByRole('alert')).toContainText('Enter text')
  await page.getByLabel('Text or URL').fill('https://example.com/한글')
  await page.getByLabel('Image size').selectOption('512')
  await page.getByRole('button', { name: 'Generate QR code' }).click()
  await expect(page.getByAltText('QR code preview')).toBeVisible()
  const pngPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download PNG' }).click()
  const png = await pngPromise
  expect(png.suggestedFilename()).toBe('qr-code.png')
  const buffer = await readFile((await png.path())!)
  expect(buffer.readUInt32BE(16)).toBe(512)
  const svgPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download SVG' }).click()
  const svg = await svgPromise
  expect(await readFile((await svg.path())!, 'utf8')).toContain('<svg')
  await page.getByRole('button', { name: 'Read', exact: true }).click()
  await page
    .getByLabel('Choose an image')
    .setInputFiles({ name: 'qr.png', mimeType: 'image/png', buffer })
  await expect(page.getByLabel('QR content')).toHaveValue(
    'https://example.com/한글',
  )
  await expect(page.getByRole('link', { name: 'Open link' })).toHaveAttribute(
    'rel',
    'noopener noreferrer',
  )
  await page.getByRole('button', { name: 'Copy result' }).click()
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe('https://example.com/한글')
  await page.getByLabel('Choose an image').setInputFiles({
    name: 'bad.png',
    mimeType: 'image/png',
    buffer: Buffer.from('bad'),
  })
  await expect(page.getByRole('alert')).toContainText('could not be read')
  await expect(page.getByLabel('QR content')).toHaveCount(0)
})

test('finds QR code through search and accepts a dropped image', async ({
  page,
}) => {
  await page.goto('/tools/')
  await page.getByRole('searchbox', { name: 'Search tools' }).fill('큐알')
  await page
    .locator('[data-tool-id="qr-code"]')
    .getByRole('button', { name: 'Open' })
    .click()
  await page.getByLabel('Text or URL').fill('drop test')
  await page.getByRole('button', { name: 'Generate QR code' }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download PNG' }).click()
  const buffer = await readFile((await (await download).path())!)
  await page.getByRole('button', { name: 'Read', exact: true }).click()
  const data = await page.evaluateHandle(
    (bytes) => {
      const dt = new DataTransfer()
      dt.items.add(
        new File([new Uint8Array(bytes)], 'qr.png', { type: 'image/png' }),
      )
      return dt
    },
    [...buffer],
  )
  await page
    .locator('qr-code-tool .drop')
    .dispatchEvent('drop', { dataTransfer: data })
  await expect(page.getByLabel('QR content')).toHaveValue('drop test')
  await expect(page.getByRole('link', { name: 'Open link' })).toHaveCount(0)
})

test('reads images pasted in read mode and keeps normal text paste in generate mode', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.setViewportSize({ width: 320, height: 760 })
  await page.goto('/tools/#/qr-code')

  const content = '붙여넣기 QR'
  const input = page.getByLabel('Text or URL')
  const preview = page.getByAltText('QR code preview')
  await page.evaluate((text) => navigator.clipboard.writeText(text), content)
  await input.focus()
  await page.keyboard.press('ControlOrMeta+V')
  await expect(input).toHaveValue(content)
  await page.getByRole('button', { name: 'Generate QR code' }).click()
  await expect(preview).toBeVisible()
  await preview.evaluate(async (image: HTMLImageElement) => {
    const png = await (await fetch(image.src)).blob()
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })])
  })

  await input.focus()
  await page.keyboard.press('ControlOrMeta+V')
  await expect(input).toHaveValue(content)

  await page.getByRole('button', { name: 'Read', exact: true }).click()
  const picker = page.getByLabel('Choose an image')
  await expect(picker).toHaveAccessibleDescription(/paste \(Ctrl\+V or ⌘V\)/)
  await page.keyboard.press('ControlOrMeta+V')
  const result = page.getByLabel('QR content')
  await expect(result).toHaveValue(content)

  await page.evaluate(() => navigator.clipboard.writeText('plain text'))
  await result.focus()
  await page.keyboard.press('ControlOrMeta+V')
  await expect(result).toHaveValue(content)
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('keeps both drafts and downloads the encoded email QR as PNG and SVG', async ({
  page,
}) => {
  await page.goto('/tools/#/qr-code')
  const inputType = page.getByRole('group', { name: 'Input type' })
  const textRadio = inputType.getByRole('radio', { name: 'Text / URL' })
  const emailRadio = inputType.getByRole('radio', { name: 'Email' })
  const text = page.getByLabel('Text or URL')
  const generate = page.getByRole('button', { name: 'Generate QR code' })
  const preview = page.getByAltText('QR code preview')
  const downloadPng = page.getByRole('button', { name: 'Download PNG' })
  const downloadSvg = page.getByRole('button', { name: 'Download SVG' })

  await expect(textRadio).toBeChecked()
  await text.fill('text draft')
  await generate.click()
  await expect(preview).toBeVisible()
  await emailRadio.check()
  await expect(text).toHaveCount(0)
  await expect(preview).toHaveCount(0)
  await expect(downloadPng).toHaveCount(0)
  await expect(downloadSvg).toHaveCount(0)

  const recipient = page.getByLabel('Recipient (required)')
  const subject = page.getByLabel('Subject (optional)')
  const body = page.getByLabel('Body (optional)')
  await recipient.fill('user+qr@example.com')
  await subject.fill('한글 & +')
  await body.fill('첫 줄\n😀 #?%')
  await textRadio.check()
  await expect(text).toHaveValue('text draft')
  await emailRadio.check()
  await expect(recipient).toHaveValue('user+qr@example.com')
  await expect(subject).toHaveValue('한글 & +')
  await expect(body).toHaveValue('첫 줄\n😀 #?%')
  await page.getByLabel('Image size').selectOption('512')
  await generate.click()
  await expect(preview).toBeVisible()

  const pngPromise = page.waitForEvent('download')
  await downloadPng.click()
  const png = await pngPromise
  expect(png.suggestedFilename()).toBe('qr-code.png')
  const buffer = await readFile((await png.path())!)
  const width = buffer.readUInt32BE(16)
  // The QR canvas renderer can floor a scaled dimension by one pixel.
  expect([511, 512]).toContain(width)
  expect(buffer.readUInt32BE(20)).toBe(width)
  const svgPromise = page.waitForEvent('download')
  await downloadSvg.click()
  const svg = await svgPromise
  expect(svg.suggestedFilename()).toBe('qr-code.svg')
  const svgContent = await readFile((await svg.path())!, 'utf8')
  expect(svgContent).toMatch(/^<svg\b/)
  expect(svgContent).toContain('width="512" height="512"')

  await body.fill('x'.repeat(4_000))
  await expect(preview).toHaveCount(0)
  await expect(downloadPng).toHaveCount(0)
  await generate.click()
  await expect(page.getByRole('alert')).toHaveText(
    'The input is too long for a QR code.',
  )
  await expect(downloadSvg).toHaveCount(0)

  await page.getByRole('button', { name: 'Read', exact: true }).click()
  await page
    .getByLabel('Choose an image')
    .setInputFiles({ name: 'qr.png', mimeType: 'image/png', buffer })
  await expect(page.getByLabel('QR content')).toHaveValue(
    'mailto:user%2Bqr@example.com?subject=%ED%95%9C%EA%B8%80%20%26%20%2B' +
      '&body=%EC%B2%AB%20%EC%A4%84%0D%0A%F0%9F%98%80%20%23%3F%25',
  )
  await expect(page.getByRole('link', { name: 'Open link' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Generate', exact: true }).click()
  await expect(textRadio).toBeChecked()
  await expect(text).toHaveValue('')
  await emailRadio.check()
  await expect(recipient).toHaveValue('')
})

test('generates and reads the same QR for Unicode and Punycode domains', async ({
  page,
}) => {
  await page.goto('/tools/#/qr-code')
  const generateMode = page.getByRole('button', {
    name: 'Generate',
    exact: true,
  })
  const email = page.getByRole('radio', { name: 'Email' })
  const recipient = page.getByLabel('Recipient (required)')
  const generate = page.getByRole('button', { name: 'Generate QR code' })
  await email.check()
  await expect(recipient).toHaveAttribute('inputmode', 'email')
  for (const input of ['한글@예시.com', 'user@xn--a.com']) {
    await recipient.fill(input)
    await generate.click()
    await expect(recipient).toBeFocused()
    await expect(recipient).toHaveAccessibleDescription(/valid email address/)
    await expect(page.getByAltText('QR code preview')).toHaveCount(0)
  }

  for (const input of ['user@예시.com', 'user@xn--vv4b11d.com']) {
    await email.check()
    await recipient.fill(input)
    await expect(recipient).toHaveValue(input)
    await generate.click()
    const download = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Download PNG' }).click()
    const buffer = await readFile((await (await download).path())!)
    await page.getByRole('button', { name: 'Read', exact: true }).click()
    await page
      .getByLabel('Choose an image')
      .setInputFiles({ name: 'qr.png', mimeType: 'image/png', buffer })
    await expect(page.getByLabel('QR content')).toHaveValue(
      'mailto:user@xn--vv4b11d.com',
    )
    await generateMode.click()
  }
})

test('shows localized field errors and keeps the email flow keyboard accessible at 320px', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto('/tools/#/qr-code')
  const textRadio = page.getByRole('radio', { name: 'Text / URL' })
  const emailRadio = page.getByRole('radio', { name: 'Email' })
  await textRadio.focus()
  await page.keyboard.press('ArrowRight')
  await expect(emailRadio).toBeChecked()

  const recipient = page.getByLabel('Recipient (required)')
  const subject = page.getByLabel('Subject (optional)')
  const body = page.getByLabel('Body (optional)')
  const size = page.getByLabel('Image size')
  const generate = page.getByRole('button', { name: 'Generate QR code' })
  for (const control of [recipient, subject, body, size, generate]) {
    await page.keyboard.press('Tab')
    await expect(control).toBeFocused()
  }
  await page.keyboard.press('Enter')
  await expect(recipient).toBeFocused()
  await expect(recipient).toHaveAttribute('aria-invalid', 'true')
  await expect(recipient).toHaveAccessibleDescription(
    'Enter a recipient email address.',
  )
  const error = page.locator('qr-code-tool #recipient + p')
  await expect(error).toHaveRole('alert')
  await recipient.fill('invalid')
  await generate.focus()
  await page.keyboard.press('Space')
  await expect(error).toContainText('Enter one valid email address')
  await expect(recipient).toBeFocused()

  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  const language = page.locator('app-header wa-dropdown').first()
  await language.locator('[slot="trigger"]').click()
  await language.locator('wa-dropdown-item[value="ko"]').click()
  await expect(page.getByRole('group', { name: '입력 유형' })).toBeVisible()
  const koreanRecipient = page.getByLabel('받는 사람 (필수)')
  await expect(koreanRecipient).toHaveValue('invalid')
  await expect(koreanRecipient).toHaveAccessibleDescription(/이메일 주소 한 개/)
  await koreanRecipient.fill('user@example.com')
  const koreanSubject = page.getByLabel('제목 (선택)')
  const koreanBody = page.getByLabel('본문 (선택)')
  await koreanSubject.fill('안녕하세요')
  await koreanBody.fill('본문')
  await expect(error).toHaveCount(0)
  const koreanGenerate = page.getByRole('button', { name: 'QR 코드 생성' })
  await koreanGenerate.click()
  const preview = page.getByAltText('QR 코드 미리보기')
  const reset = page.getByRole('button', { name: '초기화' })
  const png = page.getByRole('button', { name: 'PNG 다운로드' })
  const svg = page.getByRole('button', { name: 'SVG 다운로드' })
  let previousBottom = -1
  for (const control of [
    koreanRecipient,
    koreanSubject,
    koreanBody,
    page.getByLabel('이미지 크기'),
    koreanGenerate,
    reset,
    preview,
    png,
    svg,
  ]) {
    await expect(control).toBeVisible()
    const box = (await control.boundingBox())!
    expect(box.y).toBeGreaterThanOrEqual(previousBottom)
    expect(box.x + box.width).toBeLessThanOrEqual(320)
    previousBottom = box.y + box.height
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  )
  await page.emulateMedia({ forcedColors: 'active' })
  await expect(koreanRecipient).toHaveCSS('border-top-style', 'solid')
  await koreanRecipient.focus()
  await page.keyboard.press('Tab')
  await expect(koreanSubject).toHaveCSS('outline-style', 'solid')
  await reset.click()
  await expect(koreanRecipient).toHaveValue('')
  await expect(koreanSubject).toHaveValue('')
  await expect(koreanBody).toHaveValue('')
  await expect(preview).toHaveCount(0)
})
