import type { Locator, Page } from '@playwright/test';
import { expect, test } from './mock-app';
import { openTask } from './screens';
import { refuse, watchCommands } from './states';

// Real keys and real focus. The unit tests (dialogs.spec.ts) cover what counts as unsaved.

interface DialogCase {
  name: string | RegExp;
  opener: (page: Page) => Locator;
  /** Where focus starts. */
  first: (box: Locator) => Locator;
  /** Label of a field to type in, for dialogs that can hold unsaved text. */
  field?: string;
}

const titled = (title: string) => (page: Page) => page.getByTitle(title, { exact: true });
const button = (name: string) => (page: Page) => page.getByRole('button', { name, exact: true }).first();
const labelled = (label: string) => (box: Locator) => box.getByLabel(label, { exact: true });

const dialogs: DialogCase[] = [
  { name: 'New Workspace', opener: titled('New Workspace'), first: labelled('Name'), field: 'Name' },
  {
    name: 'New task',
    opener: button('New task'),
    first: labelled('Ticket id or short name'),
    field: 'Title (becomes the branch name)',
  },
  {
    name: 'Add repo',
    opener: titled('Add a repo to this Workspace'),
    first: labelled('Folder path'),
    field: 'Name (optional)',
  },
  { name: 'Repo instructions', opener: button('Repo instructions'), first: labelled('web-ui'), field: 'web-ui' },
  {
    name: 'Settings',
    opener: button('Settings'),
    first: (box) => box.getByRole('radio', { name: 'Spectrum Neon' }),
    field: 'Copilot CLI command',
  },
  {
    name: /^Discard .* Order export/,
    opener: button('Discard task'),
    first: (box) => box.getByRole('button', { name: 'Cancel' }),
  },
  {
    name: 'Image preview',
    opener: (page) => page.locator('.thumbs .th').first(),
    first: (box) => box.getByRole('button', { name: 'Close' }),
  },
];

for (const { name, opener, first, field } of dialogs) {
  const title = typeof name === 'string' ? name : 'Discard task';
  test.describe(`${title} dialog`, () => {
    test.beforeEach(async ({ page }) => {
      await page.goto('/');
      await openTask(page);
      await page.getByRole('tab', { name: 'Repos' }).click();
    });
    const box = (page: Page) => page.getByRole('dialog', { name });
    const question = (page: Page) => page.getByRole('dialog', { name: 'Discard your changes?' });
    const open = async (page: Page) => {
      await opener(page).press('Enter');
      await expect(box(page)).toBeVisible();
    };
    const expectClosed = async (page: Page) => {
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(opener(page)).toBeFocused();
    };

    test('starts on its first field and keeps Tab inside', async ({ page }) => {
      await open(page);
      const start = first(box(page));
      await expect(start).toBeFocused();
      for (const key of ['Tab', 'Shift+Tab']) {
        let round = false;
        for (let presses = 0; presses < 60 && !round; presses++) {
          await page.keyboard.press(key);
          expect(await page.evaluate(() => !!document.activeElement?.closest('dialog[open]')), key).toBe(true);
          round = await start.evaluate((el) => el === document.activeElement);
        }
        expect(round, `${key} comes round to the start`).toBe(true);
      }
    });

    test('closes on Escape and on a click outside, back to its opener', async ({ page }) => {
      await open(page);
      await page.keyboard.press('Escape');
      await expectClosed(page);
      await open(page);
      await page.mouse.click(4, 4);
      await expectClosed(page);
    });

    if (!field) return;

    test('asks before losing what was typed', async ({ page }) => {
      await open(page);
      const typed = box(page).getByLabel(field, { exact: true });
      // Escape follows the typing at once, before the page has had time to draw it.
      await typed.fill('half written');
      // Chrome lets a page refuse only one Escape in a row, so the ones after it must not get through either.
      for (let i = 0; i < 3; i++) {
        await page.keyboard.press('Escape');
        await expect(page.getByRole('button', { name: 'Keep editing' })).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(question(page)).toHaveCount(0);
        await expect(typed).toBeFocused();
      }
      await expect(typed).toHaveValue('half written');

      // Clicking plain text takes the focus off every control.
      await box(page).getByRole('heading', { name }).click();
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'Keep editing' }).click();
      await expect(question(page)).toHaveCount(0);

      await page.mouse.click(4, 4);
      await page.getByRole('button', { name: 'Discard changes' }).click();
      await expectClosed(page);
    });

    test('stays open when text is selected past its edge', async ({ page }) => {
      await open(page);
      const from = await box(page).getByLabel(field, { exact: true }).boundingBox();
      if (!from) throw new Error('The field is not on screen');
      await page.mouse.move(from.x + 20, from.y + 8);
      await page.mouse.down();
      await page.mouse.move(4, 4, { steps: 4 });
      await page.mouse.up();
      await expect(box(page)).toBeVisible();
      await page.keyboard.press('Escape');
      await expectClosed(page);
    });
  });
}

