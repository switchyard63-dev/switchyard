import { expect, type Locator, type Page } from '@playwright/test';

// What a person does to get somewhere, by the names they see.

/** What the checks use of the fake backend. */
export interface MockWindow {
  __mock: {
    state: {
      workspaces: { repos: { name: string }[] }[];
      tasks: { id: string; title: string }[];
    };
    /** What was asked of each folder or repo that was added or given a first commit. */
    prepared: { path: string; includeFiles: boolean; prepare: boolean }[];
    chatFor(taskId: string): { items: { id: string; kind: string; text: string }[] };
    emit(event: string, payload: unknown): void;
  };
}

export const sidebar = (page: Page) => page.getByRole('complementary', { name: 'Workspace and Tasks' });
export const taskRow = (page: Page, title: string) => sidebar(page).getByRole('button', { name: title });

/** Opens a Task from the sidebar and returns once its conversation is there. */
export async function openTask(page: Page, title: string): Promise<void> {
  await taskRow(page, title).click();
  await expect(page.getByRole('main').getByRole('heading', { level: 1, name: title })).toBeVisible();
  await expect(messages(page).first()).toBeVisible();
}

/** Opens a page of the rail. */
export async function openPage(
  page: Page,
  name: 'Board' | 'Project stats' | 'Reviews' | 'Dashboard',
  heading: string = name,
): Promise<void> {
  await page.getByRole('navigation', { name: 'Pages' }).getByRole('button', { name, exact: true }).click();
  await expect(page.getByRole('main').getByRole('heading', { level: 1, name: heading })).toBeVisible();
}

/** Opens a tab of the side panel and gives its contents. */
export async function openTab(page: Page, name: string): Promise<Locator> {
  const starts = new RegExp(`^${name}\\b`);
  await page.getByRole('tablist', { name: 'Task details' }).getByRole('tab', { name: starts }).click();
  const panel = page.getByRole('tabpanel', { name: starts });
  await expect(panel).toBeVisible();
  return panel;
}

export const conversation = (page: Page) => page.getByRole('log', { name: 'Conversation' });
/** What the agent said. */
export const messages = (page: Page) =>
  conversation(page).getByRole('article', { name: /^(Claude Code|GitHub Copilot)/ });
export const said = (page: Page) => conversation(page).getByRole('article', { name: 'You' });
export const messageBox = (page: Page) => page.getByRole('combobox', { name: 'Message to' });

export async function openSettings(page: Page): Promise<Locator> {
  await page.getByRole('button', { name: 'Settings', exact: true }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Settings' });
  await expect(dialog).toBeVisible();
  return dialog;
}
export async function closeSettings(page: Page): Promise<void> {
  const dialog = page.getByRole('dialog', { name: 'Settings' });
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).toHaveCount(0);
}

/** Where something is on screen. It has to be there. */
export async function place(target: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
  await expect(target).toBeVisible();
  const box = await target.boundingBox();
  if (!box) throw new Error(`${target.toString()} is not on screen`);
  return box;
}
export const styleOf = (target: Locator, property: string) =>
  target.evaluate((el, name) => getComputedStyle(el).getPropertyValue(name), property);
/** What is remembered in this browser under a key. */
export const remembered = (page: Page, key: string) => page.evaluate((k) => localStorage.getItem(k), key);
/** Until what was asked for so far is drawn, for a check that something does NOT change. */
export const drawn = (page: Page) =>
  page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

/** Pastes a text, as from another program. */
export const pasteText = (target: Locator, text: string) =>
  target.evaluate((el, pasted) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', pasted);
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  }, text);
