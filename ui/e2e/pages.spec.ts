import type { Page } from '@playwright/test';
import { expect, test } from './mock-app';

// Addresses, history and focus, with the browser's own Back and reload.

const heading = (page: Page, name: string | RegExp) => page.getByRole('main').getByRole('heading', { level: 1, name });
const row = (page: Page, title: string) =>
  page.getByRole('complementary', { name: 'Workspace and Tasks' }).getByRole('button', { name: title });
const rail = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Pages' }).getByRole('button', { name, exact: true });

test.beforeEach(({ page }) => page.goto('/'));

test('Back and reload return to the page and the Task they left', async ({ page }) => {
  await row(page, 'Add login').click();
  await expect(heading(page, /Add login/)).toBeFocused();
  await expect(page).toHaveURL(/#\/tasks\/[^/]+$/);
  await expect(page).toHaveTitle(/Add login · Switchyard$/);
  const task = page.url();
  await row(page, 'Order export').click();
  await expect(heading(page, /Order export/)).toBeFocused();
  await rail(page, 'Reviews').click();
  await expect(page).toHaveURL(/#\/reviews$/);
  await expect(heading(page, 'Reviews')).toBeFocused();
  await expect(page).toHaveTitle('Reviews · Switchyard');

  await page.reload();
  await expect(heading(page, 'Reviews')).toBeVisible();
  await page.goBack();
  await expect(heading(page, /Order export/)).toBeFocused();
  await page.goBack();
  await expect(heading(page, /Add login/)).toBeVisible();
  await expect(page).toHaveURL(task);
  await page.reload();
  await expect(heading(page, /Add login/)).toBeVisible();
  await expect(page.getByRole('tab', { name: 'TB-101', exact: true })).toHaveAttribute('aria-selected', 'true');
  await page.goForward();
  await expect(heading(page, /Order export/)).toBeVisible();
});

test('going from pane to pane does not fill the history', async ({ page }) => {
  await rail(page, 'Dashboard').click();
  await expect(heading(page, 'Dashboard')).toBeVisible();
  await row(page, 'Add login').click();
  await expect(heading(page, /Add login/)).toBeVisible();
  const visits = () => page.evaluate(() => history.length);
  const before = await visits();
  await row(page, 'Order export').click();
  await expect(heading(page, /Order export/)).toBeVisible();
  expect(await visits()).toBe(before + 1);

  await page.getByRole('button', { name: /^Pane menu for/ }).click();
  await page.getByRole('menuitem', { name: 'Split right' }).click();
  await page.getByRole('menuitem', { name: 'TB-101' }).click();
  const panes = page.locator('[data-pane]');
  await expect(panes).toHaveCount(2);
  await expect(page).toHaveTitle(/Add login/);
  for (const [at, title] of [
    [0, /Order export/],
    [1, /Add login/],
    [0, /Order export/],
  ] as const) {
    await panes.nth(at).getByRole('heading', { level: 1 }).click();
    await expect(page).toHaveTitle(title);
  }
  expect(await visits()).toBe(before + 1);
});

test('the address of a Task that is gone leads to the board, and says so', async ({ page }) => {
  // No reload here: by then the address may already be the board's, and the message is not repeated.
  await page.goto('/#/tasks/gone');
  await expect(heading(page, 'Shop')).toBeVisible();
  await expect(page.getByText('That Task no longer exists.', { exact: true }).first()).toBeVisible();
  await expect(page).toHaveURL(/#\/board$/);
});

test('an idle Dashboard asks the plugin for nothing in 30 seconds', async ({ page }) => {
  await page.clock.install();
  await page.goto('/');
  await page.reload();
  await page.clock.runFor(5000);
  await rail(page, 'Dashboard').click();
  await expect(heading(page, /^Dashboard/)).toBeVisible();
  await page.clock.runFor(2000);
  await page.evaluate(() => {
    const seen = window as unknown as {
      asked: string[];
      __mock: { handle(type: string, p: unknown): Promise<unknown> };
    };
    const handle = seen.__mock.handle.bind(seen.__mock);
    seen.asked = [];
    seen.__mock.handle = (type, p) => {
      seen.asked.push(type);
      return handle(type, p);
    };
  });
  await page.clock.runFor(30_000);
  expect(await page.evaluate(() => (window as unknown as { asked: string[] }).asked)).toEqual([]);
  // The wrapper does see a request when there is one.
  await rail(page, 'Project stats').click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { asked: string[] }).asked))
    .toContain('projectStats');
});
