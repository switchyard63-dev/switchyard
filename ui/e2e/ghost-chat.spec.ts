import type { Page } from '@playwright/test';
import { expect, test } from './mock-app';
import { conversation, messageBox, messages, sidebar } from './steps';

test.use({ viewport: { width: 1500, height: 900 } });
test.beforeEach(({ page }) => page.goto('/'));

const listed = (page: Page) => sidebar(page).getByRole('list', { name: 'Ghost chats' }).getByRole('listitem');
const start = (page: Page) => sidebar(page).getByRole('button', { name: '👻 Ghost chat' }).click();
const heading = (page: Page) => page.getByRole('main').getByRole('heading', { level: 1 });
async function ask(page: Page, question: string): Promise<void> {
  await messageBox(page).fill(question);
  await messageBox(page).press('Enter');
  await expect(conversation(page).getByRole('article', { name: 'You' })).toContainText(question);
}

test('a ghost chat is a chat and nothing else', async ({ page }) => {
  await start(page);
  await expect(messageBox(page)).toBeVisible();
  await expect(heading(page)).toHaveText(/New chat/);
  await ask(page, 'Explain git stash');
  await expect(messages(page)).toHaveCount(1);
  await expect(page.getByRole('button', { name: /^Ask in thread/ })).toHaveCount(0);
  await expect(page.getByRole('tablist', { name: 'Task details' })).toHaveCount(0);
  await expect(page.getByRole('complementary')).toHaveCount(1); // the sidebar
});

test('ghost chats are told apart by their first question, and are gone once closed', async ({ page }) => {
  await start(page);
  await expect(listed(page)).toHaveText([/New chat.*Copilot/]);
  await ask(page, 'How do I rebase a branch onto main without losing my local commits?');
  await expect(listed(page)).toHaveText([/How do I rebase a branch.*….*Copilot/]);
  const name = await listed(page).first().getByRole('button').first().innerText();
  expect(name.replace('👻', '').trim().length).toBeLessThanOrEqual(38);
  await expect(heading(page)).toHaveText(/How do I rebase/);

  await sidebar(page).getByRole('radio', { name: 'Claude', exact: true }).click();
  await start(page);
  await expect(listed(page)).toHaveText([/How do I rebase/, /New chat.*Claude/]);
  await expect(heading(page)).toHaveText(/New chat/);
  await ask(page, 'Explain git stash');
  await expect(listed(page)).toHaveText([/How do I rebase/, /Explain git stash/]);

  await page.getByRole('button', { name: 'Close ghost chat Explain git stash' }).click();
  await expect(listed(page)).toHaveCount(1);
  await page.getByRole('button', { name: /^Close ghost chat How do I rebase/ }).click();
  await expect(listed(page)).toHaveCount(0);
  await expect(messageBox(page)).toHaveCount(0);
});
