import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { imageFile } from './image-fixtures'
import { metadataImage, records } from '../fixtures/image-metadata'

test('cleans and downloads an image on the first offline visit to the metadata cleaner', async ({
  page,
  context,
}) => {
  const onlineToolRequests: string[] = []
  page.on('request', (request) => {
    if (
      request.resourceType() === 'script' &&
      request.url().includes('/assets/image-metadata-cleaner-')
    )
      onlineToolRequests.push(request.url())
  })
  await page.goto('/tools/')
  const card = page.locator('[data-tool-id="image-metadata-cleaner"]')
  await expect(
    card.getByLabel('Available offline', { exact: true }),
  ).toBeVisible()
  expect(onlineToolRequests).toEqual([])
  const input = await imageFile(page)
  await context.setOffline(true)
  await page.reload()
  await page.getByRole('searchbox', { name: 'Search tools' }).fill('EXIF')
  await card.getByRole('button', { name: 'Open' }).click()
  await expect(
    page.getByRole('heading', { name: 'Image Metadata Cleaner' }),
  ).toBeVisible()
  await page.reload()
  await page
    .locator('image-metadata-cleaner-tool input[type=file]')
    .setInputFiles({
      ...input,
      buffer: metadataImage(input.buffer, 'png'),
    })
  await page.getByLabel('Remove orientation · no correction').check()
  await page.getByRole('button', { name: 'Clean metadata' }).click()
  await expect(page.getByAltText('Result image preview')).toBeVisible()
  const downloaded = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download cleaned file' }).click()
  const download = await downloaded
  expect(download.suggestedFilename()).toBe('source-cleaned.png')
  const bytes = await readFile((await download.path())!)
  const chunks = records(bytes, 'png')
  for (const name of ['eXIf', 'tEXt', 'vpAg']) {
    expect(chunks.map((chunk) => chunk.name)).not.toContain(name)
  }
  expect(chunks.filter((chunk) => chunk.name === 'IDAT')).toEqual(
    records(input.buffer, 'png').filter((chunk) => chunk.name === 'IDAT'),
  )
})

test('loads the manifest and works offline after the service worker is ready', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], {
    origin: 'http://127.0.0.1:3001',
  })
  await page.goto('/tools/')
  await expect(
    page.getByRole('heading', { name: 'Small tools for your work' }),
  ).toBeVisible()

  const manifestResponse = await page.request.get('/tools/manifest.webmanifest')
  expect(manifestResponse.ok()).toBe(true)
  expect(manifestResponse.headers()['content-type']).toContain('manifest+json')

  await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready
    if (!registration.active) throw new Error('Service Worker is not active')
  })
  await page.reload()
  await expect(page.locator('app-header').locator('.preparation')).toHaveText(
    'Offline ready',
  )
  const jsonToolCard = page.locator('[data-tool-id="json-formatter"]')
  await expect(
    jsonToolCard.getByLabel('Available offline', { exact: true }),
  ).toBeVisible()
  await expect
    .poll(() =>
      page.evaluate(() => Boolean(navigator.serviceWorker.controller)),
    )
    .toBe(true)

  await page.goto('/tools/#/json-formatter')
  await expect(page.getByLabel('Input JSON')).toBeVisible()
  await context.setOffline(true)

  await page.reload()
  await expect(page.getByLabel('Input JSON')).toBeVisible()
  await page.getByLabel('Input JSON').fill('{"offline":true}')
  await page.getByRole('button', { name: 'Format' }).click()
  await expect(page.getByLabel('Output')).toHaveValue(`{
  "offline": true
}`)

  await page.getByRole('button', { name: 'Copy result' }).click()
  await expect.poll(() =>
    page.evaluate(() =>
      navigator.clipboard
        .readText()
        .then((text) => text.replaceAll('\r\n', '\n')),
    ),
  ).toBe(`{
  "offline": true
}`)

  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download' }).click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toBe('formatted.json')
  const downloadPath = await download.path()
  expect(downloadPath).not.toBeNull()
  await expect(readFile(downloadPath!, 'utf8')).resolves.toBe(`{
  "offline": true
}`)
})

