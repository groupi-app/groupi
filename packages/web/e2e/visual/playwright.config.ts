import { defineConfig } from '@playwright/test';
import base from '../playwright.config';

export default defineConfig({
  ...base,
  testDir: '.',
  testMatch: '**/*.spec.ts',
  globalSetup: '../global-setup.ts',
  globalTeardown: undefined,
  reporter: '../isolated-suite/reporter.ts',
  forbidOnly: true,
  retries: 2,
  workers: 1,
  use: {
    ...base.use,
    colorScheme: 'light',
    contextOptions: { ...base.use?.contextOptions, reducedMotion: 'reduce' },
    locale: 'en-US',
    timezoneId: 'UTC',
  },
});
