import { defineConfig } from '@playwright/test';
import base from '../playwright.config';

export default defineConfig({
  ...base,
  testDir: '.',
  globalSetup: '../global-setup.ts',
  globalTeardown: undefined,
  reporter: './reporter.ts',
  retries: 0,
  workers: 1,
});
