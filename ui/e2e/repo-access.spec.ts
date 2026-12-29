import { expect, test } from './mock-app';
import { refuse, watchCommands } from './states';
import { openTab, openTask } from './steps';

test.use({ viewport: { width: 1500, height: 900 } });

const access = (panel: import('@playwright/test').Locator) =>
  panel.getByRole('group', { name: 'How this Task uses the repo' });

test('every repo of a Task can be switched between Edit, Read only and Skip, except the primary one', async ({ page }) => {
  await page.goto('/');
  await openTask(page, 'Add login');
  const panel = await openTab(page, 'Repos');
  const switches = access(panel);
  const before = await switches.count();
  expect(before).toBeGreaterThan(2);
  // The primary repo has to stay editable.
  await expect(switches.first().getByRole('button', { name: 'Edit' })).toHaveAttribute('aria-pressed', 'true');
  await expect(switches.first().getByRole('button', { name: 'Skip' })).toBeDisabled();

  const sent = await watchCommands(page, 'setTaskRepoMode');
  await switches.nth(1).getByRole('button', { name: 'Skip' }).click();
  await expect(panel.getByText('skipped', { exact: true })).toHaveCount(1);
  await expect(access(panel)).toHaveCount(before);

  await panel.getByText('skipped', { exact: true }).locator('xpath=ancestor::section').getByRole('button', { name: 'Read only' }).click();
  await expect(panel.getByText('skipped', { exact: true })).toHaveCount(0);
  await expect(panel.getByText('read-only', { exact: true })).toHaveCount(2);
  const commands = await sent();
  expect(commands.map(([type, body]) => [type, (body as { mode: string }).mode])).toEqual([
    ['setTaskRepoMode', 'skip'],
    ['setTaskRepoMode', 'read'],
  ]);
});

test('a refused change says why and leaves the repo as it was', async ({ page }) => {
  await page.goto('/');
  await refuse(page, 'setTaskRepoMode', 'shop-api has changes that are not committed. Commit or discard them first, so nothing is lost.');
  await openTask(page, 'Add login');
  const panel = await openTab(page, 'Repos');
  await access(panel).nth(1).getByRole('button', { name: 'Skip' }).click();
  await expect(page.getByRole('group', { name: 'Messages' })).toContainText('not committed');
  await expect(access(panel).nth(1).getByRole('button', { name: 'Edit' })).toHaveAttribute('aria-pressed', 'true');
});
