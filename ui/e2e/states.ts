import { expect, type Page } from '@playwright/test';
import { openTask, screens, type Screen } from './screens';

/** The parts of the fake backend these states change. */
interface MockChat {
  state: string;
  error: string | null;
  items: Record<string, unknown>[];
}
interface Mock {
  chatFor(taskId: string): MockChat;
  emit(event: string, payload: unknown): void;
}

/** Gives the chat of "Order export" what the fake data lacks: a failed step, thinking, long output, notices and an error. */
async function fillChat(page: Page): Promise<void> {
  await page.evaluate(() => {
    const mock = (window as unknown as { __mock: Mock }).__mock;
    const chat = mock.chatFor('t2');
    const item = (id: string, kind: string, more: object) => ({
      id,
      kind,
      text: '',
      title: '',
      toolKind: '',
      status: 'completed',
      output: '',
      diffs: [],
      locations: [],
      entries: [],
      permission: null,
      ...more,
    });
    const at = chat.items.findIndex((i) => i['id'] === 'i4');
    chat.items.splice(
      at,
      0,
      item('x1', 'tool', { title: 'Run npm test', toolKind: 'execute', status: 'failed', output: '1 failed' }),
      item('x2', 'thought', { text: 'The escaper has to double its quotes.' }),
      item('x3', 'tool', { title: 'Fetch https://example.com', toolKind: 'fetch', output: '200 OK' }),
      item('x4', 'tool', { title: 'Search for toCsv', toolKind: 'search', output: 'src/lib/csv.ts' }),
    );
    chat.items.push(
      item('y1', 'notice', { text: 'The model changed.' }),
      item('y2', 'user', { text: '[Request interrupted by user]' }),
      item('y3', 'agent', {
        text: '# Result\n\n> Quoted\n\n1. One\n2. Two\n\n```ts\nconst a = 1;\n```\n\n---\n\nDone.',
      }),
    );
    chat.state = 'ERROR';
    chat.error = 'The agent stopped: exit code 1';
    mock.emit('chat', { taskId: 't2', chat });
  });
}

/** Makes every later command of this type fail. */
export async function refuse(page: Page, type: string, why: string): Promise<void> {
  await page.evaluate(
    ([refused, message]) => {
      interface Handler {
        handle(type: string, payload: unknown): Promise<unknown>;
      }
      const mock = (window as unknown as { __mock: Handler }).__mock;
      const handle = mock.handle.bind(mock);
      mock.handle = (asked, payload) =>
        asked === refused ? Promise.reject(new Error(message)) : handle(asked, payload);
    },
    [type, why],
  );
}

/** Keeps a list of the commands of these types that the page sends from now on, and gives the way to read it. */
export const watchCommands = async (page: Page, ...types: string[]): Promise<() => Promise<[string, unknown][]>> => {
  await page.evaluate((watched) => {
    interface Mock {
      handle(type: string, payload: unknown): Promise<unknown>;
    }
    const seen = window as unknown as { __mock: Mock; __sent: [string, unknown][] };
    const handle = seen.__mock.handle.bind(seen.__mock);
    seen.__sent = [];
    seen.__mock.handle = (type, payload) => {
      if (watched.includes(type)) seen.__sent.push([type, payload]);
      return handle(type, payload);
    };
  }, types);
  return () => page.evaluate(() => (window as unknown as { __sent: [string, unknown][] }).__sent);
};

/** The fake data has three Tasks, and there is room for four panes. */
export async function addFourthTask(page: Page): Promise<void> {
  await page.evaluate(() => {
    interface State {
      tasks: { id: string }[];
    }
    const mock = (window as unknown as { __mock: { s: State; emit(event: string, payload: unknown): void } }).__mock;
    mock.s.tasks.push({ ...mock.s.tasks[1], id: 't4', ticket: 'TB-104', title: 'Sort orders' } as { id: string });
    mock.emit('state', { ...mock.s });
  });
}

