import { expect, test } from '@playwright/test'

test('converts timestamps and dates, explains ambiguity, and copies results', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/tools/#/unix-timestamp-converter')
  const timestamp = page.getByLabel('Unix timestamp', { exact: true })
  await timestamp.fill('1704067200')
  await page.getByRole('button', { name: 'Convert timestamp' }).click()
  await expect(page.getByText('Detected seconds.')).toBeVisible()
  const isoResult = page.getByLabel('ISO 8601', { exact: true })
  await expect(isoResult).toHaveValue('2024-01-01T00:00:00.000Z')
  const copyIso = page.getByRole('button', { name: 'Copy ISO 8601' })
  await isoResult.focus()
  await page.keyboard.press('Tab')
  await expect(copyIso).toBeFocused()
  await page.keyboard.press('Enter')
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe('2024-01-01T00:00:00.000Z')
  await timestamp.fill('0')
  await page.getByRole('button', { name: 'Convert timestamp' }).click()
  await expect(page.getByRole('alert')).toContainText('Cannot determine')
  await page.getByLabel('Timestamp unit').selectOption('milliseconds')
  await page.getByRole('button', { name: 'Convert timestamp' }).click()
  await expect(page.getByLabel('ISO 8601', { exact: true })).toHaveValue(
    '1970-01-01T00:00:00.000Z',
  )
  await page.getByLabel('Date and time (ISO 8601)').fill('2024-02-30T00:00Z')
  await page.getByRole('button', { name: 'Convert date' }).click()
  await expect(page.getByRole('alert')).toContainText('Invalid input')
  await page
    .getByLabel('Date and time (ISO 8601)')
    .fill('2024-01-01T09:00:00.123+09:00')
  await page.getByRole('button', { name: 'Convert date' }).click()
  await expect(page.getByLabel('Milliseconds', { exact: true })).toHaveValue(
    '1704067200123',
  )
  await expect(page.getByLabel('Seconds', { exact: true })).toHaveValue(
    '1704067200.123',
  )
  await page.getByRole('button', { name: 'Use current time' }).click()
  await expect(isoResult).not.toHaveValue('')
})

test('keeps localized copy buttons beside their results on mobile', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/tools/#/unix-timestamp-converter')
  await page.getByRole('button', { name: 'Use current time' }).click()
  await expect(page.getByRole('button', { name: 'Copy UTC' })).toBeVisible()
  await page.getByRole('button', { name: 'Language' }).click()
  await page.getByRole('menuitem', { name: '한국어' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')

  const copyUtc = page.getByRole('button', { name: 'UTC 복사', exact: true })
  const utc = page.getByLabel('UTC', { exact: true })
  await expect(copyUtc).toBeVisible()
  await expect(
    page.getByRole('button', { name: '로컬 시간 복사' }),
  ).toBeVisible()
  const buttonBox = (await copyUtc.boundingBox())!
  const utcBox = (await utc.boundingBox())!
  expect(buttonBox.width).toBeGreaterThanOrEqual(48)
  expect(buttonBox.height).toBeGreaterThanOrEqual(48)
  expect(buttonBox.x).toBeGreaterThanOrEqual(utcBox.x + utcBox.width)
  expect(buttonBox.x + buttonBox.width).toBeLessThanOrEqual(320)
  expect(
    Math.abs(buttonBox.y + buttonBox.height - (utcBox.y + utcBox.height)),
  ).toBeLessThanOrEqual(1)
  for (const result of [utc, page.getByLabel('로컬 시간', { exact: true })]) {
    expect(
      await result.evaluate(
        (field) =>
          field.scrollHeight <= field.clientHeight &&
          field.scrollWidth <= field.clientWidth,
      ),
    ).toBe(true)
  }

  await page.evaluate(() => {
    navigator.clipboard.writeText = () =>
      Promise.reject(
        new DOMException('Clipboard unavailable', 'NotAllowedError'),
      )
  })
  await utc.focus()
  await page.keyboard.press('Tab')
  await expect(copyUtc).toBeFocused()
  await page.keyboard.press('Space')
  await expect(page.getByRole('status')).toHaveText('복사하지 못했습니다.')
})
