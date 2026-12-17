import { defineConfig, devices } from '@playwright/test';
import { defineBddConfig } from 'playwright-bdd';
import * as dotenv from 'dotenv';
import * as path from 'path';

dotenv.config({ path: path.resolve(__dirname, '.env') });

const testDir = defineBddConfig({
  features: './features/**/*.feature',
  steps: ['./steps/**/*.steps.ts', './fixtures/index.ts'],
});

export default defineConfig({
  testDir,
  timeout: 90_000,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: 1,

  reporter: [
    ['html', { outputFolder: 'playwright-report', open: 'never' }],
    ['list'],
  ],

  use: {
    baseURL:
      process.env.TENANT_BASE_URL || 'http://banyubening.tumbass.localhost:5173',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    trace: 'on-first-retry',
    actionTimeout: Number(process.env.DEFAULT_TIMEOUT) || 30_000,
    navigationTimeout: Number(process.env.DEFAULT_TIMEOUT) || 30_000,
  },

  projects: [
    {
      name: 'chromium-desktop',
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'chromium-mobile',
      grep: /@mobile/,
      use: { ...devices['Pixel 5'] },
    },
  ],
});
