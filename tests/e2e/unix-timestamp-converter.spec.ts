import { expect, test } from '@playwright/test'

test('converts as you type and updates the input format when switching units', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/tools/#/unix-timestamp-converter')

  const input = page.getByLabel('Input', { exact: true })
  const formats = page.getByRole('group', { name: 'Input format' })
  const auto = formats.getByRole('button', { name: 'Auto detect' })
  const seconds = formats.getByRole('button', { name: 'Seconds', exact: true })
  const milliseconds = formats.getByRole('button', { name: 'Milliseconds' })
  const isoResult = page.getByLabel('ISO 8601', { exact: true })
  const millisecondsResult = page.getByLabel('Milliseconds', { exact: true })
  const copyIso = page.getByRole('button', { name: 'Copy ISO 8601' })

  await expect(copyIso).toBeDisabled()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await input.fill('1704067200')
  await expect(auto).toHaveAttribute('aria-pressed', 'true')
  await expect(
    page.getByText('Interpreted the input as seconds.'),
  ).toBeVisible()
  await expect(isoResult).toHaveValue('2024-01-01T00:00:00.000Z')

  await isoResult.focus()
  await page.keyboard.press('Tab')
  await expect(copyIso).toBeFocused()
  await page.keyboard.press('Enter')
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe('2024-01-01T00:00:00.000Z')

  const switchToMilliseconds = page.getByRole('button', {
    name: 'Switch to milliseconds',
  })
  await switchToMilliseconds.press('Enter')
  await expect(milliseconds).toHaveAttribute('aria-pressed', 'true')
  await expect(auto).toHaveAttribute('aria-pressed', 'false')
  await expect(input).toHaveValue('1704067200')
  await expect(isoResult).toHaveValue('1970-01-20T17:21:07.200Z')
  await expect(isoResult).toBeFocused()
  await expect(switchToMilliseconds).toHaveCount(0)

  await input.fill('0')
  await expect(milliseconds).toHaveAttribute('aria-pressed', 'true')
  await expect(isoResult).toHaveValue('1970-01-01T00:00:00.000Z')

  await auto.click()
  await input.fill('1704067200125')
  await expect(
    page.getByText('Interpreted the input as milliseconds.'),
  ).toBeVisible()
  await expect(isoResult).toHaveValue('2024-01-01T00:00:00.125Z')
  await page.getByRole('button', { name: 'Switch to seconds' }).click()
  await expect(seconds).toHaveAttribute('aria-pressed', 'true')
  await expect(auto).toHaveAttribute('aria-pressed', 'false')
  await expect(input).toHaveValue('1704067200125')
  await expect(millisecondsResult).toHaveValue('1704067200125000')

  await auto.click()
  await input.fill('2024-01-01T09:00:00.123+09:00')
  await expect(
    page.getByText('Interpreted the input as ISO 8601.'),
  ).toBeVisible()
  await expect(millisecondsResult).toHaveValue('1704067200123')
  await expect(page.getByLabel('Seconds', { exact: true })).toHaveValue(
    '1704067200.123',
  )

  const iso = formats.getByRole('button', { name: 'ISO 8601' })
  await iso.click()
  await input.fill('2024-02-30T00:00Z')
  await expect(page.getByRole('alert')).toContainText('Invalid input')
  await expect(isoResult).toHaveValue('')
  await expect(copyIso).toBeDisabled()

  const now = '2026-11-29T01:00:00.456Z'
  await page.clock.setFixedTime(new Date(now))
  await page.getByRole('button', { name: 'Use current time' }).click()
  await expect(iso).toHaveAttribute('aria-pressed', 'true')
  await expect(input).toHaveValue(now)
  await expect(isoResult).toHaveValue(now)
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
  await expect(
    page.getByText('복사하지 못했습니다.', { exact: true }),
  ).toBeVisible()
})
