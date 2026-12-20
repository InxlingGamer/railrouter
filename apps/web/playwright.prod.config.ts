import { defineConfig } from '@playwright/test';

// Keep discovery and replacement workers on the same New York calendar date.
process.env.C27_RUN_AT ??= new Date().toISOString();

export default defineConfig({
  testDir: './e2e-prod',
  testMatch: '**/*.e2e.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  timeout: 60_000,
  globalTimeout: 90 * 60_000,
  expect: { timeout: 20_000 },
  outputDir: 'e2e-prod/out',
  reporter: [['list'], ['./e2e-prod/reporter.ts']],
  use: {
    baseURL: 'https://railrouter.app',
    browserName: 'chromium',
    timezoneId: 'America/New_York',
    locale: 'en-US',
    viewport: { width: 1280, height: 900 },
    reducedMotion: 'reduce',
    serviceWorkers: 'allow',
    actionTimeout: 5_000,
    navigationTimeout: 20_000,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
});
