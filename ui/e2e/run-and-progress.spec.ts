import type { Locator, Page } from '@playwright/test';
import { expect, test } from './mock-app';
import { watchCommands } from './states';
import { openTab, openTask, place } from './steps';

// Three tabs of the side panel: Run, Progress and Repos.

test.use({ viewport: { width: 1500, height: 900 } });
test.beforeEach(({ page }) => page.goto('/'));

test.describe('Run', () => {
  /** The first repo in the tab, with its commands. */
  const openRun = async (page: Page) => {
    const panel = await openTab(page, 'Run');
    return panel.locator('sy-run-repo').filter({ has: page.getByRole('heading', { name: 'web-ui' }) });
  };
  const setup = (repo: Locator) => repo.getByLabel('Set up once');
  const commands = (repo: Locator) => repo.getByLabel('Run every time');
  const press = (repo: Locator, name: string) => repo.getByRole('button', { name, exact: true }).click();

  test('a command found in the project can be edited and started without saving it first', async ({ page }) => {
    await openTask(page, 'Add login');
    const repo = await openRun(page);
    await expect(commands(repo)).toHaveValue(/\S/);
    await expect(repo.getByText(/Edit it if needed, then press Start/)).toBeVisible();
    const start = repo.getByRole('button', { name: 'Start', exact: true });
    await expect(start).toBeEnabled();
    await commands(repo).fill('npm run dev:custom');
    await expect(start).toBeEnabled();
    await start.click();
    await expect(repo.getByText(/running on|running$/)).toHaveCount(1);
    await expect(commands(repo)).toHaveValue('npm run dev:custom');
    await expect(repo.getByRole('button', { name: 'Save' })).toHaveCount(0);
  });

  test('a repo that runs without an address of its own shows the one it is running on', async ({ page }) => {
    await openTask(page, 'Add login');
    const repo = await openRun(page);
    await commands(repo).fill('ng serve');
    await repo.getByLabel('Browser address').fill('');
    await press(repo, 'Save');
    await expect(repo.getByRole('button', { name: 'Save' })).toHaveCount(0);
    await press(repo, 'Start');
    // In grey: it is not a setting, so it is not saved.
    const address = repo.getByLabel('Browser address');
    await expect(address).toHaveAttribute('placeholder', /^http:\/\/localhost:\d+/);
    await expect(address).toHaveValue('');
  });

  test('set up and run take several commands, in boxes that show them all', async ({ page }) => {
    await openTask(page, 'Add login');
    const repo = await openRun(page);
    for (const box of [setup(repo), commands(repo)]) {
      // Room for the example inside it.
      expect((await place(box)).height).toBeGreaterThanOrEqual(50);
      expect(await box.evaluate((el: HTMLTextAreaElement) => el.rows)).toBeGreaterThanOrEqual(3);
    }
    await expect(repo.getByLabel('Browser address')).toBeVisible();
    const lines = ['pnpm install', 'pnpm build', 'pnpm lint', 'pnpm test', 'pnpm run dev'].join('\n');
    await setup(repo).fill('pnpm install');
    await commands(repo).fill(lines);
    await expect(repo.getByRole('button', { name: 'Save' })).toHaveCount(1);
    await expect.poll(() => commands(repo).evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
    await press(repo, 'Start');
    await expect(repo.getByRole('button', { name: 'Stop', exact: true })).toBeVisible();
    await expect(setup(repo)).toHaveValue('pnpm install');
    await expect(commands(repo)).toHaveValue(lines);
    await press(repo, 'Stop');
    await expect(repo.getByRole('button', { name: 'Set up again' })).toBeVisible();
  });
});

test.describe('Progress', () => {
  test('follows the plan of the agent when there is one', async ({ page }) => {
    await openTask(page, 'Add login');
    const panel = await openTab(page, 'Progress');
    await expect(panel.getByText(/Follows the agent's own plan/)).toBeVisible();
    await expect(panel.getByRole('list', { name: 'Steps' }).getByRole('listitem')).toHaveCount(5);
    await expect(panel.getByText(/Read from/)).toHaveCount(0);
  });

  test('comes from the ticket files otherwise, and a step opens its file', async ({ page }) => {
    const opened = await watchCommands(page, 'openFile');
    await openTask(page, 'Fix footer');
    const panel = await openTab(page, 'Progress');
    const steps = panel.getByRole('list', { name: 'Steps' }).getByRole('listitem');
    await expect(steps).toHaveCount(3);
    await expect(steps.filter({ hasText: 'Done:' })).toHaveCount(1);
    await expect(panel.locator('[aria-current="step"]')).toHaveText(/Centre the copyright line/);
    await expect(panel.getByText(/Read from the ticket files/)).toBeVisible();
    await expect(panel).toContainText('.scratch/footer');
    await expect(page.getByRole('tab', { name: 'Progress 1/3' })).toBeVisible();
    // Files say nothing about time.
    await expect(panel.getByText(/Time estimate|About .* left/)).toHaveCount(0);

    await steps.first().getByRole('button').click();
    await expect.poll(opened).toEqual([['openFile', { taskId: 't3', path: '.scratch/footer/1-links.md', line: 1 }]]);
    await expect(page.getByRole('button', { name: /^Dismiss/ })).toHaveCount(0);
  });
});

test('the cards of the Repos tab line up', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 900 });
  await openTask(page, 'Add login');
  const panel = await openTab(page, 'Repos');
  const cards = panel.locator('.rc');
  await expect(panel.getByRole('heading', { level: 2 })).toHaveText([
    'web-ui',
    'orders-api',
    'orders-db',
    'shop-db',
    'Design folder',
    'Database',
    'Task',
  ]);
  const sides = (all: Locator) =>
    all.evaluateAll((els) =>
      els.map((el) => el.getBoundingClientRect()).map(({ left, right }) => [Math.round(left), Math.round(right)]),
    );
  const distinct = (values: unknown[]) => new Set(values.map(String)).size;
  expect(distinct(await sides(cards))).toBe(1);

  const card = cards.first();
  const labels = (await sides(card.getByRole('term'))).map(([left]) => left);
  const values = (await sides(card.getByRole('definition'))).map(([left]) => left);
  expect(labels.length).toBeGreaterThanOrEqual(2);
  expect(distinct(labels)).toBe(1);
  expect(distinct(values)).toBe(1);
  expect(values[0]).toBeGreaterThan(labels[0]! + 40);

  const [left, right] = await card.evaluate((el) => {
    const outside = el.getBoundingClientRect();
    const inside = el.firstElementChild!.getBoundingClientRect();
    return [inside.left - outside.left, outside.right - inside.right];
  });
  for (const padding of [left, right]) {
    expect(padding).toBeGreaterThanOrEqual(10);
    expect(padding).toBeLessThanOrEqual(16);
  }
  expect(Math.abs(left - right)).toBeLessThan(3);

  const header = (name: string) => panel.locator('header').filter({ has: page.getByRole('heading', { name }) });
  await expect(header('web-ui').getByRole('button')).toHaveText([/Open folder/, /Repo/, /Instructions/]);
  await expect(header('Design folder').getByRole('button', { name: 'Change' })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Discard task' })).toBeVisible();
});
