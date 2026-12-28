import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from './mock-app';
import { messages, openPage, openTab, openTask } from './steps';

// The product-page screenshots, 1280 x 800, taken from the mock build with its fake data, so no real code, paths or names appear.
//   npm run build:mock && npm run screenshots
// They go to marketplace/screenshots, or to the folder in SCREENSHOTS_DIR. Not part of the checks: see screenshots.config.ts.

const folder = process.env['SCREENSHOTS_DIR'] ?? join(__dirname, '../../marketplace/screenshots');
mkdirSync(folder, { recursive: true });

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible();
});

async function shoot(page: Page, name: string): Promise<void> {
  // It says that this is the mock.
  await page.addStyleTag({ content: 'footer.status { visibility: hidden }' });
  await page.mouse.move(0, 0);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(folder, name) });
}

test('board', async ({ page }) => {
  await expect(page.locator('.cols .col')).toHaveCount(4);
  await shoot(page, '1-board.png');
});

test('task chat', async ({ page }) => {
  await openTask(page, 'Order export');
  await expect(page.getByRole('tabpanel', { name: 'Changes' })).toContainText('17 files changed');
  await shoot(page, '2-task-chat.png');
});

test('review comments', async ({ page }) => {
  await openTask(page, 'Order export');
  await expect(await openTab(page, 'Review')).toContainText('Missing null check');
  await shoot(page, '3-review.png');
});

test('merge requests', async ({ page }) => {
  await openPage(page, 'Reviews');
  await expect(page.getByRole('article').first()).toContainText('17 files changed');
  await shoot(page, '4-merge-requests.png');
});

test('new task', async ({ page }) => {
  await page.getByRole('button', { name: 'New task', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'New task' });
  await dialog.getByLabel('Ticket id or short name').fill('TB-103');
  await dialog.getByLabel('Title (becomes the branch name)').fill('Add order history page');
  await expect(dialog.getByRole('group', { name: 'Repos' })).toContainText('web-ui');
  await shoot(page, '5-new-task.png');
});

test('stats', async ({ page }) => {
  await openPage(page, 'Project stats', 'Stats');
  for (const name of ['Weekly', 'Line']) await page.getByRole('main').getByRole('radio', { name }).click();
  await expect(page.locator('sy-chart polyline')).toHaveCount(3);
  await page.getByRole('heading', { name: 'Usage over time' }).scrollIntoViewIfNeeded();
  await shoot(page, '6-stats.png');
});

test('models', async ({ page }) => {
  await openTask(page, 'Order export');
  const panel = await openTab(page, 'Models');
  await expect(panel.locator('sy-model-card')).not.toHaveCount(0);
  await expect(messages(page).last()).toBeVisible();
  await shoot(page, '7-models.png');
});
