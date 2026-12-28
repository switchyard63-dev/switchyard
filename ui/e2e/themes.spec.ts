import type { Page } from '@playwright/test';
import { expect, test } from './mock-app';
import { closeSettings, openSettings, openTask, remembered, sidebar, styleOf } from './steps';

test.use({ viewport: { width: 1500, height: 900 } });
test.beforeEach(({ page }) => page.goto('/'));

const neonBase = 'rgb(7, 7, 10)';
const classicBase = 'rgb(10, 10, 10)';
const base = (page: Page) => styleOf(page.locator('body'), 'background-color');
const theme = (page: Page) => page.locator('html').getAttribute('data-theme');
/** How many colours the headings of the Task groups have between them. */
async function headingColours(page: Page): Promise<number> {
  const headings = sidebar(page).getByRole('heading', { level: 2 });
  await expect(headings).toHaveCount(3);
  return new Set(await headings.evaluateAll((all) => all.map((heading) => getComputedStyle(heading).color))).size;
}
async function choose(page: Page, name: RegExp): Promise<void> {
  const themes = (await openSettings(page)).getByRole('radiogroup', { name: 'Theme' });
  const choice = themes.getByRole('radio', { name });
  await choice.click();
  await expect(choice).toBeChecked();
}

test('Spectrum Neon is the first theme, and tells the Task groups apart by colour', async ({ page }) => {
  await openTask(page, 'Add login');
  expect(await theme(page)).toBe('neon');
  expect(await base(page)).toBe(neonBase);
  expect(await headingColours(page)).toBe(3);
  const themes = (await openSettings(page)).getByRole('radiogroup', { name: 'Theme' });
  await expect(themes.locator('label')).toHaveText([/Classic/, /Spectrum Neon/]);
  await expect.poll(() => themes.locator('label').first().locator('.theme-sw i').count()).toBeGreaterThanOrEqual(4);
  await expect(themes.getByRole('radio', { name: /Spectrum Neon/ })).toBeChecked();
  await expect(themes.getByRole('radio', { name: /Classic/ })).not.toBeChecked();
  expect(await styleOf(themes.locator('label').nth(1), 'box-shadow')).not.toBe('none');
});

test('another theme applies at once, stays after a reload, and can be left again', async ({ page }) => {
  await choose(page, /^Classic/);
  await expect.poll(() => theme(page)).toBe('classic');
  expect(await base(page)).toBe(classicBase);
  expect(await headingColours(page)).toBe(1);
  expect(await remembered(page, 'switchyard.theme')).toBe('classic');
  await closeSettings(page);

  await page.reload();
  await expect(sidebar(page)).toBeVisible();
  expect(await theme(page)).toBe('classic');
  expect(await base(page)).toBe(classicBase);

  await choose(page, /^Spectrum Neon/);
  await expect.poll(() => base(page)).toBe(neonBase);
  expect(await theme(page)).toBe('neon');
});

test('a saved theme that no longer exists gives Neon', async ({ page }) => {
  await page.evaluate(() => localStorage.setItem('switchyard.theme', 'nonsense'));
  await page.reload();
  await expect(sidebar(page)).toBeVisible();
  expect(await theme(page)).toBe('neon');
  expect(await base(page)).toBe(neonBase);
});