test('shows header icons and changes settings while offline', async ({
  page,
  context,
}) => {
  await context.route('https://ka-f.fontawesome.com/**', (route) =>
    route.abort(),
  )
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/tools/')
  await expect(
    page
      .locator('[data-tool-id="json-formatter"]')
      .getByLabel('Available offline', { exact: true }),
  ).toBeVisible()
  await context.setOffline(true)
  await page.reload()

  const header = page.locator('app-header')
  const triggerIcon = (name: string) =>
    header.locator(`wa-button[aria-label="${name}"] wa-icon svg path`)
  await expect(triggerIcon('Language')).toBeVisible()
  const themeIcon = triggerIcon('Theme')
  await expect(themeIcon).toBeVisible()
  const sunPath = await themeIcon.getAttribute('d')

  // The moon icon is first rendered after the browser goes offline.
  await header.getByRole('button', { name: 'Theme' }).click()
  const darkItem = header.getByRole('menuitem', { name: 'Dark' })
  await darkItem.click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(themeIcon).not.toHaveAttribute('d', sunPath!)
  await expect(themeIcon).toBeVisible()
  await expect
    .poll(() =>
      themeIcon.evaluate((path) => {
        const { color, fill } = getComputedStyle(path)
        return fill === color
      }),
    )
    .toBe(true)

  await header.getByRole('button', { name: 'Theme' }).click()
  await expect(darkItem.locator('wa-icon svg path')).toBeVisible()
  await page.keyboard.press('Escape')

  await header.getByRole('button', { name: 'Language' }).click()
  const koreanItem = header.getByRole('menuitem', { name: '한국어' })
  await koreanItem.click()
  await expect(page.locator('html')).toHaveAttribute('lang', 'ko')
  await header.getByRole('button', { name: '언어' }).click()
  await expect(koreanItem.locator('wa-icon svg path')).toBeVisible()
})

test('keeps offline badges when other scripts and styles are injected', async ({
  page,
  context,
}) => {
  await page.goto('/tools/')
  const cards = page.locator('.tool-card')
  await expect(
    cards.first().getByLabel('Available offline', { exact: true }),
  ).toBeVisible()
  const toolCount = await cards.count()

  await page.addInitScript(() => {
    const observer = new MutationObserver(() => {
      if (!document.head) return
      observer.disconnect()

      const script = document.createElement('script')
      script.src = 'data:text/javascript,void%200'
      const stylesheet = document.createElement('link')
      stylesheet.rel = 'stylesheet'
      stylesheet.href = '/tools/injected.css'
      document.head.append(script, stylesheet)
    })
    observer.observe(document, { childList: true, subtree: true })
  })
  await context.setOffline(true)
  await page.reload()
  await page.goto('/tools/#/json-formatter')
  await expect(page.getByLabel('Input JSON')).toBeVisible()
  await page.goto('/tools/#/')
  await expect(
    cards.getByLabel('Available offline', { exact: true }),
  ).toHaveCount(toolCount)
})

test('does not use a different version of a tool asset in the same cache', async ({
  page,
}) => {
  await page.goto('/tools/')
  const jsonToolCard = page.locator('[data-tool-id="json-formatter"]')
  await expect(
    jsonToolCard.getByLabel('Available offline', { exact: true }),
  ).toBeVisible()
  await page.evaluate(async () => {
    for (const name of await caches.keys()) {
      const cache = await caches.open(name)
      for (const request of await cache.keys()) {
        if (new URL(request.url).pathname.includes('/assets/json-formatter-')) {
          await cache.delete(request)
          await cache.put(
            '/tools/assets/json-formatter-old.js',
            new Response('old'),
          )
        }
      }
    }
  })
  await page.reload()
  // Wait for the asynchronous readiness check instead of asserting before it runs.
  await page.evaluate(async () => {
    const shell = document.querySelector('app-shell') as HTMLElement & {
      refreshOfflineStatus(): Promise<void>
      updateComplete: Promise<boolean>
    }
    await shell.refreshOfflineStatus()
    await shell.updateComplete
  })
  await expect(
    jsonToolCard.getByLabel('Available offline', { exact: true }),
  ).toHaveCount(0)
})

