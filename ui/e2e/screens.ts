import { expect, type Page } from '@playwright/test';

export interface Screen {
  name: string;
  /** How many controls it has, when that is fewer than two. */
  controls?: number;
  /** Goes there from the board and returns once it is showing. */
  open(page: Page): Promise<void>;
}

const railPage = (name: string, title: string, shows: string): Screen => ({
  name,
  open: async (page) => {
    await page.locator('nav.rail').getByTitle(title).click();
    await expect(page.locator(shows).first()).toBeVisible();
  },
});

const dialog = (name: string, opener: string, heading: string): Screen => ({
  name,
  open: async (page) => {
    await page
      .getByRole('button', { name: opener, exact: true })
      .or(page.getByTitle(opener, { exact: true }))
      .first()
      .click();
    await expect(page.locator('dialog[open]').getByRole('heading', { name: heading })).toBeVisible();
  },
});

export const openTask = async (page: Page) => {
  await page.locator('.trow', { hasText: 'Order export' }).click();
  // The chat arrives after the Task does, and it is on every one of these screens.
  await expect(page.locator('.amsg').first()).toBeVisible();
};

const taskTab = (tab: string, shows: string): Screen => ({
  name: `task ${tab.toLowerCase()}`,
  open: async (page) => {
    await openTask(page);
    await page.getByRole('tab', { name: new RegExp(`^${tab}\\b`) }).click();
    await expect(page.locator(shows).first()).toBeVisible();
  },
});
/** The 20 screens the audit scanned, and those added since. Each opens from a fresh page, so one failing does not hide the rest. */
export const screens: Screen[] = [
  {
    name: 'board',
    open: (page) => expect(page.locator('.cols .col').first()).toBeVisible(),
  },
  {
    name: 'failed first load',
    controls: 1,
    open: async (page) => {
      // The app asks for its state as it starts, so the refusal has to be there before any of its code runs.
      await page.addInitScript(() => {
        interface Mock {
          handle(type: string, payload: unknown): Promise<unknown>;
        }
        let mock: Mock;
        Object.defineProperty(window, '__mock', {
          get: () => mock,
          set: (made: Mock) => {
            mock = made;
            const handle = made.handle.bind(made);
            made.handle = (type, payload) =>
              type === 'getState' ? Promise.reject(new Error('The registry is locked')) : handle(type, payload);
          },
        });
      });
      await page.reload();
      await expect(page.getByRole('alert')).toContainText('The registry is locked');
    },
  },
  railPage('stats', 'Project stats', 'sy-day-table tbody tr'),
  railPage('reviews', 'Reviews: push tasks for merge requests', 'sy-reviews .chv-tree'),
  railPage('dashboard', 'Dashboard: all ongoing tasks', '.db-say'),

  dialog('settings dialog', 'Settings', 'Settings'),
  dialog('new task dialog', 'New task', 'New task'),
  dialog('add repo dialog', 'Add a repo to this Workspace', 'Add repo'),
  dialog('new workspace dialog', 'New Workspace', 'New Workspace'),
  dialog('repo instructions dialog', 'Repo instructions', 'Repo instructions'),
  {
    name: 'unsaved changes question',
    open: async (page) => {
      await page.getByTitle('New Workspace', { exact: true }).click();
      await page.getByLabel('Name', { exact: true }).fill('Shop');
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog', { name: 'Discard your changes?' })).toBeVisible();
    },
  },
  {
    name: 'image preview',
    controls: 1,
    open: async (page) => {
      await openTask(page);
      await page.locator('.thumbs .th').first().click();
      await expect(page.getByRole('dialog', { name: 'Image preview' }).locator('img')).toBeVisible();
    },
  },

  {
    name: 'workspace menu',
    open: async (page) => {
      await page.getByRole('combobox', { name: 'Workspace' }).click();
      await expect(page.getByRole('option').first()).toBeVisible();
    },
  },

  taskTab('Changes', '.rb2 .chv-tree'),
  taskTab('Progress', '.rb2 .pg-step'),
  taskTab('Review', '.rb2 .cm'),
  taskTab('Repos', '.rb2 .rc'),
  taskTab('Documents', '.rb2 .dth'),
  taskTab('Run', '.rb2 .rn-ta'),
  taskTab('Models', '.rb2 .mo'),
  taskTab('Agents', '.rb2 .sa-note'),
  taskTab('Stats', '.rb2 sy-chart'),

  {
    name: 'ghost chat',
    open: async (page) => {
      await page.getByRole('button', { name: 'Ghost chat' }).first().click();
      await expect(page.getByRole('combobox', { name: 'Message to' })).toBeVisible();
    },
  },
];
