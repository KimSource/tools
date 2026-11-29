import { expect, test } from '@playwright/test'

test('detects, postpones, and accepts a production update', async ({
  page,
  request,
  context,
}) => {
  await page.goto('/tools/#/json-formatter')
  // Establish an A-controlled page before starting the update scenario.
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await page.reload()
  await expect(page.getByLabel('Input JSON')).toBeVisible()
  await expect(page.locator('meta[name="build-version"]')).toHaveAttribute(
    'content',
    'a',
  )
  await page.getByLabel('Input JSON').fill('{"before":"update"}')
  await expect
    .poll(() => page.evaluate(() => navigator.serviceWorker.controller?.state))
    .toBe('activated')

  await expect((await request.get('/__e2e/switch-to-b')).ok()).toBe(true)
  await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready
    await registration.update()
  })

  await expect(page.getByRole('button', { name: 'Update' })).toBeVisible({
    timeout: 10000,
  })
  const language = page.locator('app-header wa-dropdown').first()
  await language.locator('[slot="trigger"]').click()
  await language.locator('wa-dropdown-item[value="ko"]').click()
  await page.locator('header').getByRole('button', { name: '업데이트' }).click()
  await expect(
    page.getByText('현재 작업 중인 입력이 사라질 수 있습니다.'),
  ).toBeVisible()
  const dialog = page.locator('wa-dialog')
  await expect(dialog.getByRole('button', { name: '닫기' })).toBeVisible()
  await dialog.getByRole('button', { name: '취소' }).click()
  await expect(dialog).not.toHaveAttribute('open', '')
  await language.locator('[slot="trigger"]').click()
  await language.locator('wa-dropdown-item[value="en"]').click()
  await expect(page.getByLabel('Input JSON')).toHaveValue('{"before":"update"}')
  await page.getByRole('button', { name: 'Format', exact: true }).click()
  await expect(page.getByLabel('Output')).toHaveValue(
    '{\n  "before": "update"\n}',
  )
  await expect(page.locator('meta[name="build-version"]')).toHaveAttribute(
    'content',
    'a',
  )

  await page.locator('header').getByRole('button', { name: 'Update' }).click()
  await expect(dialog).toHaveAttribute('open', '')
  // The app must reload itself after accepting; a test-driven reload would
  // hide a broken applyUpdate/controllerchange flow.
  const navigation = page.waitForEvent('framenavigated', {
    predicate: (frame) => frame === page.mainFrame(),
  })
  await dialog.getByRole('button', { name: 'Update' }).click()
  await navigation
  await expect(page.locator('meta[name="build-version"]')).toHaveAttribute(
    'content',
    'b',
    {
      timeout: 10000,
    },
  )
  await expect
    .poll(() => page.evaluate(() => navigator.serviceWorker.controller?.state))
    .toBe('activated')
  await context.setOffline(true)
  await page.reload()
  await expect(page.locator('meta[name="build-version"]')).toHaveAttribute(
    'content',
    'b',
  )
  await page.getByLabel('Input JSON').fill('{"after":"update"}')
  await page.getByRole('button', { name: 'Format', exact: true }).click()
  await expect(page.getByLabel('Output')).toHaveValue(
    '{\n  "after": "update"\n}',
  )
})