test('opens the formatter for the first time while offline', async ({
  page,
  context,
}) => {
  await page.goto('/tools/')
  await expect(
    page.getByRole('heading', { name: 'Small tools for your work' }),
  ).toBeVisible()
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await page.reload()
  await expect
    .poll(() =>
      page.evaluate(() => Boolean(navigator.serviceWorker.controller)),
    )
    .toBe(true)

  await context.setOffline(true)
  await page.goto('/tools/#/json-formatter')
  await expect(page.getByLabel('Input JSON')).toBeVisible()
  await page.getByLabel('Input JSON').fill('{"firstOffline":true}')
  await page.getByRole('button', { name: 'Format' }).click()
  await expect(page.getByLabel('Output')).toHaveValue(`{
  "firstOffline": true
}`)
})

test('checks the copy icon before marking tools with copy buttons available offline', async ({
  page,
}) => {
  await page.goto('/tools/')
  const jsonTool = page.locator('[data-tool-id="json-formatter"]')
  const ready = jsonTool.getByLabel('Available offline', { exact: true })
  await expect(ready).toBeVisible()
  const removed = await page.evaluate(async () => {
    for (const cacheName of await caches.keys()) {
      const cache = await caches.open(cacheName)
      const icon = (await cache.keys()).find(
        (request) =>
          new URL(request.url).pathname === '/tools/font-awesome/copy.svg',
      )
      if (icon && (await cache.delete(icon))) return true
    }
    return false
  })
  expect(removed).toBe(true)
  await page.reload()
  await expect(
    page
      .locator('[data-tool-id="markdown-preview"]')
      .getByLabel('Available offline', { exact: true }),
  ).toBeVisible()
  await expect(ready).toHaveCount(0)
})

test('opens the hash generator for the first time offline', async ({
  page,
  context,
}) => {
  await page.goto('/tools/')
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await page.reload()
  await expect(
    page
      .locator('[data-tool-id="hash-generator"]')
      .getByLabel('Available offline', { exact: true }),
  ).toBeVisible()
  await context.setOffline(true)
  await page.goto('/tools/#/hash-generator')
  await page.getByLabel('Text input').fill('abc')
  await page.getByRole('button', { name: 'Generate hash' }).click()
  await expect(page.getByLabel('HEX result')).toHaveValue(
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  )
  await page.getByRole('button', { name: 'File', exact: true }).click()
  await page.locator('hash-generator-tool input[type="file"]').setInputFiles({
    name: 'offline.bin',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from([0, 255]),
  })
  await page.getByRole('button', { name: 'Generate hash' }).click()
  await expect(page.getByLabel('HEX result')).toHaveValue(
    '06eb7d6a69ee19e5fbdf749018d3d2abfa04bcbd1365db312eb86dc7169389b8',
  )
  await page.getByRole('button', { name: 'Text', exact: true }).click()
  await page.getByLabel('Text input').evaluate((element) => {
    const clipboardData = new DataTransfer()
    clipboardData.items.add(
      new File([new Uint8Array([0, 255])], 'paste.png', { type: 'image/png' }),
    )
    element.dispatchEvent(
      new ClipboardEvent('paste', {
        clipboardData,
        bubbles: true,
        cancelable: true,
      }),
    )
  })
  await expect(page.getByText('Pasted image · PNG')).toBeVisible()
  await page.getByRole('button', { name: 'Generate hash' }).click()
  await expect(page.getByLabel('HEX result')).toHaveValue(
    '06eb7d6a69ee19e5fbdf749018d3d2abfa04bcbd1365db312eb86dc7169389b8',
  )
})

test('opens the URL tool for the first time offline', async ({
  page,
  context,
}) => {
  await page.goto('/tools/')
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await page.reload()
  await expect(
    page
      .locator('[data-tool-id="url-encoder"]')
      .getByLabel('Available offline', { exact: true }),
  ).toBeVisible()
  await context.setOffline(true)
  await page.goto('/tools/#/url-encoder')
  await page.getByLabel('Plain text').fill('offline & ready')
  await page.getByRole('button', { name: 'Convert' }).click()
  await expect(page.getByLabel('Encoded result')).toHaveValue(
    'offline%20%26%20ready',
  )
})

test('opens the timestamp converter for the first time offline', async ({
  page,
  context,
}) => {
  await page.goto('/tools/')
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await page.reload()
  await expect(
    page
      .locator('[data-tool-id="unix-timestamp-converter"]')
      .getByLabel('Available offline', { exact: true }),
  ).toBeVisible()
  await context.setOffline(true)
  await page.goto('/tools/#/unix-timestamp-converter')
  await page.getByLabel('Input', { exact: true }).fill('1704067200')
  await expect(page.getByLabel('ISO 8601', { exact: true })).toHaveValue(
    '2024-01-01T00:00:00.000Z',
  )
  const copyIcon = page.locator(
    'wa-button[title="Copy ISO 8601"] wa-icon[src="/tools/font-awesome/copy.svg"] svg path',
  )
  await expect(copyIcon).toBeVisible()
  await expect(copyIcon).toHaveAttribute('fill', 'currentColor')
})

