import { expect, test } from '@playwright/test'

test('finds, extracts and copies a Google Maps CID without contacting Google', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const externalRequests: string[] = []
  page.on('request', (request) => {
    if (new URL(request.url()).origin !== 'http://127.0.0.1:3000') {
      externalRequests.push(request.url())
    }
  })
  await page.goto('/tools/')
  await page.getByRole('searchbox', { name: 'Search tools' }).fill('구글 지도')
  await page.getByRole('radio', { name: 'Text & Data' }).check()
  await expect(page.locator('[data-tool-id]')).toHaveCount(1)
  await page
    .locator('[data-tool-id="google-maps-cid"]')
    .getByRole('button', { name: 'Open' })
    .click()

  const input = page.getByRole('textbox', { name: 'Google Maps URL or CID' })
  const link = page.getByRole('textbox', {
    name: 'Google Maps link',
    exact: true,
  })
  const copyLink = page.getByRole('button', { name: 'Copy Google Maps link' })
  await expect(copyLink).toBeDisabled()
  await input.fill(
    'https://www.google.com/maps/place/Airport/data=!1s0x808f778c55555555:0xa4f25c571acded3f!3e0',
  )
  await expect(page.getByLabel('Decimal CID', { exact: true })).toHaveValue(
    '11885663895765773631',
  )
  await expect(page.getByLabel('Hexadecimal CID', { exact: true })).toHaveValue(
    '0xa4f25c571acded3f',
  )
  const expected = 'https://maps.google.com/?cid=11885663895765773631'
  await expect(link).toHaveValue(expected)
  await expect(copyLink).toBeEnabled()

  await link.focus()
  await page.keyboard.press('Tab')
  await expect(copyLink).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('status')).toContainText('Copied')
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe(expected)

  await input.fill('https://maps.app.goo.gl/example')
  await expect(page.getByRole('alert')).toContainText(
    'paste the full Google Maps URL',
  )
  await expect(input).toHaveAttribute('aria-invalid', 'true')
  await expect(link).toHaveValue('')
  await expect(copyLink).toBeDisabled()
  await expect(page.getByRole('status')).toHaveText('')
  expect(externalRequests).toEqual([])
})

test('displays full results with accessible Korean labels at 320px in dark mode', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.addInitScript(() =>
    localStorage.setItem('local-tools:locale', 'ko'),
  )
  await page.goto('/tools/#/google-maps-cid')
  const input = page.getByLabel('Google Maps URL 또는 CID')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await input.fill('0xffffffffffffffff')
  await expect(page.getByLabel('10진수 CID', { exact: true })).toHaveValue(
    '18446744073709551615',
  )

  const link = page.getByLabel('Google Maps 링크', { exact: true })
  await expect(link).toHaveValue(
    'https://maps.google.com/?cid=18446744073709551615',
  )
  const copy = page.getByRole('button', { name: 'Google Maps 링크 복사' })
  await expect(copy).toBeVisible()
  const buttonBox = (await copy.boundingBox())!
  expect(buttonBox.width).toBeGreaterThanOrEqual(48)
  expect(buttonBox.height).toBeGreaterThanOrEqual(48)
  expect(buttonBox.x + buttonBox.width).toBeLessThanOrEqual(320)
  await expect
    .poll(() =>
      link.evaluate(
        (field) =>
          field.scrollWidth <= field.clientWidth &&
          field.scrollHeight <= field.clientHeight,
      ),
    )
    .toBe(true)
})
