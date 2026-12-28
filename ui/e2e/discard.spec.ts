import { expect, test } from './mock-app';
import { refuse, watchCommands } from './states';
import { openTab, openTask, taskRow } from './steps';

// The question itself and its keys are in task-view.spec.ts and keyboard-dialogs.spec.ts.

test.use({ viewport: { width: 1500, height: 900 } });

test('a discard that fails stays on the Task and says why', async ({ page }) => {
  await page.goto('/');
  await refuse(page, 'discardTask', 'The worktree is locked');
  await openTask(page, 'Order export');
  const panel = await openTab(page, 'Repos');
  await panel.getByRole('button', { name: 'Discard task' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Discard', exact: true }).click();
  await expect(page.getByRole('group', { name: 'Messages' })).toContainText('The worktree is locked');
  await expect(panel.getByRole('button', { name: 'Discard task' })).toBeEnabled();
});

test('one discard is sent for the named Task, also on a double click, and the board shows', async ({ page }) => {
  await page.goto('/');
  const sent = await watchCommands(page, 'discardTask');
  // A question that was left open on another Task counts for nothing here.
  await openTask(page, 'Add login');
  await (await openTab(page, 'Repos')).getByRole('button', { name: 'Discard task' }).click();
  await expect(page.getByRole('dialog', { name: 'Discard TB-101 Add login?' })).toBeVisible();
  await page.keyboard.press('Escape');
  await openTask(page, 'Order export');
  await page.getByRole('button', { name: 'Discard task' }).click();
  expect(await sent()).toEqual([]);
  const question = page.getByRole('dialog', { name: 'Discard TB-102 Order export?' });
  await question.getByRole('button', { name: 'Discard', exact: true }).dblclick();
  await expect(page.getByRole('main').getByRole('heading', { level: 1, name: 'Shop' })).toBeVisible();
  expect(await sent()).toEqual([['discardTask', { taskId: 't2' }]]);
  await expect(taskRow(page, 'Add login')).toBeVisible();
});