/** Opens every Task, "Order export" last, and shows four panes. */
async function fourPanes(page: Page): Promise<void> {
  await addFourthTask(page);
  for (const title of ['Add login', 'Fix footer', 'Sort orders', 'Order export'])
    await page.locator('.trow', { hasText: title }).click();
  for (const [pane, side, task] of [
    ['TB-102', 'Split right', 'TB-101'],
    ['TB-102', 'Split down', 'TB-90'],
    ['TB-101', 'Split down', 'TB-104'],
  ]) {
    await page.getByRole('button', { name: `Pane menu for ${pane}` }).click();
    await page.getByRole('menuitem', { name: side }).click();
    await page.getByRole('menuitem', { name: new RegExp(`^${task} `) }).click();
  }
  await expect(page.locator('[data-pane]')).toHaveCount(4);
}

const chatView = (view: string): Screen => ({
  name: `chat with everything open, ${view} view`,
  open: async (page) => {
    await page.evaluate((v) => localStorage.setItem('switchyard.toolView', v), view);
    await page.reload();
    await openTask(page);
    await fillChat(page);
    await expect(page.locator('.errbox')).toBeVisible();
    for (const opener of ['.chip2.k-edit', '.trh', '.thought', '.stpb', '.trow2:enabled']) {
      const all = page.locator('.feed').locator(opener);
      // Some of these are already open and would shut, so only what does not show its contents yet is clicked.
      for (let i = 0; i < (await all.count()); i++) {
        const shut = await all
          .nth(i)
          .evaluate((el) => el.matches('.thought, .chip2') || (!el.nextElementSibling && !el.closest('.stpd')));
        if (shut) await all.nth(i).click();
      }
    }
    await page.locator('.feed').getByRole('button', { name: 'Comment' }).first().click();
    await expect(page.locator('.cmtbox')).toBeVisible();
  },
});

/** A page with every one of its charts turned into a table. */
const chartsAsTables = (screen: string): Screen => ({
  name: `${screen}, charts as tables`,
  open: async (page) => {
    await screens.find((s) => s.name === screen)!.open(page);
    const buttons = page.getByRole('button', { name: /^Show as table/ });
    for (let left = await buttons.count(); left > 0; left--) {
      await buttons.first().click();
      await expect(buttons).toHaveCount(left - 1);
    }
    await expect(page.locator('sy-chart table').first()).toBeVisible();
  },
});

