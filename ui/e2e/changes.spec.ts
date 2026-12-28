import type { Locator, Page } from '@playwright/test';
import { expect, test } from './mock-app';
import { openPage, openTask, place, remembered } from './steps';

// The changed files, in the side panel of a Task and on Reviews.

test.use({ viewport: { width: 1500, height: 900 } });
test.beforeEach(({ page }) => page.goto('/'));

const layouts = ['List', 'Change', 'Type', 'Kind', 'Folders'];
const files = (within: Locator) => within.locator('sy-changed-files').getByRole('button');
const choose = (within: Locator, layout: string) => within.getByRole('radio', { name: layout, exact: true }).click();
/** The line above a group or a folder, which opens and closes it. */
const groups = (within: Locator) => within.locator('.chv-g, .chv-tree').locator('sy-group-button').getByRole('button');

test.describe('in the Changes tab', () => {
  const changes = (page: Page) => page.getByRole('tabpanel', { name: 'Changes' });
  /** A repo with its files. */
  const repo = (page: Page, name: string) =>
    changes(page)
      .locator('.chv-repo')
      .filter({ has: page.getByRole('heading', { level: 2, name }) });
  /** A group of a repo, with its files. */
  const group = (page: Page, of: string, name: string) =>
    repo(page, of)
      .locator('.chv-g')
      .filter({ has: page.locator('sy-group-button b').getByText(new RegExp(`^${name}`)) });

  test.beforeEach(({ page }) => openTask(page, 'Add login'));

  test('every layout keeps the files under their own repo', async ({ page }) => {
    await expect(changes(page).getByRole('radio', { name: 'Folders' })).toBeChecked();
    await expect(changes(page).getByRole('heading', { level: 2 })).toHaveCount(2);
    for (const layout of layouts) {
      await choose(changes(page), layout);
      await expect(changes(page).getByRole('radio', { name: layout, exact: true })).toBeChecked();
      await expect(files(changes(page)), layout).toHaveCount(17);
      await expect(files(repo(page, 'web-ui')), layout).toHaveCount(12);
      await expect(files(repo(page, 'orders-api')), layout).toHaveCount(5);
      await expect(files(repo(page, 'orders-api')).filter({ hasText: 'ExportController' }), layout).toHaveCount(1);
    }
    expect(await remembered(page, 'switchyard.changesView')).toBe('tree');
  });

  test('the files are grouped by what happened to them, by language and by kind', async ({ page }) => {
    const labels = (name: string) => repo(page, name).locator('.chv-g sy-group-button b');
    await choose(changes(page), 'Change');
    await expect(labels('web-ui')).toHaveText(['Added', 'Modified', 'Deleted']);
    const deleted = files(repo(page, 'web-ui')).filter({ hasText: 'legacy-export.ts' });
    await expect(deleted.locator('.nm, .fn').first()).toHaveCSS('text-decoration-line', 'line-through');

    await choose(changes(page), 'Type');
    await expect(repo(page, 'web-ui')).toContainText('TypeScript');
    await expect(repo(page, 'orders-api')).toContainText('C#');
    await expect(repo(page, 'web-ui')).not.toContainText('C#');

    await choose(changes(page), 'Kind');
    for (const [name, kind, file] of [
      ['web-ui', 'Tests', 'export.component.spec.ts'],
      ['orders-api', 'Tests', 'CsvWriterTests.cs'],
      ['web-ui', 'Documentation', 'exporting.md'],
      ['web-ui', 'Config', 'package.json'],
      ['orders-api', 'Code', 'ExportController.cs'],
    ] as const)
      await expect(files(group(page, name, kind)).filter({ hasText: file }), `${file} is ${kind}`).toHaveCount(1);
  });

  test('folders that hold only one folder are joined, and all can be closed and opened at once', async ({ page }) => {
    await expect(repo(page, 'orders-api').getByRole('button', { name: /^src\/Orders\.Api\// })).toBeVisible();
    await expect(changes(page)).not.toContainText('node_modules');

    const collapse = changes(page).getByRole('button', { name: 'Collapse all' });
    const expand = changes(page).getByRole('button', { name: 'Expand all' });
    await collapse.click();
    // What lies outside every folder stays.
    await expect(files(changes(page))).toHaveCount(2);
    await expand.click();
    await expect(files(changes(page))).toHaveCount(17);

    // They belong to the summary: below the choice of layout, above the first repo.
    const button = await place(collapse);
    const layout = await place(changes(page).getByRole('radiogroup', { name: 'Changes layout' }));
    expect(button.y).toBeGreaterThanOrEqual(layout.y + layout.height);
    const first = await place(changes(page).getByRole('heading', { level: 2 }).first());
    expect(button.y + button.height).toBeLessThanOrEqual(first.y);
  });

  test('the files can be filtered, and a repo closed', async ({ page }) => {
    const filter = changes(page).getByRole('textbox', { name: 'Filter changed files' });
    await filter.fill('spec');
    await expect(files(changes(page))).toHaveText([/export\.component\.spec\.ts/]);
    await expect(files(repo(page, 'web-ui'))).toHaveCount(1);
    await expect(changes(page).getByRole('heading', { level: 2 })).toHaveCount(1);
    await filter.fill('zzzz');
    await expect(changes(page)).toContainText('No changed files match.');
    await filter.fill('');
    await expect(files(changes(page))).toHaveCount(17);

    await changes(page)
      .getByRole('button', { name: /^web-ui/ })
      .click();
    await expect(files(repo(page, 'web-ui'))).toHaveCount(0);
    await expect(files(repo(page, 'orders-api'))).toHaveCount(5);
  });
});

test.describe('on Reviews', () => {
  const task = (page: Page) =>
    page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'TB-101 Add login' }) });
  const repo = (page: Page, name: string) =>
    task(page)
      .locator('sy-repo-review')
      .filter({ has: page.getByRole('heading', { name }) });

  test('the page scrolls inside itself, down to the last button', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 520 });
    await openPage(page, 'Reviews');
    const last = page.getByRole('button', { name: 'Push for review' }).last();
    await expect(last).not.toBeInViewport();
    const heading = page.getByRole('heading', { level: 1 });
    await heading.hover();
    await page.mouse.wheel(0, 20_000);
    await expect(last).toBeInViewport({ ratio: 1 });
    // The window itself has not scrolled, so the rail and the tabs are still there.
    expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight && scrollY === 0)).toBe(true);
    await expect(page.getByRole('navigation', { name: 'Pages' })).toBeInViewport({ ratio: 1 });
  });

  test('a repo has the same five layouts, under one heading', async ({ page }) => {
    await openPage(page, 'Reviews');
    const web = repo(page, 'web-ui');
    await expect(web.getByRole('heading')).toHaveCount(1);
    await expect(web.getByRole('radiogroup', { name: 'Changes layout' }).locator('label')).toHaveText(layouts);

    await choose(web, 'List');
    await expect(files(web).filter({ hasText: 'src/app.ts' })).toHaveCount(1);
    await expect(groups(web)).toHaveCount(0);
    await expect(web.getByRole('button', { name: 'Expand all' })).toHaveCount(0);
    for (const [layout, shows] of [
      ['Change', /Added/],
      ['Type', /TypeScript/],
      ['Kind', /Documentation/],
      ['Folders', /src\//],
    ] as const) {
      await choose(web, layout);
      await expect(groups(web).filter({ hasText: shows }), layout).not.toHaveCount(0);
      await expect(web.getByRole('button', { name: 'Expand all' }), layout).toBeVisible();
      await expect(web.getByRole('button', { name: 'Collapse all' }), layout).toBeVisible();
    }

    await choose(web, 'Change');
    await expect(groups(web)).toHaveCount(3);
    await web.getByRole('button', { name: 'Collapse all' }).click();
    await expect(files(web)).toHaveCount(0);
    for (const line of await groups(web).all()) await expect(line).toHaveAttribute('aria-expanded', 'false');
    await web.getByRole('button', { name: 'Expand all' }).click();
    await expect(files(web)).toHaveCount(12);
    await web.getByRole('textbox', { name: 'Filter changed files in web-ui' }).fill('zzz-nothing');
    await expect(files(web)).toHaveCount(0);
    await expect(files(repo(page, 'orders-api'))).toHaveCount(5);
  });

  test('a Task shows what it changed in all, which is the sum of its repos', async ({ page }) => {
    await openPage(page, 'Reviews');
    await expect(task(page)).toContainText(/17 files changed in 2 repos\s*\+560 -262/);
    await expect(repo(page, 'web-ui')).toContainText(/12 files changed\s*\+324 -117\s*5 added 6 modified 1 deleted/);
    await expect(repo(page, 'orders-api')).toContainText(/5 files changed\s*\+236 -145/);
    const message = await place(task(page).getByRole('textbox', { name: /^Commit message/ }));
    expect(message.width).toBeGreaterThan(300);
  });

  test('the layout chosen here is the one the Changes tab uses', async ({ page }) => {
    await openPage(page, 'Reviews');
    await choose(repo(page, 'web-ui'), 'Kind');
    await openTask(page, 'Add login');
    const panel = page.getByRole('tabpanel', { name: 'Changes' });
    await expect(panel.getByRole('radio', { name: 'Kind' })).toBeChecked();
  });

  test('a Task is pushed, checked, and leaves the list once it has merged', async ({ page }) => {
    await openPage(page, 'Reviews');
    await expect(task(page)).toContainText('switchyard/tb-101');
    await expect(task(page)).toContainText('Not pushed');
    const check = task(page).getByRole('button', { name: 'Check merge status' });
    await expect(check).toBeDisabled();
    await task(page).getByRole('button', { name: 'Push for review' }).click();
    // Two repos had changes. The third is passed over.
    await expect(task(page).getByRole('button', { name: 'Open merge request' })).toHaveCount(2);
    await expect(task(page).getByText('In review', { exact: true })).not.toHaveCount(0);
    await expect(repo(page, 'orders-db')).toContainText('No changes');
    await check.click();
    await expect(task(page)).toHaveCount(0);
    await expect(page.getByRole('article')).toHaveCount(1);
  });
});
