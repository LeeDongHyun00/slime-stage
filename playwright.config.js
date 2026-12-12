import { defineConfig } from '@playwright/test'
const address = process.env.GAME_TEST_URL || 'http://localhost:3000'
export default defineConfig({
  testMatch: '**/*.spec.js',
  use: {
    baseURL: address,
    launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined },
  },
  webServer: process.env.GAME_TEST_URL
    ? undefined
    : {
        command: 'npm run dev',
        url: 'http://localhost:3000',
        reuseExistingServer: true,
      },
})
