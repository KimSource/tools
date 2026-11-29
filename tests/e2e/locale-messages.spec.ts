import { expect, test, type Page } from '@playwright/test'

async function setLanguage(page: Page, language: 'ko' | 'en') {
  const dropdown = page.locator('app-header wa-dropdown').first()
  await dropdown.locator('[slot="trigger"]').click()
  await dropdown.locator(`wa-dropdown-item[value="${language}"]`).click()
}

test('translates tool names on the home page', async ({ page }) => {
  await page.goto('/tools/')
  await setLanguage(page, 'ko')
  for (const name of [
    'JSON 정리 도구',
    '해시 생성기',
    'Unix 타임스탬프 변환기',
    '색상 변환기',
    '무작위 문자열 생성기',
  ]) {
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
  }
})

test('translates JSON formatter controls without losing input or indentation', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 720 })
  await page.goto('/tools/#/json-formatter')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page.getByRole('button', { name: 'Minify' })).toBeVisible()
  await page.getByLabel('Input JSON').fill('{"a":1}')
  const indentation = page.locator('json-formatter-tool wa-select')
  await indentation.click()
  await page.getByRole('option', { name: '4 spaces' }).click()

  await setLanguage(page, 'ko')
  await expect(page.locator('html')).toHaveAttribute('lang', 'ko')
  await expect(
    page.getByRole('heading', { name: 'JSON 정리 도구' }),
  ).toBeVisible()
  await expect(page.getByRole('combobox', { name: '들여쓰기' })).toHaveValue(
    '공백 4개',
  )
  await page.getByRole('button', { name: '정리', exact: true }).click()
  await expect(page.getByLabel('출력')).toHaveValue('{\n    "a": 1\n}')
  await page.getByRole('button', { name: '압축', exact: true }).click()
  await expect(page.getByLabel('출력')).toHaveValue('{"a":1}')

  await setLanguage(page, 'en')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page.getByRole('combobox', { name: 'Indentation' })).toHaveValue(
    '4 spaces',
  )
})

for (const tool of [
  {
    route: 'json-formatter',
    input: 'Input JSON',
    value: '{"a":1}',
    action: 'Format',
    selector: 'json-formatter-tool',
  },
  {
    route: 'base64',
    input: 'Text input',
    value: 'hello',
    action: 'Convert',
    selector: 'base64-tool',
  },
  {
    route: 'hash-generator',
    input: 'Text input',
    value: 'hello',
    action: 'Generate hash',
    selector: 'hash-generator-tool',
  },
]) {
  test(`${tool.route} translates an existing copy notice`, async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    await page.goto(`/tools/#/${tool.route}`)
    await page.getByLabel(tool.input).fill(tool.value)
    await page.getByRole('button', { name: tool.action }).click()
    await page.getByRole('button', { name: 'Copy result' }).click()
    const notice = page.locator(tool.selector).getByRole('status')
    await expect(notice).toHaveText('Copied.')
    await setLanguage(page, 'ko')
    await expect(notice).toHaveText('복사했습니다.')
    await setLanguage(page, 'en')
    await expect(notice).toHaveText('Copied.')
  })
}

for (const tool of [
  {
    route: 'json-formatter',
    input: 'Input JSON',
    value: '{"a":1}',
    action: 'Format',
    selector: 'json-formatter-tool',
    error: 'The input is not valid JSON.',
    koError: '올바른 JSON 형식이 아닙니다.',
    invalid: '{',
  },
  {
    route: 'base64',
    input: 'Text input',
    value: 'hello',
    action: 'Convert',
    selector: 'base64-tool',
    error: 'Enter a value.',
    koError: '값을 입력해주세요.',
    invalid: '',
  },
]) {
  test(`${tool.route} translates existing download and error messages`, async ({
    page,
  }) => {
    await page.goto(`/tools/#/${tool.route}`)
    await page.getByLabel(tool.input).fill(tool.value)
    await page.getByRole('button', { name: tool.action }).click()
    await page.getByRole('button', { name: 'Download' }).click()
    const notice = page.locator(tool.selector).getByRole('status')
    await expect(notice).toHaveText('Download started.')
    await setLanguage(page, 'ko')
    await expect(notice).toHaveText('다운로드를 시작했습니다.')
    await setLanguage(page, 'en')
    await page.getByLabel(tool.input).fill(tool.invalid)
    await page.getByRole('button', { name: tool.action }).click()
    const error = page.locator(tool.selector).getByRole('alert')
    await expect(error).toHaveText(tool.error)
    await setLanguage(page, 'ko')
    await expect(error).toHaveText(tool.koError)
  })
}