test('extracts and copies a Google Maps CID on the first offline visit', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/tools/')
  await expect(
    page
      .locator('[data-tool-id="google-maps-cid"]')
      .getByLabel('Available offline', { exact: true }),
  ).toBeVisible()
  await context.setOffline(true)
  await page.goto('/tools/#/google-maps-cid')
  await page.reload()
  await page
    .getByLabel('Google Maps URL or CID')
    .fill('https://maps.google.com/?cid=11885663895765773631')
  await expect(page.getByLabel('Hexadecimal CID', { exact: true })).toHaveValue(
    '0xa4f25c571acded3f',
  )
  const copyIcon = page.locator(
    'wa-button[title="Copy hexadecimal CID"] wa-icon[src="/tools/font-awesome/copy.svg"] svg path',
  )
  await expect(copyIcon).toBeVisible()
  await page.getByRole('button', { name: 'Copy hexadecimal CID' }).click()
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe('0xa4f25c571acded3f')
})

test('searches and opens a tool offline after cache preparation', async ({
  page,
  context,
}) => {
  await page.goto('/tools/')
  await expect(
    page
      .locator('[data-tool-id="unix-timestamp-converter"]')
      .getByLabel('Available offline'),
  ).toBeVisible()
  await context.setOffline(true)
  await page.reload()
  await page.getByRole('searchbox', { name: 'Search tools' }).fill('타임스탬프')
  await page.getByRole('radio', { name: 'Date & Time' }).check()
  await expect(page.locator('[data-tool-id]')).toHaveCount(1)
  await page
    .locator('[data-tool-id="unix-timestamp-converter"]')
    .getByRole('button', { name: 'Open' })
    .click()
  await expect(
    page.locator('unix-timestamp-converter-tool').getByLabel('Input', {
      exact: true,
    }),
  ).toBeVisible()
})

test('opens the color converter for the first time offline', async ({
  page,
  context,
}) => {
  await page.goto('/tools/')
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await page.reload()
  await expect(
    page
      .locator('[data-tool-id="color-converter"]')
      .getByLabel('Available offline', { exact: true }),
  ).toBeVisible()
  await context.setOffline(true)
  await page.goto('/tools/#/color-converter')
  await page.getByLabel('HEX input').fill('#f00')
  await page.getByRole('button', { name: 'Convert HEX' }).click()
  await expect(page.getByLabel('RGB result')).toHaveValue('rgb(255, 0, 0)')
})

test('opens the random string generator for the first time offline', async ({
  page,
  context,
}) => {
  await page.goto('/tools/')
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await page.reload()
  await expect(
    page
      .locator('[data-tool-id="random-string-generator"]')
      .getByLabel('Available offline', { exact: true }),
  ).toBeVisible()
  await context.setOffline(true)
  await page.goto('/tools/#/random-string-generator')
  await page.getByRole('button', { name: 'Generate strings' }).click()
  await expect(page.getByLabel('Generated strings')).toHaveValue(
    /^[a-zA-Z0-9]{16}$/,
  )
})

test('opens the date calculator for the first time offline', async ({
  page,
  context,
}) => {
  await page.goto('/tools/')
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await page.reload()
  await expect(
    page
      .locator('[data-tool-id="date-calculator"]')
      .getByLabel('Available offline', { exact: true }),
  ).toBeVisible()
  await context.setOffline(true)
  await page.goto('/tools/#/date-calculator')
  await page.getByLabel('Start date', { exact: true }).fill('2024-03-09')
  await page.getByLabel('End date', { exact: true }).fill('2024-03-11')
  await page.getByRole('button', { name: 'Calculate' }).click()
  await expect(page.getByLabel('Result', { exact: true })).toHaveValue(/2 Days/)
})

