import type { Page } from '@playwright/test';
import { expect, test } from './mock-app';
import { openTask, place, remembered, taskRow } from './steps';

// Dragging with a real pointer. The same without dragging is in keyboard.spec.ts.

test.use({ viewport: { width: 1500, height: 900 } });
test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await openTask(page, 'Add login');
});

const panes = (page: Page) => page.locator('[data-pane]');
const hint = (page: Page) => page.locator('sy-drop-preview');
const firstWidth = async (page: Page) => (await place(panes(page).first())).width;
const isStyledForDragging = (page: Page) => page.evaluate(() => document.body.classList.contains('dragging-any'));

/** Drags from a point to another, and holds it there. */
async function dragTo(page: Page, from: { x: number; y: number }, x: number, y: number): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 30, from.y + 10, { steps: 3 });
  await page.mouse.move(x, y, { steps: 10 });
}
/** Splits the page: "Add login" on the left, "Order export" on the right. */
async function split(page: Page): Promise<void> {
  const row = await place(taskRow(page, 'Order export'));
  const pane = await place(panes(page).first());
  await dragTo(page, { x: row.x + 40, y: row.y + 10 }, pane.x + pane.width - 30, pane.y + 400);
  await expect(hint(page)).toHaveCount(1);
  await page.mouse.up();
  await expect(panes(page)).toHaveCount(2);
  await expect(hint(page)).toHaveCount(0);
}
async function grabFirstHeader(page: Page): Promise<{ x: number; y: number }> {
  const header = await place(page.locator('.phead').first());
  return { x: header.x + 60, y: header.y + 8 };
}

test('a Task dragged to the edge of a pane shows where it would land, and splits the page', async ({ page }) => {
  await split(page);
  await expect(panes(page).nth(0).getByRole('heading', { level: 1 })).toContainText('Add login');
  await expect(panes(page).nth(1).getByRole('heading', { level: 1 })).toContainText('Order export');

  // A pane can be dragged by its header as well.
  const right = await place(panes(page).nth(1));
  await dragTo(page, await grabFirstHeader(page), right.x + right.width - 20, right.y + 300);
  await expect(hint(page)).toHaveCount(1);
  await page.mouse.up();
  await expect(panes(page).nth(0).getByRole('heading', { level: 1 })).toContainText('Order export');
  await expect(panes(page).nth(1).getByRole('heading', { level: 1 })).toContainText('Add login');
});

test('the divider follows the pointer, is saved when it is let go, and comes back after a reload', async ({ page }) => {
  await split(page);
  const saved = () => remembered(page, 'switchyard.tree');
  const before = await saved();
  const start = await firstWidth(page);
  const divider = await place(page.getByRole('main').getByRole('separator', { name: /^Divider between/ }));
  const y = divider.y + 200;
  await page.mouse.move(divider.x + divider.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(divider.x - 150, y, { steps: 5 });
  await expect.poll(() => firstWidth(page)).toBeLessThan(start - 100);
  expect(await saved()).toBe(before);

  await page.mouse.up();
  await expect.poll(saved).not.toBe(before);
  const chosen = await firstWidth(page);
  await page.mouse.move(divider.x + 200, y);
  expect(await firstWidth(page)).toBe(chosen);

  await page.reload();
  await expect(panes(page)).toHaveCount(2);
  expect(Math.abs((await firstWidth(page)) - chosen)).toBeLessThan(2);
});

test('a drag that the system cuts short leaves nothing behind', async ({ page }) => {
  await split(page);
  const header = await grabFirstHeader(page);
  await dragTo(page, header, header.x + 60, header.y + 92);
  await expect.poll(() => isStyledForDragging(page)).toBe(true);
  await expect(page.locator('.dragghost')).toHaveCount(1);
  await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointercancel')));
  await expect.poll(() => isStyledForDragging(page)).toBe(false);
  await expect(page.locator('.dragghost')).toHaveCount(0);
  await expect(hint(page)).toHaveCount(0);
  await page.mouse.up();
});
