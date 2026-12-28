import type { Locator, Page } from '@playwright/test';
import { expect, test } from './mock-app';
import { addFourthTask } from './states';

// Real key presses in a real browser. The unit tests use jsdom, which has no arrow keys for radio buttons and no real focus order.

const press = async (page: Page, ...keys: string[]) => {
  for (const key of keys) await page.keyboard.press(key);
};
const openTask = async (page: Page, title: string) => {
  await page.locator('.trow', { hasText: title }).click();
  await expect(page.getByRole('tabpanel').first()).toBeVisible();
};
const taskTab = (page: Page, ticket: string) =>
  page.locator('[data-tab]').getByRole('tab', { name: ticket, exact: true });

test.beforeEach(({ page }) => page.goto('/'));

/** Presses Tab until something has the focus, as a person looking for it would. */
const tabTo = async (page: Page, target: Locator) => {
  const isFocused = () => target.evaluate((el) => el === document.activeElement);
  for (let presses = 0; presses < 150; presses++) {
    if (await isFocused()) return;
    await page.keyboard.press('Tab');
  }
  throw new Error(`Tab does not reach ${target.toString()}`);
};

test('a Task is opened from the sidebar, a tab and the board with nothing but the keyboard', async ({ page }) => {
  const sidebar = page.getByRole('complementary', { name: 'Workspace and Tasks' });
  const main = page.getByRole('main');
  const taskShown = (title: string) => main.getByRole('heading', { level: 1, name: title });
  const row = (title: string) => sidebar.getByRole('button', { name: title });
  await expect(taskShown('Shop')).toBeVisible();

  await tabTo(page, row('Order export'));
  await press(page, 'Enter');
  await expect(taskShown('Order export')).toBeVisible();
  await expect(row('Order export')).toHaveAttribute('aria-current', 'page');

  await tabTo(page, main.getByRole('tab', { selected: true, name: /^TB-/ }));
  await press(page, 'Home', 'Enter');
  await expect(
    page.getByRole('navigation', { name: 'Pages' }).getByRole('button', { name: 'Board', exact: true }),
  ).toHaveAttribute('aria-current', 'page');
  const card = main.getByRole('list', { name: 'In progress' }).getByRole('button', { name: 'Add login' });
  await tabTo(page, card);
  await press(page, 'Space');
  await expect(taskShown('Add login')).toBeVisible();

  const chosen = main.getByRole('tab', { selected: true, name: /^TB-/ });
  await tabTo(page, chosen);
  await press(page, 'ArrowLeft', 'Enter');
  await expect(taskShown('Order export')).toBeVisible();
});

test('four panes are made, resized and closed with nothing but the keyboard', async ({ page }) => {
  await addFourthTask(page);
  const sidebar = page.getByRole('complementary', { name: 'Workspace and Tasks' });
  for (const title of ['Fix footer', 'Sort orders', 'Add login', 'Order export']) {
    await tabTo(page, sidebar.getByRole('button', { name: title }));
    await press(page, 'Enter');
  }
  const panes = page.locator('[data-pane]');
  const menuOf = (ticket: string) => page.getByRole('button', { name: `Pane menu for ${ticket}` });
  const item = (name: string) => page.getByRole('menuitem', { name });
  await expect(panes).toHaveCount(1);

  const focusMenu = async (ticket: string) => {
    await tabTo(page, menuOf(ticket));
    await press(page, 'Enter');
    await expect(item('Split left')).toBeFocused();
  };
  await focusMenu('TB-102');
  await press(page, 'ArrowDown', 'ArrowRight');
  await expect(item('TB-90 Fix footer')).toBeFocused();
  await press(page, 'ArrowDown', 'ArrowDown');
  await expect(item('TB-101 Add login')).toBeFocused();
  await press(page, 'Enter');
  await expect(panes).toHaveCount(2);
  // On from the new pane, without looking for the menu again.
  await expect(menuOf('TB-101')).toBeFocused();
  await press(page, 'Enter');
  await expect(item('Split left')).toBeFocused();
  await press(page, 'End', 'ArrowUp', 'Enter');
  await expect(item('TB-90 Fix footer')).toBeFocused();
  await press(page, 'Enter');
  await expect(panes).toHaveCount(3);
  await focusMenu('TB-102');
  await press(page, 'ArrowDown', 'ArrowDown', 'Space');
  await expect(item('TB-104 Sort orders')).toBeFocused();
  await press(page, 'Enter');
  await expect(panes).toHaveCount(4);
  const box = async (ticket: string) => (await panes.filter({ has: menuOf(ticket) }).boundingBox())!;
  const [above, left, right, below] = [
    await box('TB-104'),
    await box('TB-102'),
    await box('TB-101'),
    await box('TB-90'),
  ];
  expect(above.y).toBeLessThan(left.y);
  expect(left.x).toBeLessThan(right.x);
  expect(right.y).toBeLessThan(below.y);

  const upright = page.getByRole('separator', { name: 'Divider between TB-104, TB-102 and TB-101, TB-90' });
  await tabTo(page, upright);
  await expect(upright).toHaveAttribute('aria-valuenow', '50');
  await press(page, 'ArrowRight', 'ArrowRight');
  await expect(upright).toHaveAttribute('aria-valuenow', '60');
  await expect.poll(async () => (await box('TB-102')).width).toBeGreaterThan(left.width + 50);
  const level = page.getByRole('separator', { name: 'Divider between TB-101 and TB-90' });
  await tabTo(page, level);
  await press(page, 'ArrowUp');
  await expect(level).toHaveAttribute('aria-valuenow', '45');
  await expect.poll(async () => (await box('TB-101')).height).toBeLessThan(right.height);

  await focusMenu('TB-90');
  await press(page, 'Escape');
  await expect(menuOf('TB-90')).toBeFocused();
  await press(page, 'Enter');
  await expect(item('Split left')).toBeFocused();
  await press(page, 'End', 'Enter');
  await expect(panes).toHaveCount(3);
  await expect(page.locator('sy-pane-menu button:focus')).toHaveCount(1);
});

