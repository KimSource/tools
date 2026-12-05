import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: '**/pwa-failure.spec.ts',
  reporter: 'list',
  use: { baseURL: 'http://127.0.0.1:3003', trace: 'on-first-retry' },
  webServer: {
    command: 'node scripts/pwa-failure-test-server.mjs',
    url: 'http://127.0.0.1:3003/tools/',
    reuseExistingServer: false,
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
})
