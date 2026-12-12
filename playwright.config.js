import { defineConfig } from '@playwright/test'
export default defineConfig({
  testMatch: '**/*.spec.js',
  use: {
    baseURL: 'http://localhost:3000',
    launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined },
  },
  webServer: {
    command: 'npm run dev',
    url: 'http://localhost:3000',
    reuseExistingServer: true,
  },
})