test('generates and reads a QR code on the first offline visit', async ({
  page,
  context,
}) => {
  await page.goto('/tools/')
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await page.reload()
  await expect(
    page
      .locator('[data-tool-id="qr-code"]')
      .getByLabel('Available offline', { exact: true }),
  ).toBeVisible()
  await context.setOffline(true)
  await page.goto('/tools/#/qr-code')
  await page.getByLabel('Text or URL').fill('offline QR')
  await page.getByRole('button', { name: 'Generate QR code' }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download PNG' }).click()
  const buffer = await readFile((await (await download).path())!)
  await page.getByRole('button', { name: 'Read', exact: true }).click()
  await page
    .getByLabel('Choose an image')
    .setInputFiles({ name: 'qr.png', mimeType: 'image/png', buffer })
  await expect(page.getByLabel('QR content')).toHaveValue('offline QR')
})

test('opens Markdown preview for the first time offline', async ({
  page,
  context,
}) => {
  await page.goto('/tools/')
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await page.reload()
  await expect(
    page
      .locator('[data-tool-id="markdown-preview"]')
      .getByLabel('Available offline', { exact: true }),
  ).toBeVisible()
  await context.setOffline(true)
  await page.goto('/tools/#/markdown-preview')
  const input =
    '| A | B |\n| - | - |\n| 1 | 2 |\n\n```js\nconst x = 1\n```\n\n```yaml\nname: build\n```'
  await page.getByLabel('Markdown input').fill(input)
  await expect(page.locator('markdown-preview-tool table')).toBeVisible()
  await expect(page.locator('markdown-preview-tool .hljs-keyword')).toHaveText(
    'const',
  )
  await expect(page.locator('markdown-preview-tool .hljs-attr')).toHaveText(
    'name:',
  )
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download', exact: true }).click()
  expect(await readFile((await (await download).path())!, 'utf8')).toBe(input)
})

test('opens and converts time zones on the first offline visit', async ({
  page,
  context,
}) => {
  await page.goto('/tools/')
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await page.reload()
  await expect(
    page
      .locator('[data-tool-id="time-zone-converter"]')
      .getByLabel('Available offline', { exact: true }),
  ).toBeVisible()
  await context.setOffline(true)
  await page.goto('/tools/#/time-zone-converter')
  await page.getByLabel('Date and time').fill('2024-01-01T12:00')
  await page.getByLabel('Search base time zones').fill('seoul')
  await page
    .getByRole('combobox', { name: 'Base time zone' })
    .selectOption('Asia/Seoul')
  await page.getByRole('button', { name: 'Convert', exact: true }).click()
  await expect(page.getByText(/2024-01-01 03:00 UTC\+00:00/)).toBeVisible()
})

test('opens the image editor for the first time offline and converts and downloads a local image', async ({
  page,
  context,
}) => {
  const onlineToolRequests: string[] = []
  page.on('request', (request) => {
    if (
      request.resourceType() === 'script' &&
      request.url().includes('/assets/image-editor-converter-')
    )
      onlineToolRequests.push(request.url())
  })
  await page.goto('/tools/')
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await page.reload()
  await expect(
    page
      .locator('[data-tool-id="image-editor-converter"]')
      .getByLabel('Available offline', { exact: true }),
  ).toBeVisible()
  // The service worker precached this chunk, but the page has never imported it.
  expect(onlineToolRequests).toEqual([])
  const input = await imageFile(page)
  await context.setOffline(true)
  await page.goto('/tools/#/image-editor-converter')
  await expect(page.getByLabel('Choose an image')).toBeEnabled()
  await page.reload()
  await page.getByLabel('Choose an image').setInputFiles(input)
  await expect(page.getByLabel('Width (px)', { exact: true })).toHaveValue('60')
  await page.getByLabel('Width (px)', { exact: true }).fill('30')
  await page.getByLabel('Output format', { exact: true }).selectOption('webp')
  await page.getByRole('button', { name: 'Generate result' }).click()
  await expect(page.getByAltText('Result image preview')).toBeVisible()
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download', exact: true }).click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toBe('source-edited.webp')
  const bytes = await readFile((await download.path())!)
  expect(bytes.subarray(8, 12).toString()).toBe('WEBP')
  const dimensions = await page
    .getByAltText('Result image preview')
    .evaluate((img) => [
      (img as HTMLImageElement).naturalWidth,
      (img as HTMLImageElement).naturalHeight,
    ])
  expect(dimensions).toEqual([30, 20])
})

test('does not claim offline readiness with only an old navigation document', async ({
  page,
}) => {
  await page.goto('/tools/')
  const header = page.locator('app-header').locator('.preparation')
  await expect(header).toHaveText('Offline ready')
  await page.evaluate(async () => {
    for (const name of await caches.keys()) {
      const cache = await caches.open(name)
      for (const request of await cache.keys()) {
        if (new URL(request.url).pathname === '/tools/index.html') {
          const cached = await cache.match(request)
          if (!cached) throw new Error('Missing navigation document')
          const html = await cached.text()
          const stale = html.replace(
            /(name="offline-document-version" content=")[^"]+/,
            '$1old-version',
          )
          if (stale === html) throw new Error('Missing document version')
          await cache.delete(request)
          await cache.put(
            '/tools/index.html?__WB_REVISION__=old',
            new Response(stale, { headers: { 'content-type': 'text/html' } }),
          )
        }
      }
    }
    const shell = document.querySelector('app-shell') as HTMLElement & {
      refreshOfflineStatus(): Promise<void>
      updateComplete: Promise<boolean>
    }
    await shell.refreshOfflineStatus()
    await shell.updateComplete
  })
  await expect(header).toHaveText('Offline status unavailable')
  await expect(
    page
      .locator('[data-tool-id="json-formatter"]')
      .getByLabel('Available offline'),
  ).toHaveCount(0)
})

test('opens and closes a card status explanation with the keyboard', async ({
  page,
}) => {
  await page.goto('/tools/')
  const card = page.locator('[data-tool-id="json-formatter"]')
  const icon = card.getByLabel('Available offline')
  await expect(icon).toBeVisible()
  await icon.focus()
  await expect(card.locator('.offline-tooltip')).toBeHidden()
  await page.keyboard.press('Enter')
  await expect(card.locator('.offline-tooltip')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(card.locator('.offline-tooltip')).toBeHidden()
  await expect(icon).toBeFocused()
})

test('checks the shared navigation document once per cache during a refresh', async ({
  page,
}) => {
  await page.goto('/tools/')
  await expect(page.locator('app-header .preparation')).toHaveText(
    'Offline ready',
  )
  const result = await page.evaluate(async () => {
    let documents = 0
    for (const name of await caches.keys()) {
      const cache = await caches.open(name)
      documents += (await cache.keys()).filter(
        (request) => new URL(request.url).pathname === '/tools/index.html',
      ).length
    }
    const original = Cache.prototype.match
    let reads = 0
    Cache.prototype.match = function (...args: Parameters<Cache['match']>) {
      const input = args[0]
      const url = typeof input === 'string' ? input : input.url
      if (new URL(url, location.href).pathname === '/tools/index.html') reads++
      return original.apply(this, args)
    }
    try {
      const shell = document.querySelector('app-shell') as HTMLElement & {
        refreshOfflineStatus(): Promise<void>
        updateComplete: Promise<boolean>
      }
      await shell.refreshOfflineStatus()
      await shell.updateComplete
      return { reads, documents }
    } finally {
      Cache.prototype.match = original
    }
  })
  expect(result.documents).toBeGreaterThan(0)
  expect(result.reads).toBe(result.documents)
  await expect(
    page
      .locator('[data-tool-id="json-formatter"]')
      .getByLabel('Available offline'),
  ).toBeVisible()
})

test('does not accept another version of a shared tool dependency', async ({
  page,
}) => {
  await page.goto('/tools/')
  const card = page.locator('[data-tool-id="json-formatter"]')
  await expect(card.getByLabel('Available offline')).toBeVisible()
  await page.evaluate(async () => {
    for (const name of await caches.keys()) {
      const cache = await caches.open(name)
      for (const request of await cache.keys()) {
        if (new URL(request.url).pathname.includes('/assets/unsafe-html-')) {
          await cache.delete(request)
          await cache.put(
            '/tools/assets/unsafe-html-old.js',
            new Response('old'),
          )
        }
      }
    }
    const shell = document.querySelector('app-shell') as HTMLElement & {
      refreshOfflineStatus(): Promise<void>
      updateComplete: Promise<boolean>
    }
    await shell.refreshOfflineStatus()
    await shell.updateComplete
  })
  await expect(card.getByLabel('Available offline')).toHaveCount(0)
  await expect(page.locator('app-header .preparation')).toHaveText(
    'Offline status unavailable',
  )
})
