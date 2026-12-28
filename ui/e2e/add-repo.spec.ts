import type { Page } from '@playwright/test';
import { expect, test } from './mock-app';
import type { MockWindow } from './steps';

// Folders that cannot be used as they are. What the dialog asks and sends in the plain cases is in repo-dialog.spec.ts.
// The fake backend goes by the name of a folder: "nogit", "empty" (no commits), "bare" (no files), "ignored" (has a .gitignore).

test.use({ viewport: { width: 1500, height: 900 } });
test.beforeEach(({ page }) => page.goto('/'));

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Add repo' });
const files = (page: Page) => dialog(page).getByRole('checkbox');
const press = (page: Page, name: string) => dialog(page).getByRole('button', { name, exact: true }).click();
async function add(page: Page, folder: string): Promise<void> {
  if (!(await dialog(page).count())) await page.getByRole('button', { name: 'Add repo', exact: true }).click();
  await dialog(page).getByLabel('Folder path').fill(folder);
  await press(page, 'Add');
}
const asked = (page: Page) => page.evaluate(() => (window as unknown as MockWindow).__mock.prepared);
const repos = (page: Page) =>
  page.evaluate(() => (window as unknown as MockWindow).__mock.state.workspaces[0]!.repos.map((repo) => repo.name));

test('a folder without git says what goes into its first commit', async ({ page }) => {
  await add(page, 'C:/src/nogit-app');
  await expect(files(page)).toBeChecked();
  await expect(files(page)).toHaveAccessibleName(/12 files and folders .*starter \.gitignore/);
  expect(await asked(page)).toEqual([]);

  // Another folder, another question. This one has a .gitignore.
  await dialog(page).getByLabel('Folder path').fill('C:/src/nogit-ignored');
  await expect(files(page)).toHaveCount(0);
  await press(page, 'Add');
  await expect(files(page)).toHaveAccessibleName(/respected/);
  await expect(files(page)).not.toHaveAccessibleName(/starter/);

  await dialog(page).getByLabel('Folder path').fill('C:/src/nogit-bare');
  await press(page, 'Add');
  await expect(dialog(page).getByRole('alert')).toHaveText(/not a git repository yet/);
  await expect(files(page)).toHaveCount(0); // it is empty

  await dialog(page).getByLabel('Folder path').fill('C:/src/nogit-app');
  await press(page, 'Add');
  await press(page, 'Create repository and add');
  await expect(dialog(page)).toHaveCount(0);
  expect(await asked(page)).toEqual([{ path: 'C:/src/nogit-app', includeFiles: true, prepare: true }]);
  expect(await repos(page)).toContain('nogit-app');
});

test('a repo without commits is explained in plain words, and can be repaired after it was added', async ({ page }) => {
  await add(page, 'C:/src/empty-old');
  await expect(dialog(page).getByRole('alert')).toHaveText(/has no commits yet/);
  await expect(dialog(page)).not.toContainText('HEAD');
  await press(page, 'Make first commit and add');
  await expect(dialog(page)).toHaveCount(0);
  const added = await repos(page);
  expect(added).toContain('empty-old');

  // Bug: such a repo, added while it had no commits, was only refused as already there.
  await add(page, 'C:/src/empty-old');
  await expect(dialog(page)).toContainText('is already in this workspace, but it has no commits yet');
  await expect(dialog(page).getByRole('button', { name: /and add/ })).toHaveCount(0);
  await press(page, 'Make first commit');
  await expect(dialog(page)).toHaveCount(0);
  expect(await repos(page)).toEqual(added);
  expect(await asked(page)).toHaveLength(2);
});
