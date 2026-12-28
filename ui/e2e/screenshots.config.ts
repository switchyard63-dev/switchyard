import { defineConfig } from '@playwright/test';
import checks from './playwright.config';

export default defineConfig(checks, {
  testMatch: 'screenshots.ts',
  use: { viewport: { width: 1280, height: 800 } },
});
