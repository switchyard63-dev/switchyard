import { existsSync } from 'node:fs';
import { chromium } from '@playwright/test';

/**
 * The one place that decides which browser every check uses, TypeScript and Python alike:
 * CHROME_PATH if it is set, then Playwright's own Chromium if it is installed, then an installed Chrome.
 * Playwright's comes before Chrome because its version is fixed by package-lock.json.
 *
 * @returns {string}
 */
export function chromePath() {
  const asked = process.env['CHROME_PATH'];
  if (asked) return asked;
  const found = [chromium.executablePath(), '/usr/bin/google-chrome'].find((path) => existsSync(path));
  if (!found) throw new Error('No browser found. Run "npx playwright install chromium", or set CHROME_PATH.');
  return found;
}
