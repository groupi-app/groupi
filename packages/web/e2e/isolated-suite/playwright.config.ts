import { defineConfig } from '@playwright/test';
import base from '../playwright.config';

export default defineConfig({
  ...base,
  testDir: '../specs',
  globalSetup: '../global-setup.ts',
  globalTeardown: undefined,
  reporter: './reporter.ts',
  forbidOnly: true,
  retries: 2,
  metadata: { hydrationDiagnostics: true, isolatedProductionStack: true },
  workers: 1,
});