test('the side panel is resized and a tab is moved with nothing but the keyboard', async ({ page }) => {
  await openTask(page, 'Add login');
  await openTask(page, 'Order export');
  const edge = page.getByRole('separator', { name: 'Side panel width' });
  const panel = page.getByRole('complementary', { name: 'Details of TB-102' });
  const width = async () => (await panel.boundingBox())!.width;
  const before = await width();
  await tabTo(page, edge);
  await press(page, 'ArrowLeft', 'ArrowLeft');
  await expect.poll(width).toBe(before + 40);

  const order = () => page.locator('[data-tab]').getByRole('tab').allInnerTexts();
  const menu = page.getByRole('button', { name: 'Move TB-102' });
  expect(await order()).toEqual(['TB-101', 'TB-102']);
  await tabTo(page, menu);
  await press(page, 'Enter');
  await expect(page.getByRole('menuitem', { name: 'Move left' })).toBeFocused();
  await press(page, 'Enter');
  await expect.poll(order).toEqual(['TB-102', 'TB-101']);
  await expect(menu).toBeFocused();
});

test('a menu works with the mouse, and a click elsewhere closes it', async ({ page }) => {
  await openTask(page, 'Add login');
  await openTask(page, 'Order export');
  const menu = page.getByRole('button', { name: 'Pane menu for TB-102' });
  await menu.click();
  await page.getByRole('menuitem', { name: 'Split down' }).click();
  await expect(page.getByRole('menuitem', { name: 'TB-101 Add login' })).toBeInViewport({ ratio: 1 });
  await page.getByRole('heading', { level: 1 }).click();
  await expect(page.getByRole('menu')).toHaveCount(0);
  await menu.click();
  await page.getByRole('menuitem', { name: 'Split down' }).click();
  await page.getByRole('menuitem', { name: 'TB-101 Add login' }).click();
  await expect(page.locator('[data-pane]')).toHaveCount(2);
  await expect(page.getByRole('menu')).toHaveCount(0);
});

