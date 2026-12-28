import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

// The script Design Mode puts into the page of the user's own app. With Select on, a click picks an element and does not reach the page.
// With Select off, the page has to work as if the script were not there.

const source = readFileSync(join(__dirname, '../../src/main/resources/design/picker.js'), 'utf8');

interface PickerWindow {
  clicked?: number;
  msgs?: string[];
  __pickerSetEnabled(on: boolean): void;
}

/** A page of the user's app, with the script in it the way DesignMode in the plugin fills it in. */
async function show(page: Page, select: boolean): Promise<void> {
  await page.setContent(`
    <button onclick="window.clicked = (window.clicked || 0) + 1">Go</button>
    <a href="#next">link</a>`);
  await page.evaluate(
    source.replace('__BRIDGE__', '(window.msgs = window.msgs || []).push(msg);').replace('__ENABLED__', String(select)),
  );
}
const turnSelect = (page: Page, on: boolean) =>
  page.evaluate((o) => (window as unknown as PickerWindow).__pickerSetEnabled(o), on);
const clicks = (page: Page) => page.evaluate(() => (window as unknown as PickerWindow).clicked ?? 0);
const reports = (page: Page) => page.evaluate(() => (window as unknown as PickerWindow).msgs?.length ?? 0);
const outline = (page: Page, role: 'button' | 'link') => page.getByRole(role).evaluate((el) => el.style.outline);

test('with Select on, a click is reported and does not reach the page', async ({ page }) => {
  await show(page, true);
  await page.getByRole('button').hover();
  expect(await outline(page, 'button')).toContain('solid');
  await page.getByRole('button').click();
  expect(await clicks(page)).toBe(0);
  expect(await reports(page)).toBe(1);
});

test('with Select turned off, the page works normally until it is turned on again', async ({ page }) => {
  await show(page, true);
  await page.getByRole('button').hover();
  await turnSelect(page, false);
  expect(await outline(page, 'button')).toBe('');
  await page.getByRole('link').hover();
  expect(await outline(page, 'link')).toBe('');
  await page.getByRole('button').click();
  expect(await clicks(page)).toBe(1);
  await page.getByRole('link').click();
  expect(await page.evaluate(() => location.hash)).toBe('#next');
  expect(await reports(page)).toBe(0);

  await turnSelect(page, true);
  await page.getByRole('button').click();
  expect(await clicks(page)).toBe(1);
  expect(await reports(page)).toBe(1);
});

test('a page that loads with Select off starts with it off', async ({ page }) => {
  await show(page, false);
  await page.getByRole('button').click();
  expect(await clicks(page)).toBe(1);
  expect(await reports(page)).toBe(0);
});