test('a message shows above an open dialog', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Settings', exact: true }).first().click();
  await page.getByRole('button', { name: 'Save', exact: true }).first().click();
  const messages = page.getByRole('group', { name: 'Messages' });
  await expect(messages).toHaveText('Saved.');
  // Only popovers and dialogs reach the browser's top layer, where an open dialog is.
  expect(await messages.evaluate((el) => el.matches(':popover-open'))).toBe(true);
});

test('an error in a dialog can be heard, reached and dismissed, and outlives the dialog', async ({ page }) => {
  await page.goto('/');
  await refuse(page, 'hooksInstall', 'The settings file is locked');
  await page.getByRole('button', { name: 'Settings', exact: true }).first().click();
  const enable = page.getByRole('button', { name: 'Enable status hooks', exact: true });
  await enable.press('Enter');
  // By role, Playwright too finds only what is not cut off from screen readers.
  await expect(page.getByRole('alert')).toHaveText('The settings file is locked');
  await expect.poll(() => heard(page)).toContain('alert: The settings file is locked');

  const dismiss = page.getByRole('button', { name: 'Dismiss: The settings file is locked' });
  await dismiss.press('Enter');
  await expect(dismiss).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();

  await enable.press('Enter');
  await expect(dismiss).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await dismiss.click();
  await expect(dismiss).toHaveCount(0);
});

test('Enter sends a form, and what is wrong is said beside the field', async ({ page }) => {
  await page.goto('/');
  await page.getByTitle('New Workspace', { exact: true }).click();
  const name = page.getByLabel('Name', { exact: true });
  await name.press('Enter');
  await expect(name).toHaveAccessibleDescription('Give the Workspace a name.');
  await expect(name).toBeFocused();
  await expect.poll(() => heard(page)).toContain('alert: Give the Workspace a name.');

  await refuse(page, 'createWorkspace', 'The registry file is locked');
  await name.fill('Shop');
  await name.press('Enter');
  await expect(name).toHaveAccessibleDescription('The registry file is locked');
  await expect(name).toBeFocused();
});

test('Enter in Add repo adds the folder, after the question about git', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Add repo' }).first().click();
  const path = page.getByLabel('Folder path', { exact: true });
  await path.fill('C:/src/nogit-app');
  await path.press('Enter');
  await expect(page.getByRole('button', { name: 'Create repository and add' })).toBeVisible();
  await path.press('Enter');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('Enter in Settings saves the command it is pressed in', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Settings', exact: true }).first().click();
  const address = page.getByLabel(/^WebStorm MCP server URL/);
  await address.fill('localhost');
  await address.press('Enter');
  await expect(address).toHaveAccessibleDescription('The address must start with http:// or https://.');
  const terminal = page.getByLabel('Claude Code terminal command');
  await terminal.press('Enter');
  await expect(page.getByRole('group', { name: 'Messages' })).toHaveText('Saved.');
});