test('a ghost chat is opened and closed from the sidebar with the keys', async ({ page }) => {
  const start = page.getByRole('button', { name: 'Ghost chat', exact: false }).first();
  await tabTo(page, start);
  await press(page, 'Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'New chat' })).toBeVisible();
  const row = page.getByRole('list', { name: 'Ghost chats' }).getByRole('button', { name: 'New chat', exact: true });
  await expect(row).toHaveAttribute('aria-current', 'page');
  await tabTo(page, row);
  await press(page, 'Tab', 'Enter');
  await expect(row).toHaveCount(0);
  await expect(start).toBeFocused();
  await expect(page.getByRole('heading', { level: 1, name: 'Shop' })).toBeVisible();
});

/** Keeps a list of the commands of these types that the page sends from now on, and gives the way to read it. */
const watchCommands = async (page: Page, ...types: string[]): Promise<() => Promise<[string, unknown][]>> => {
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

test('a changed file is opened and its Task pushed for review with nothing but the keyboard', async ({ page }) => {
  const sent = await watchCommands(page, 'openDiff', 'reviewPush');
  const main = page.getByRole('main');
  await tabTo(page, page.getByRole('complementary').getByRole('button', { name: 'TB-101 Add login' }));
  await press(page, 'Enter');

  const changes = main.getByRole('tabpanel', { name: 'Changes' });
  const folder = changes.getByRole('button', { name: /^src\/ / }).first();
  await tabTo(page, folder);
  await press(page, 'Enter');
  await expect(folder).toHaveAttribute('aria-expanded', 'false');
  await press(page, 'Space');
  await expect(folder).toHaveAttribute('aria-expanded', 'true');
  await tabTo(page, changes.getByRole('button', { name: /^Added login\.ts/ }));
  await press(page, 'Enter');
  const opened = ['openDiff', { taskId: 't1', repoId: 'r1', path: 'src/login.ts' }];
  await expect.poll(sent).toEqual([opened]);

  await tabTo(page, main.getByRole('button', { name: 'Review and push' }));
  await press(page, 'Enter');
  const task = main.getByRole('article').filter({ has: page.getByRole('heading', { name: 'TB-101 Add login' }) });
  await tabTo(page, task.getByRole('button', { name: /^Added login\.ts/ }));
  await press(page, 'Space');
  await expect.poll(sent).toEqual([opened, opened]);
  await tabTo(page, task.getByRole('button', { name: 'Push for review' }));
  await press(page, 'Enter');
  await expect(task.getByRole('button', { name: 'Push again' })).toBeEnabled();
  expect((await sent()).at(-1)).toMatchObject(['reviewPush', { taskId: 't1' }]);
  // Working its way on from there: the button was out of use for a moment, and that must not send the person back to the top.
  await press(page, 'Shift+Tab');
  await expect(task.getByRole('button', { name: 'Check merge status' })).toBeFocused();
});

test('every row of the changed files is at least 24 pixels high', async ({ page }) => {
  await openTask(page, 'Add login');
  const panel = page.getByRole('tabpanel', { name: 'Changes' });
  for (const layout of ['Folders', 'List', 'Kind']) {
    await panel.getByRole('radio', { name: layout }).click();
    const rows = panel.locator('sy-group-button button, sy-changed-files button');
    await expect(rows.first()).toBeVisible();
    // Asked again, because the rows of the layout before may still be there, and are gone by the time they are measured.
    const lowest = () => rows.evaluateAll((all) => Math.min(...all.map((row) => row.getBoundingClientRect().height)));
    await expect.poll(lowest).toBeGreaterThanOrEqual(24);
  }
});

test('a step that has a file, and the picture of a document, open with the keys', async ({ page }) => {
  await page.evaluate(() => {
    interface Mock {
      handle(type: string, payload: unknown): Promise<unknown>;
    }
    const seen = window as unknown as { __mock: Mock; __opened: unknown[] };
    const handle = seen.__mock.handle.bind(seen.__mock);
    seen.__opened = [];
    seen.__mock.handle = (type, payload) => {
      if (type === 'openFile' || type === 'attachmentOpen') seen.__opened.push([type, payload]);
      return handle(type, payload);
    };
  });
  const opened = () => page.evaluate(() => (window as unknown as { __opened: unknown[] }).__opened);
  await openTask(page, 'Fix footer');
  await page.getByRole('tab', { name: /^Progress/ }).click();
  await tabTo(page, page.getByRole('list', { name: 'Steps' }).getByRole('button').first());
  await press(page, 'Enter');
  await expect.poll(async () => JSON.stringify(await opened())).toMatch(/^\[\["openFile",.*1-links\.md/);

  await openTask(page, 'Order export');
  await page.getByRole('tab', { name: 'Documents' }).click();
  await tabTo(page, page.getByRole('button', { name: /^Open .* in the IDE$/ }).first());
  await press(page, 'Space');
  await expect.poll(async () => (await opened()).length).toBe(2);
  expect((await opened())[1]).toMatchObject(['attachmentOpen', { mode: 'ide' }]);
});

test.describe('Workspace menu', () => {
  test('opens, moves, picks and closes with the keys', async ({ page }) => {
    const menu = page.getByRole('combobox', { name: 'Workspace' });
    const active = () => page.locator('[role=option][data-active=true]');
    await expect(menu).toHaveText('Shop');
    await expect(menu).toHaveAttribute('aria-expanded', 'false');

    await menu.focus();
    await press(page, 'ArrowDown');
    await expect(page.getByRole('listbox', { name: 'Workspace' })).toBeVisible();
    await expect(menu).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByRole('option', { name: 'Shop' })).toHaveAttribute('aria-selected', 'true');
    await expect(active()).toHaveText('Shop');

    await press(page, 'End');
    await expect(active()).toHaveText('Internal tools');
    await expect(menu).toHaveAttribute('aria-activedescendant', (await active().getAttribute('id')) ?? '');
    await press(page, 'Home');
    await expect(active()).toHaveText('Shop');
    await press(page, 'i');
    await expect(active()).toHaveText('Internal tools');

    await press(page, 'Escape');
    await expect(page.getByRole('listbox')).toHaveCount(0);
    await expect(menu).toBeFocused();
    await expect(menu).toHaveText('Shop');

    await press(page, 'Enter', 'ArrowDown', 'Enter');
    await expect(menu).toHaveText('Internal tools');
    await expect(page.getByRole('listbox')).toHaveCount(0);
    await expect(menu).toBeFocused();
  });

  test('Space opens it, Enter on the current choice only closes it, and Tab leaves it', async ({ page }) => {
    const menu = page.getByRole('combobox', { name: 'Workspace' });
    await menu.focus();
    await press(page, 'Space');
    await expect(page.getByRole('listbox')).toBeVisible();
    await press(page, 'Enter');
    await expect(page.getByRole('listbox')).toHaveCount(0);
    await expect(menu).toHaveText('Shop');
    await press(page, 'Space');
    await expect(page.getByRole('listbox')).toBeVisible();
    await press(page, 'Tab');
    await expect(page.getByRole('listbox')).toHaveCount(0);
    await expect(page.getByTitle('New Workspace')).toBeFocused();
  });
});

test('the model and effort pickers in the chat footer work with the keys', async ({ page }) => {
  await openTask(page, 'Order export');
  await page.getByRole('button', { name: 'Allow once' }).first().click();
  for (const name of ['Model', 'Effort']) {
    const picker = page.getByRole('combobox', { name, exact: true });
    await expect(picker).toBeEnabled({ timeout: 10_000 });
    const before = await picker.innerText();
    await picker.focus();
    await press(page, 'Enter');
    await expect(page.locator('[role=option][data-active=true]')).toContainText(before);
    await press(page, 'ArrowDown');
    const active = page.locator('[role=option][data-active=true] .pk-n');
    await expect(active).not.toHaveText(before);
    const next = await active.innerText();
    await press(page, 'Enter');
    await expect(picker).toHaveText(next);
    await expect(page.getByRole('listbox')).toHaveCount(0);
  }
});

test('side-panel tabs follow the arrow keys, Home and End', async ({ page }) => {
  await openTask(page, 'Order export');
  const list = page.getByRole('tablist', { name: 'Task details' });
  const tab = (name: string) => list.getByRole('tab', { name: new RegExp(`^${name}\\b`) });
  await expect(tab('Changes')).toHaveAttribute('aria-selected', 'true');
  await tab('Changes').focus();
  await press(page, 'ArrowRight');
  await expect(tab('Review')).toBeFocused();
  await expect(tab('Review')).toHaveAttribute('aria-selected', 'true');
  await expect(tab('Changes')).toHaveAttribute('aria-selected', 'false');
  await expect(page.getByRole('tabpanel', { name: /^Review/ })).toContainText('to agent');
  await press(page, 'End');
  await expect(tab('Stats')).toHaveAttribute('aria-selected', 'true');
  await press(page, 'ArrowRight');
  await expect(tab('Progress')).toHaveAttribute('aria-selected', 'true');
  await press(page, 'ArrowLeft', 'Home');
  await expect(tab('Progress')).toBeFocused();
  // The one Tab stop moves on the next frame, sooner than a person could press Tab.
  await expect(tab('Progress')).toHaveAttribute('tabindex', '0');
  await press(page, 'Tab');
  await expect(page.getByTitle('Refresh')).toBeFocused();
});

test.describe('Task tabs', () => {
  test.beforeEach(async ({ page }) => {
    await openTask(page, 'Order export');
    await openTask(page, 'Add login');
  });
  const tickets = (page: Page) => page.locator('[data-tab]').getByRole('tab').allInnerTexts();

  test('arrow keys move between tabs, and Enter opens one', async ({ page }) => {
    const [first, second] = await tickets(page);
    const board = page.getByRole('tab', { name: 'Board' });
    await expect(taskTab(page, second)).toHaveAttribute('aria-selected', 'true');
    await taskTab(page, second).focus();
    await press(page, 'ArrowLeft');
    await expect(taskTab(page, first)).toBeFocused();
    await expect(taskTab(page, second)).toHaveAttribute('aria-selected', 'true');
    await press(page, 'Enter');
    await expect(taskTab(page, first)).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeFocused(); // the page that opened
    await taskTab(page, first).focus();
    await press(page, 'Home');
    await expect(board).toBeFocused();
    await press(page, 'ArrowLeft');
    await expect(taskTab(page, second)).toBeFocused();
    await press(page, 'ArrowRight', 'Space');
    await expect(board).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('tabpanel', { name: 'Board' })).toBeVisible();
  });

  test('the close button is reached with Tab, and focus moves on when it is used', async ({ page }) => {
    const [first, second] = await tickets(page);
    await taskTab(page, first).focus();
    await press(page, 'Tab');
    const close = page.getByRole('button', { name: `Close ${first}` });
    await expect(close).toBeFocused();
    await expect(close).toHaveCSS('opacity', '1');
    await press(page, 'Enter');
    await expect(taskTab(page, first)).toHaveCount(0);
    await expect(taskTab(page, second)).toBeFocused();
    await press(page, 'Delete');
    await expect(page.locator('[data-tab]')).toHaveCount(0);
    await expect(page.getByRole('tab', { name: 'Board' })).toBeFocused();
  });

  test('a screen reader finds the tabs, and only tabs, in the tab list', async ({ page }) => {
    const client = await page.context().newCDPSession(page);
    // Chrome brings this tree up to date some time after the page, so one look can be too early.
    await expect
      .poll(async () => {
        const { nodes } = await client.send('Accessibility.getFullAXTree');
        const list = nodes.find((n) => n.role?.value === 'tablist' && n.name?.value === 'Open Tasks');
        return (list?.childIds ?? []).map((id) => nodes.find((n) => n.nodeId === id)?.role?.value as unknown);
      })
      .toEqual(['tab', 'tab', 'tab']);
  });

  test('a tab still drags to a new place, and dragging does not open it', async ({ page }) => {
    const [first, second] = await tickets(page);
    await taskTab(page, first).click();
    const from = await taskTab(page, second).boundingBox();
    const to = await taskTab(page, first).boundingBox();
    if (!from || !to) throw new Error('The tabs are not on screen');
    await page.mouse.move(from.x + 5, from.y + 5);
    await page.mouse.down();
    await page.mouse.move(to.x + to.width / 2, to.y + 6, { steps: 8 });
    await page.mouse.up();
    await expect.poll(() => tickets(page)).toEqual([second, first]);
    await expect(taskTab(page, first)).toHaveAttribute('aria-selected', 'true');
  });

  test('a middle click closes a tab without opening it', async ({ page }) => {
    const [first, second] = await tickets(page);
    await taskTab(page, first).click({ button: 'middle' });
    await expect(taskTab(page, first)).toHaveCount(0);
    await expect(taskTab(page, second)).toHaveAttribute('aria-selected', 'true');
  });
});

test('segmented controls are radio buttons with arrow keys', async ({ page }) => {
  const agents = page.getByRole('radiogroup', { name: 'Agent for ghost chats' });
  await agents.getByRole('radio', { name: 'Copilot' }).focus();
  await press(page, 'ArrowRight');
  await expect(agents.getByRole('radio', { name: 'Claude' })).toBeFocused();
  await expect(agents.getByRole('radio', { name: 'Claude' })).toBeChecked();
  await expect(agents.getByRole('radio', { name: 'Copilot' })).not.toBeChecked();

  await openTask(page, 'Order export');
  const layout = page.getByRole('radiogroup', { name: 'Changes layout' });
  await layout.getByRole('radio', { checked: true }).focus();
  await press(page, 'ArrowRight');
  await expect(layout.getByRole('radio', { name: 'List' })).toBeChecked();
  await press(page, 'ArrowRight');
  await expect(layout.getByRole('radio', { name: 'Change' })).toBeChecked();
});

test('the theme is chosen with the arrow keys', async ({ page }) => {
  await page.getByRole('button', { name: 'Settings' }).click();
  const themes = page.getByRole('radiogroup', { name: 'Theme' });
  await themes.getByRole('radio', { name: 'Spectrum Neon' }).focus();
  await press(page, 'ArrowLeft');
  await expect(themes.getByRole('radio', { name: 'Classic' })).toBeChecked();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'classic');
});

test('effort in the Models tab is chosen with the arrow keys, and sent once', async ({ page }) => {
  await openTask(page, 'Order export');
  await page.getByRole('button', { name: 'Allow once' }).first().click();
  await page.getByRole('tab', { name: 'Models' }).click();
  const sent = await watchCommands(page, 'chatSetEffort');
  const current = page.getByRole('radiogroup', { name: 'Effort' }).getByRole('radio', { checked: true });
  await expect(current).toBeEnabled({ timeout: 10_000 });
  await expect(current).toHaveValue('medium');
  await current.focus();
  await press(page, 'ArrowRight');
  await expect(current).toHaveValue('high');
  await press(page, 'ArrowRight');
  await expect(current).toHaveValue('xhigh');
  await expect(current).toBeFocused();
  await expect.poll(sent).toEqual([['chatSetEffort', { taskId: 't2', value: 'xhigh' }]]);
  await expect(page.getByRole('combobox', { name: 'Effort', exact: true })).toHaveText('Extra high');
  expect(await sent()).toHaveLength(1);
});

test('a Dashboard card and a row of the Task table open their Task with the keys', async ({ page }) => {
  const main = page.getByRole('main');
  const rail = page.getByRole('navigation', { name: 'Pages' });
  await rail.getByRole('button', { name: 'Dashboard' }).click();
  await tabTo(page, main.getByRole('list', { name: 'Ongoing tasks' }).getByRole('button', { name: /^TB-102/ }));
  await press(page, 'Enter');
  await expect(main.getByRole('heading', { level: 1, name: 'Order export' })).toBeVisible();

  await rail.getByRole('button', { name: 'Project stats' }).click();
  await tabTo(page, main.getByRole('table', { name: 'Tasks', exact: true }).getByRole('button', { name: /^TB-101/ }));
  await press(page, 'Space');
  await expect(main.getByRole('heading', { level: 1, name: 'Add login' })).toBeVisible();
});

test('all of a Dashboard card and of a Task row can be clicked', async ({ page }) => {
  const main = page.getByRole('main');
  const rail = page.getByRole('navigation', { name: 'Pages' });
  await rail.getByRole('button', { name: 'Dashboard' }).click();
  const clickOn = async (target: Locator, x: number) => {
    await target.scrollIntoViewIfNeeded();
    const box = (await target.boundingBox())!;
    await page.mouse.click(box.x + box.width * x, box.y + box.height / 2);
  };
  await clickOn(main.getByText('9 turns'), 0.5);
  await expect(main.getByRole('heading', { level: 1, name: 'Order export' })).toBeVisible();
  await rail.getByRole('button', { name: 'Project stats' }).click();
  await clickOn(main.getByRole('table', { name: 'Tasks', exact: true }).getByRole('row', { name: /TB-101/ }), 0.98);
  await expect(main.getByRole('heading', { level: 1, name: 'Add login' })).toBeVisible();
});

test('a chart is turned into a table and back with the keys', async ({ page }) => {
  await page.getByRole('navigation', { name: 'Pages' }).getByRole('button', { name: 'Project stats' }).click();
  const chart = page.getByRole('img', { name: 'Tokens per day, last 30 days' });
  await expect(chart).toBeVisible();
  await tabTo(page, page.getByRole('button', { name: 'Show as table (Tokens per day, last 30 days)' }));
  await press(page, 'Enter');
  const table = page.getByRole('table', { name: 'Tokens per day, last 30 days' });
  await expect(table.getByRole('rowheader')).toHaveCount(30);
  await expect(chart).toHaveCount(0);
  const back = page.getByRole('button', { name: 'Show as chart (Tokens per day, last 30 days)' });
  await expect(back).toBeFocused();
  await press(page, 'Space');
  await expect(chart).toBeVisible();
});

test('a run, a step in it and a comment on a change are opened with the keys', async ({ page }) => {
  await openTask(page, 'Order export');
  const feed = page.getByRole('log', { name: 'Conversation' });
  const run = feed.getByRole('button', { name: /^Explored/ });
  await expect(run).toHaveAttribute('aria-expanded', 'true');
  await run.focus();
  await press(page, 'Enter');
  await expect(run).toHaveAttribute('aria-expanded', 'false');
  await press(page, 'Space');
  await expect(run).toHaveAttribute('aria-expanded', 'true');

  const step = feed.getByRole('button', { name: /^Edited orders\.ts/ });
  await expect(step).toHaveAttribute('aria-expanded', 'false');
  await step.focus();
  await press(page, 'Enter');
  await expect(step).toHaveAttribute('aria-expanded', 'true');
  await expect(step).toBeFocused();

  // The next stops are the call itself, "Open at line" and "Comment".
  await press(page, 'Tab', 'Tab', 'Tab', 'Enter');
  const box = page.getByRole('textbox', { name: 'What should the agent change in routes/orders.ts?' });
  await expect(box).toBeVisible();
  await press(page, 'Tab');
  await expect(box).toBeFocused();
  await page.keyboard.type('Use a constant');
  await press(page, 'Control+Enter');
  await expect(page.locator('.qm')).toContainText('Use a constant');
});

test('an attachment that is not a picture opens with the keys', async ({ page }) => {
  await openTask(page, 'Order export');
  await page.evaluate(() => {
    interface Mock {
      opened: unknown[];
      chatFor(id: string): { items: Record<string, unknown>[] };
      emit(event: string, payload: unknown): void;
      handle(type: string, payload: unknown): Promise<unknown>;
    }
    const mock = (window as unknown as { __mock: Mock }).__mock;
    mock.opened = [];
    const handle = mock.handle.bind(mock);
    mock.handle = (type, payload) => {
      if (type === 'openAttachment') mock.opened.push(payload);
      // The plugin sends no picture for a PDF; the mock would.
      return type === 'attachmentData' ? Promise.resolve(null) : handle(type, payload);
    };
    const chat = mock.chatFor('t2');
    chat.items.push({ ...chat.items[0], id: 'pdf', kind: 'user', text: 'See\n📎 plan.pdf' });
    mock.emit('chat', { taskId: 't2', chat });
  });
  await page.getByRole('button', { name: /plan\.pdf/ }).focus();
  await press(page, 'Enter');
  const opened = () => page.evaluate(() => (window as unknown as { __mock: { opened: unknown[] } }).__mock.opened);
  await expect.poll(opened).toEqual([{ taskId: 't2', name: 'plan.pdf' }]);
});

test('opening a side thread puts the cursor in its own input, also with another one open', async ({ page }) => {
  // By place and not by role or name, so that this can also be run against 373eddf, which had the fault.
  await page.locator('.trow', { hasText: 'Order export' }).click();
  await page.getByText('Allow once').first().click();
  const openers = page.locator('.amsg .act button');
  const cursorIsUnder = (message: number) =>
    page.evaluate((at) => {
      const input = document.activeElement;
      const above = [...document.querySelectorAll('.amsg')].filter(
        (m) => input && m.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING,
      );
      return input?.tagName === 'INPUT' && above.length === at + 1;
    }, message);
  for (const message of [0, 1, 0]) {
    await openers.nth(message).focus();
    await press(page, 'Enter');
    await expect.poll(() => cursorIsUnder(message)).toBe(true);
  }
});

test('a side thread is asked, collapsed and opened again with the keys', async ({ page }) => {
  await openTask(page, 'Order export');
  await page.getByText('Allow once').first().click();
  await page.getByRole('button', { name: 'Ask in thread' }).first().focus();
  await press(page, 'Enter');
  await expect(page.getByRole('textbox', { name: 'Ask about this message' })).toBeFocused();
  await page.keyboard.type('what about dates?');
  await press(page, 'Enter');
  const reply = page.getByRole('textbox', { name: 'Reply in thread' });
  await expect(reply).toBeFocused();
  await expect(page.getByRole('button', { name: 'Add to main' })).toBeEnabled();
  await press(page, 'Tab', 'Tab', 'Enter');
  const summary = page.getByRole('button', { name: /1 question Last: Dates are exported.* Expand/ });
  await expect(summary).toBeFocused();
  await press(page, 'Enter');
  await expect(reply).toBeFocused();
});

test('a slash command is picked in the middle of a message with the keys', async ({ page }) => {
  await openTask(page, 'Add login');
  const box = page.getByRole('combobox', { name: 'Message to' });
  await box.focus();
  await page.keyboard.type('first line');
  await press(page, 'Shift+Enter');
  await page.keyboard.type('then /');
  const menu = page.getByRole('listbox', { name: 'Commands' });
  await expect(menu).toBeVisible();
  const active = menu.getByRole('option', { selected: true });
  const first = await active.innerText();
  await expect(box).toHaveAttribute('aria-activedescendant', (await active.getAttribute('id'))!);
  await press(page, 'ArrowUp'); // round to the last one, which has to scroll into view
  await expect(active).not.toHaveText(first);
  await expect(active).toBeInViewport({ ratio: 0.9 });
  await expect(box).toHaveAttribute('aria-activedescendant', (await active.getAttribute('id'))!);
  await press(page, 'Escape');
  await expect(menu).toBeHidden();
  await page.keyboard.type('comp');
  await press(page, 'Tab');
  await page.keyboard.type('now');
  await expect(box).toHaveValue('first line\nthen /compact now');
  await expect(box).toBeFocused();

  // With no menu open the arrow keys belong to the text.
  await press(page, 'ArrowUp', 'Home');
  await page.keyboard.type('The ');
  await expect(box).toHaveValue('The first line\nthen /compact now');
});

test('attachments and queued messages are reached and taken out with the keys', async ({ page }) => {
  await openTask(page, 'Add login');
  const box = page.getByRole('combobox', { name: 'Message to' });
  await box.focus();
  await page.keyboard.type('Look at this next');
  await press(page, 'Enter');
  await page.locator('sy-composer input[type=file]').setInputFiles([
    { name: 'plan.pdf', mimeType: 'application/pdf', buffer: Buffer.from('x') },
    { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('remember this') },
  ]);
  const composer = page.locator('sy-composer');
  await expect(composer.getByRole('listitem')).toHaveCount(3);
  // Back from the message box: the queue, then the files, then the pasted texts.
  await box.focus();
  await press(page, 'Shift+Tab');
  await expect(composer.getByRole('button', { name: 'Remove from the queue' })).toBeFocused();
  await press(page, 'Enter');
  await expect(composer.getByRole('listitem')).toHaveCount(2);
  await expect(box).toBeFocused();
  await press(page, 'Shift+Tab');
  await expect(composer.getByRole('button', { name: 'Remove plan.pdf' })).toBeFocused();
  await press(page, 'Space');
  await expect(composer.getByRole('listitem')).toHaveCount(1);
  await expect(box).toBeFocused();
  await press(page, 'Shift+Tab');
  await expect(composer.getByRole('button', { name: 'Remove File notes.txt' })).toBeFocused();
  await press(page, 'Enter');
  await expect(box).toBeFocused();
  await expect(composer.getByRole('listitem')).toHaveCount(0);
});

test('the message box grows with its text, also when it gets narrower', async ({ page }) => {
  await openTask(page, 'Add login');
  const box = page.getByRole('combobox', { name: 'Message to' });
  const size = page.viewportSize()!;
  const height = () => box.evaluate((el) => el.clientHeight);
  const isCutOff = () => box.evaluate((el) => el.scrollHeight > el.clientHeight + 1);
  const line = await height();
  await box.fill('some words '.repeat(20));
  await expect.poll(height).toBeGreaterThan(line);
  expect(await isCutOff()).toBe(false);
  const wide = await height();
  await page.setViewportSize({ width: 1000, height: 800 });
  await expect.poll(height).toBeGreaterThan(wide);
  expect(await isCutOff()).toBe(false);
  await box.fill('line\n'.repeat(60));
  await expect.poll(height).toBe(180);
  await box.fill('');
  await page.setViewportSize(size); // or the placeholder may need more than one line
  await expect.poll(height).toBe(line);
});
