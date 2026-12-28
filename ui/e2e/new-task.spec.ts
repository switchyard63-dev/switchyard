import type { Page } from '@playwright/test';
import { expect, test } from './mock-app';
import type { MockWindow } from './steps';

test.use({ viewport: { width: 1500, height: 900 } });
test.beforeEach(({ page }) => page.goto('/'));

const dialog = (page: Page) => page.getByRole('dialog', { name: 'New task' });
const open = async (page: Page) => {
  await page.getByRole('button', { name: 'New task', exact: true }).click();
  await expect(dialog(page)).toBeVisible();
};
const edit = (page: Page, repo: string) =>
  dialog(page)
    .getByRole('radiogroup', { name: `Use of ${repo}` })
    .getByRole('radio', { name: 'Edit', exact: true })
    .click();

test('the branch is named from the title, and a repo can start from another one', async ({ page }) => {
  await open(page);
  await dialog(page).getByLabel('Ticket id or short name').fill('PROJ-7');
  await dialog(page).getByLabel('Title (becomes the branch name)').fill('Add CSV export!');
  await edit(page, 'web-ui');
  const base = dialog(page).getByRole('combobox', { name: 'Base branch for web-ui' });
  await expect(base.getByRole('option', { name: 'origin/release/2.4' })).toBeAttached();
  await base.selectOption({ label: 'origin/release/2.4' });
  await expect(base).toHaveValue('release/2.4');
  await expect(dialog(page).getByText('Add-CSV-export')).toBeVisible();
  await expect(dialog(page).getByText(/fixed once the task is created/)).toBeVisible();
});

test('a repo without commits says so only when it is chosen, and gets its first commit there', async ({ page }) => {
  await page.getByRole('combobox', { name: 'Workspace' }).click();
  await page.getByRole('option', { name: 'Internal tools' }).click();
  await open(page);
  const problem = dialog(page).getByText(/admin-portal has no commits yet/);
  await expect(dialog(page).getByRole('radiogroup', { name: 'Use of admin-portal' })).toBeVisible();
  await expect(problem).toHaveCount(0);
  await edit(page, 'admin-portal');
  await expect(problem).toBeVisible();
  await expect(dialog(page).getByRole('button', { name: 'Make first commit with its 4 files' })).toBeVisible();

  await dialog(page).getByLabel('Ticket id or short name').fill('TB-9');
  await dialog(page)
    .getByRole('button', { name: /^Create and start/ })
    .click();
  const why = dialog(page).getByRole('alert').filter({ hasText: 'admin-portal needs a first commit' });
  await expect(why).toBeVisible();

  await dialog(page).getByRole('button', { name: 'Make an empty first commit' }).click();
  await expect(problem).toHaveCount(0);
  await expect(dialog(page).getByRole('alert')).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as MockWindow).__mock.prepared)).toEqual([
    { path: 'r9', includeFiles: false, prepare: true },
  ]);
});

test('a base branch saved in Repo options is the one New task starts from', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Repo options', exact: true }).click();
  const settings = page.getByRole('dialog', { name: 'Repo options' });
  await settings.getByLabel('Base branch').selectOption('release/2.4');
  await settings.getByRole('button', { name: 'Save' }).click();
  await expect(settings).toBeHidden();

  await page.getByRole('button', { name: 'New task', exact: true }).click();
  const task = page.getByRole('dialog', { name: 'New task' });
  await task.getByRole('radiogroup', { name: 'Use of web-ui' }).getByRole('radio', { name: 'Edit' }).click();
  await expect(task.getByLabel('Base branch for web-ui')).toHaveValue('');
  await expect(task.getByLabel('Base branch for web-ui').locator('option').first()).toHaveText('origin/release/2.4');
});