test('a new Task is planned while typing, and Enter creates it once it is complete', async ({ page }) => {
  await page.goto('/');
  await refuse(page, 'createTask', 'The branch already exists');
  await page.getByRole('button', { name: 'New task', exact: true }).first().click();
  const dialog = page.getByRole('dialog', { name: 'New task' });
  const ticket = dialog.getByLabel('Ticket id or short name');
  await ticket.fill('TB-9');
  await ticket.press('Enter');
  await expect(dialog.getByRole('group', { name: 'Repos' })).toHaveAccessibleDescription(
    'Choose Edit for at least one repo.',
  );
  const use = dialog.getByRole('radiogroup').nth(1);
  await expect(use.getByRole('radio', { name: 'Skip' })).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(use.getByRole('radio', { name: 'Edit' })).toBeChecked();
  await dialog.getByLabel('Title (becomes the branch name)').pressSequentially('Add export');
  await expect(dialog.locator('pre')).toContainText('Add-export');

  await dialog.getByRole('switch', { name: 'Database access' }).press('Space');
  await dialog.getByLabel('Data source name in WebStorm (optional)').press('Enter');
  await expect(dialog.getByRole('alert').filter({ hasText: 'The branch already exists' })).toBeVisible();
});

test('Enter saves run settings, but in a box with several lines starts a new one', async ({ page }) => {
  await page.goto('/');
  await openTask(page);
  await page.getByRole('tab', { name: /^Run/ }).click();
  const commands = page.getByLabel('Run every time').first();
  await commands.fill('npm start');
  await commands.press('End');
  await commands.press('Enter');
  await expect(commands).toHaveValue('npm start\n');
  await page.getByLabel('Browser address').first().press('Enter');
  await expect(page.getByRole('group', { name: 'Messages' })).toHaveText('Run settings saved.');
});

test('a push for review leaves the machine, so it needs its button: Enter in the form does nothing', async ({
  page,
}) => {
  await page.goto('/');
  const asked = await watchCommands(page, 'reviewPush');
  await page.getByRole('button', { name: 'Reviews' }).first().click();
  const task = page.getByRole('article').filter({ hasText: 'Add login' });
  const message = task.getByLabel('Commit message and merge request title');
  const push = task.getByRole('button', { name: 'Push for review' });
  await message.fill('');
  await message.press('Enter');
  await expect(message).toHaveAccessibleDescription('');
  await message.fill('Sign in');
  await message.press('Enter');
  await task.getByRole('checkbox', { name: /^Squash/ }).press('Enter');
  await expect(message).toHaveValue('Sign in');
  expect(await asked()).toEqual([]);

  await message.fill('');
  await push.press('Enter');
  await expect(message).toHaveAccessibleDescription('Write a commit message.');
  await message.fill('Sign in');
  await push.press('Enter');
  await expect(task.getByRole('button', { name: 'Push again' })).toBeEnabled();
  expect(await asked()).toEqual([['reviewPush', { taskId: 't1', message: 'Sign in', squash: false }]]);
});

test('Enter in Repo instructions starts a new line', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Repo instructions', exact: true }).first().click();
  const text = page.getByLabel('web-ui', { exact: true });
  await text.fill('Be terse.');
  await text.press('End');
  await text.press('Enter');
  await expect(text).toHaveValue('Be terse.\n');
  await expect(page.getByRole('dialog', { name: 'Repo instructions' })).toBeVisible();
});

/** The live texts in the tree that Chrome gives to screen readers. What an open dialog cuts off is not in it. */
async function heard(page: Page): Promise<string[]> {
  const cdp = await page.context().newCDPSession(page);
  const { nodes } = await cdp.send('Accessibility.getFullAXTree');
  await cdp.detach();
  const under = (id: string): string => {
    const node = nodes.find((n) => n.nodeId === id);
    if (!node) return '';
    return node.role?.value === 'StaticText' ? String(node.name?.value) : (node.childIds ?? []).map(under).join('');
  };
  return nodes
    .filter((n) => !n.ignored && (n.role?.value === 'alert' || n.role?.value === 'status'))
    .map((n) => `${String(n.role?.value)}: ${under(n.nodeId)}`);
}
