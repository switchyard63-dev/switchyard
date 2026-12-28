import type { Locator, Page } from '@playwright/test';
import { expect, test } from './mock-app';
import { openPage, place, sidebar, styleOf } from './steps';

test.use({ viewport: { width: 1500, height: 900 } });
test.beforeEach(({ page }) => page.goto('/'));

const lanes = (page: Page) => page.getByRole('main').locator('.cols .col');

test('the four lanes of the board fill one row, and wrap only on a narrow window', async ({ page }) => {
  await page.setViewportSize({ width: 1900, height: 700 });
  await expect(lanes(page)).toHaveCount(4);
  const rows = async () => new Set((await places(lanes(page))).map((lane) => Math.round(lane.y))).size;
  await expect.poll(rows).toBe(1);
  const last = (await places(lanes(page)))[3]!;
  expect(last.x + last.width).toBeGreaterThan(1800);
  await page.setViewportSize({ width: 1000, height: 700 });
  await expect.poll(rows).toBeGreaterThan(1);
});

test('nothing spills out of a card on the Dashboard, and its dot is the one of the Task list', async ({ page }) => {
  await openPage(page, 'Dashboard');
  const cards = page.getByRole('list', { name: 'Ongoing tasks' }).locator('.db-card');
  await expect(cards).toHaveCount(2);
  for (const card of await cards.all()) {
    const outside = await place(card);
    const now = await place(card.locator('.db-now'));
    expect(now.x + now.width).toBeLessThanOrEqual(outside.x + outside.width + 1);
  }
  // A misspelt colour variable would leave a dot see-through.
  const dot = (title: string) => cards.filter({ hasText: title }).locator('.cover .dot');
  for (const title of ['Order export', 'Add login'])
    expect(await styleOf(dot(title), 'background-color'), title).not.toBe('rgba(0, 0, 0, 0)');
  // Of these two only the one that waits has a plain dot in the list: work in progress is drawn there as a spinner.
  const listed = sidebar(page).locator('.trow', { hasText: 'Order export' }).locator('.dot').first();
  expect(await styleOf(dot('Order export'), 'background-color')).toBe(await styleOf(listed, 'background-color'));
});

test('the Workspace menu has a background of its own, and works with the mouse', async ({ page }) => {
  const menu = page.getByRole('combobox', { name: 'Workspace' });
  const list = page.getByRole('listbox', { name: 'Workspace' });
  await menu.click();
  await expect(list.getByRole('option')).toHaveCount(2);
  // The box around the list may be the one that is drawn.
  const drawn = page.locator('.wsm-l');
  expect(await styleOf(drawn, 'background-color')).not.toMatch(/, 0\)|transparent/);
  expect(parseFloat(await styleOf(drawn, 'border-top-width'))).toBeGreaterThanOrEqual(1);
  await page.mouse.click(900, 600);
  await expect(list).toHaveCount(0);
  await expect(menu).toHaveText('Shop');

  await menu.click();
  await list.getByRole('option', { name: 'Internal tools' }).click();
  await expect(list).toHaveCount(0);
  await expect(menu).toHaveText('Internal tools');
});

const places = async (all: Locator) => Promise.all((await all.all()).map(place));