/** What the 20 screens do not show on their own: open menus, side threads, errors and half-filled forms. */
const more: Screen[] = [
  { name: 'four panes', open: fourPanes },
  {
    name: 'pane menu that cannot split',
    open: async (page) => {
      await fourPanes(page);
      await page.getByRole('button', { name: 'Pane menu for TB-104' }).click();
      await expect(page.getByText('There is room for 4 panes.').last()).toBeVisible();
    },
  },
  {
    name: 'pane menu',
    open: async (page) => {
      await page.locator('.trow', { hasText: 'Add login' }).click();
      await openTask(page);
      await page.getByRole('button', { name: 'Pane menu for TB-102' }).click();
      await page.getByRole('menuitem', { name: 'Split right' }).click();
      await expect(page.getByRole('menuitem', { name: 'TB-101 Add login' })).toBeVisible();
    },
  },
  {
    name: 'tab menu',
    open: async (page) => {
      await page.locator('.trow', { hasText: 'Add login' }).click();
      await openTask(page);
      await page.getByRole('button', { name: 'Move TB-102' }).click();
      await expect(page.getByRole('menuitem', { name: 'Move left' })).toBeFocused();
    },
  },
  chatView('classic'),
  chatView('summary'),
  chatView('timeline'),
  chatView('chips'),
  {
    name: 'side thread',
    open: async (page) => {
      await openTask(page);
      await page.getByText('Allow once').first().click();
      await page.getByRole('button', { name: 'Ask in thread' }).first().click();
      const ask = page.getByPlaceholder('Ask about this message…');
      await ask.fill('what about dates?');
      await ask.press('Enter');
      await page
        .getByRole('button', { name: /Pin to main/ })
        .first()
        .click();
      await expect(page.locator('.sctx')).toBeVisible();
    },
  },
  {
    name: 'composer with a paste, a queue and the command menu',
    open: async (page) => {
      await page.locator('.trow', { hasText: 'Add login' }).click();
      const box = page.getByRole('combobox', { name: 'Message to' });
      await box.fill('Look at this next');
      await box.press('Enter');
      await expect(page.locator('.qm')).toBeVisible();
      await box.evaluate((el) => {
        const clipboardData = new DataTransfer();
        clipboardData.setData('text/plain', 'a pasted line\n'.repeat(60));
        el.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
      });
      await page.locator('.pst').getByRole('button', { name: 'View' }).click();
      await box.pressSequentially('/');
      await expect(page.getByRole('listbox', { name: 'Commands' })).toBeVisible();
    },
  },
  {
    name: 'model picker',
    open: async (page) => {
      await openTask(page);
      await page.getByText('Allow once').first().click();
      const pick = page.getByRole('combobox', { name: 'Model' });
      await expect(pick).toBeEnabled();
      await pick.click();
      await expect(page.locator('.pk-m')).toBeVisible();
    },
  },
  chartsAsTables('stats'),
  chartsAsTables('task stats'),
  {
    name: 'folder without git',
    open: async (page) => {
      await page.getByRole('button', { name: 'Add repo' }).click();
      const dialog = page.locator('dialog[open]');
      await dialog.getByPlaceholder('Folder path').fill('C:/src/nogit-app');
      await dialog.getByRole('button', { name: 'Add', exact: true }).click();
      await expect(dialog.locator('.rd-prep')).toBeVisible();
    },
  },
  {
    name: 'problems beside fields',
    open: async (page) => {
      await page.getByRole('button', { name: 'Add repo' }).click();
      await page.getByRole('radio', { name: 'New project' }).click();
      await page.getByRole('button', { name: 'Create project' }).click();
      await expect(page.locator('dialog[open]').getByRole('alert')).toHaveCount(2);
    },
  },
  {
    name: 'new task, filled in with problems',
    open: async (page) => {
      await refuse(page, 'planTask', 'The branch name is taken');
      await page.getByRole('button', { name: 'New task', exact: true }).first().click();
      const dialog = page.getByRole('dialog', { name: 'New task' });
      await dialog.getByRole('switch', { name: 'Database access' }).click();
      await dialog.getByLabel('Ticket id or short name').fill('TB-9');
      await dialog.getByRole('radio', { name: 'Edit', exact: true }).first().click();
      await expect(dialog.getByText('The branch name is taken')).toBeVisible();
      await dialog.getByLabel('Ticket id or short name').fill('');
      await dialog.getByRole('button', { name: /^Create and start/ }).click();
      await expect(dialog.getByText('Enter a ticket id or a short name.')).toBeVisible();
    },
  },
  {
    name: 'run settings with a problem',
    open: async (page) => {
      await openTask(page);
      await page.getByRole('tab', { name: /^Run/ }).click();
      await page.getByLabel('Browser address').first().fill('localhost');
      await page.getByRole('button', { name: 'Save', exact: true }).first().click();
      await expect(page.getByText('The address must start with http:// or https://.')).toBeVisible();
    },
  },
  {
    name: 'errors on screen',
    open: async (page) => {
      await refuse(page, 'pickFolder', 'The folder picker could not open');
      await refuse(page, 'hooksInstall', 'The settings file is locked');
      await page.getByRole('button', { name: 'Settings', exact: true }).first().click();
      await page.getByRole('button', { name: 'Enable status hooks' }).click();
      await page.getByRole('dialog', { name: 'Settings' }).getByRole('button', { name: 'Close', exact: true }).click();
      await page.getByRole('button', { name: 'Add repo' }).click();
      await page.locator('dialog[open]').getByRole('button', { name: 'Browse…' }).click();
      await expect(page.locator('dialog[open]').getByRole('button', { name: /^Dismiss: / })).toHaveCount(2);
    },
  },
  {
    name: 'discard question',
    open: async (page) => {
      await openTask(page);
      await page.getByRole('tab', { name: 'Repos' }).click();
      await page.getByRole('button', { name: 'Discard task' }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
    },
  },
];

export const states: Screen[] = [...screens, ...more];
