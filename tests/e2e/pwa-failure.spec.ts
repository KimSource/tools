import { expect, test } from '@playwright/test'

test('reports first-install preparation and a failed precache', async ({
  page,
  request,
}) => {
  await page.goto('/tools/')
  const header = page.locator('app-header .preparation')
  const card = page.locator('[data-tool-id="json-formatter"]')
  await expect(header).toHaveText('Preparing offline')
  await expect(
    card.getByLabel('Preparing app files for offline use'),
  ).toBeVisible()
  await expect
    .poll(async () => (await request.get('/__e2e/blocked')).status())
    .toBe(200)
  await request.get('/__e2e/fail')
  await expect(header).toHaveText('Offline preparation failed')
  await expect(card.getByLabel('Offline status unavailable')).toBeVisible()
})
