import { defineConfig } from '@playwright/test';
import { chromePath } from './chrome.mjs';

export default defineConfig({
  testDir: '.',
  outputDir: '../dist/playwright',
  fullyParallel: true,
  forbidOnly: !!process.env['CI'],
  // A check that passes only on a second try is a bug to fix, so nothing is retried.
  retries: 0,
  workers: 2,
  reporter: 'list',
  use: {
    launchOptions: { executablePath: chromePath() },
    // Tall enough that nothing scrolls. axe skips what is scrolled out of view, and that would depend on the fonts installed.
    viewport: { width: 1500, height: 2400 },
    locale: 'en-GB',
    timezoneId: 'Europe/London',
    contextOptions: { reducedMotion: 'reduce' },
  },
});
