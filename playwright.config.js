import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/e2e',
  outputDir: 'test-results',
  timeout: 60000,
  fullyParallel: true,
  workers: 3,
  use: { baseURL: 'http://localhost:5199', viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' },
  webServer: { command: 'npm run copy-opencv && npx vite --port 5199 --strictPort', url: 'http://localhost:5199', reuseExistingServer: true },
})
