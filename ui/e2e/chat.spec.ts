import { expect, test } from './mock-app';
import { watchCommands } from './states';
import {
  conversation,
  drawn,
  messageBox,
  messages,
  openTab,
  openTask,
  pasteText,
  place,
  said,
  styleOf,
  type MockWindow,
} from './steps';

test.use({ viewport: { width: 1500, height: 900 } });
test.beforeEach(({ page }) => page.goto('/'));

test('a long paste is held beside the message, folded, and can be read', async ({ page }) => {
  await openTask(page, 'Add login');
  const lines = Array.from({ length: 300 }, (_, i) => `line ${i} some text here`);
  await pasteText(messageBox(page), lines.join('\n'));
  const pastes = page.getByRole('list', { name: 'Pasted text' }).getByRole('listitem');
  await expect(pastes).toHaveCount(1);
  await expect(messageBox(page)).toHaveValue('');
  await expect(pastes).toContainText('300 lines');
  await expect(pastes).not.toContainText('some text here');
  await pastes.getByRole('button', { name: 'View' }).click();
  await expect(pastes.getByRole('region')).toContainText('line 299 some text here');
});

test('the Documents tab lists what the agent made and what was attached, and who made each', async ({ page }) => {
  await openTask(page, 'Add login');
  const panel = await openTab(page, 'Documents');
  await expect(panel.getByText('5 files')).toBeVisible();
  await expect(panel.getByText('Agent', { exact: true })).toHaveCount(2);
  await expect(panel.getByText('You', { exact: true })).toHaveCount(3);
});

test('replies are drawn from their Markdown: tables, tick boxes and links', async ({ page }) => {
  await openTask(page, 'Order export');
  const reply = messages(page).filter({ hasText: 'Checklist' });
  await expect(reply.getByRole('row')).toHaveCount(3);
  await expect(reply.getByRole('img', { name: 'Done', exact: true })).toHaveCount(1);
  await expect(reply.getByRole('img', { name: 'Not done' })).toHaveCount(1);
  await expect(reply).not.toContainText('](http');
  await expect(reply).not.toContainText('|---');
  await expect(reply).not.toContainText('[x]');

  // Each link has the bundled icon, which says nothing to a screen reader.
  const links = reply.getByRole('link');
  await expect(links).toHaveCount(2);
  await expect(links.locator('svg[aria-hidden="true"]')).toHaveCount(2);
  await expect(links.locator('img')).toHaveCount(0);
  expect((await place(links.first().locator('svg'))).width).toBe(14);

  for (const message of await messages(page).all())
    await expect(message.getByRole('button', { name: 'Ask in thread' })).toHaveCount(1);
});

test('a link is handed to the system browser, and the app stays where it is', async ({ page }) => {
  await openTask(page, 'Order export');
  const opened = await watchCommands(page, 'openLink');
  const here = page.url();
  const link = messages(page).getByRole('link', { name: /^Trolley/ });
  await expect(link).toHaveAttribute('href', /^https:\/\/www\.trolley\.co\.uk\//);
  await link.click();
  await expect.poll(opened).toEqual([['openLink', { url: await link.getAttribute('href') }]]);
  expect(page.url()).toBe(here);
  expect(page.context().pages()).toHaveLength(1);
});

test('the headings and short cells of a table stay on one line', async ({ page }) => {
  await openTask(page, 'Add login');
  const table = messages(page).getByRole('table');
  await expect(table.locator('td.nw')).not.toHaveCount(0);
  const wrapped = await table.locator('th, td.nw').evaluateAll((cells) =>
    cells
      .filter((cell) => {
        const text = document.createRange();
        text.selectNodeContents(cell);
        return new Set([...text.getClientRects()].map((line) => Math.round(line.top))).size > 1;
      })
      .map((cell) => cell.textContent),
  );
  expect(wrapped).toEqual([]);
});

test('a picture opens large, and its X closes it', async ({ page }) => {
  await openTask(page, 'Order export');
  await said(page).getByRole('button', { name: 'design.png' }).click();
  const preview = page.getByRole('dialog', { name: 'Image preview' });
  const picture = preview.locator('img');
  await expect.poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  const size = await place(picture);
  expect(size.width).toBeGreaterThan(300);
  expect(size.height).toBeGreaterThan(200);
  await preview.getByRole('button', { name: 'Close' }).click();
  await expect(preview).toHaveCount(0);
});

test('a conversation follows what is added, unless its reader has scrolled up', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 700 });
  await openTask(page, 'Order export');
  const feed = conversation(page);
  const below = () => feed.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight);
  const top = () => feed.evaluate((el) => el.scrollTop);
  const agentSaysMore = async () => {
    const before = await messages(page).count();
    await page.evaluate(() => {
      const mock = (window as unknown as MockWindow).__mock;
      const chat = mock.chatFor('t2');
      const text = 'More words.\n\n'.repeat(12);
      chat.items.push({ ...chat.items[0], id: `m${chat.items.length}`, kind: 'agent', text });
      mock.emit('chat', { taskId: 't2', chat });
    });
    await expect(messages(page)).toHaveCount(before + 1);
    await drawn(page);
  };
  await expect.poll(below, 'it opens at its newest message').toBeLessThan(2);
  await agentSaysMore();
  await expect.poll(below, 'it follows').toBeLessThan(2);

  await feed.hover();
  await page.mouse.wheel(0, -400);
  await expect.poll(below).toBeGreaterThan(300);
  await drawn(page);
  const left = await top();
  await agentSaysMore();
  expect(await top(), 'it stays put').toBe(left);

  await openTask(page, 'Add login');
  await expect.poll(below, 'another chat opens at its newest message').toBeLessThan(2);
  await openTask(page, 'Order export');
  await expect.poll(top, 'the first one is where the reader left it').toBe(left);
});

test('a side thread stays out of the main chat until it is added to the next message', async ({ page }) => {
  await openTask(page, 'Order export');
  await page.getByRole('button', { name: 'Allow once' }).click();
  await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeVisible();
  const message = messages(page).first();
  await message.hover();
  await message.getByRole('button', { name: 'Ask in thread' }).click();
  const thread = page.getByRole('group', { name: /^Side thread about/ });
  const question = thread.getByRole('textbox');
  const answers = thread.getByRole('button', { name: /Pin to main/ });
  await question.fill('what about dates?');
  await question.press('Enter');
  await expect(answers).toHaveCount(1);
  await question.fill('why an escaper?');
  await question.press('Enter');
  await expect(answers).toHaveCount(2);
  for (const text of ['what about dates?', 'why an escaper?'])
    await expect(thread.getByText(text, { exact: true })).toBeVisible();
  await expect(said(page).filter({ hasText: 'what about dates?' })).toHaveCount(0);

  const added = page.locator('.sctx');
  await thread.getByRole('button', { name: 'Add to main' }).click();
  await thread.getByRole('button', { name: 'Short summary' }).click();
  await expect(added).toHaveCount(2);
  for (const left of [1, 0]) {
    await added.first().getByRole('button', { name: 'Remove' }).click();
    await expect(added).toHaveCount(left);
  }
  await answers.first().click();
  await expect(added).toHaveCount(1);
  await expect(added).toContainText('goes with your next message');

  await thread.getByRole('button', { name: 'Collapse' }).click();
  await expect(thread).toHaveCount(0);
  await page.getByRole('button', { name: /2 questions/ }).click();
  await expect(thread).toBeVisible();

  await messageBox(page).fill('Go ahead');
  await messageBox(page).press('Enter');
  await expect(added).toContainText('sent with your last message');
});

test('only one of the pickers below the chat is open at a time', async ({ page }) => {
  await openTask(page, 'Order export');
  await page.getByRole('button', { name: 'Allow once' }).click();
  const picker = (name: string) => page.getByRole('combobox', { name, exact: true });
  const [model, effort] = [picker('Model'), picker('Effort')];
  await expect(model).toBeEnabled();
  await model.click();
  await expect(page.getByRole('listbox', { name: 'Model' })).toBeVisible();
  await effort.click();
  await expect(page.getByRole('listbox', { name: 'Effort' })).toBeVisible();
  await expect(page.getByRole('listbox')).toHaveCount(1);
});

test('what the agent is doing starts level with its messages', async ({ page }) => {
  await page.evaluate(() => localStorage.setItem('switchyard.toolView', 'chips'));
  await page.reload();
  await openTask(page, 'Add login');
  await expect(page.locator('.working')).toBeVisible();
  // The spinners stand 2px in from the text on purpose. Motion is off in these tests, so their boxes do not turn.
  const left = async (selector: string, inset = 0) => (await place(page.locator(selector).first())).x - inset;
  const text = await left('.amsg sy-md');
  expect(await styleOf(page.locator('.working .spin'), 'animation-name')).toBe('none');
  for (const [what, inset] of [
    ['.tch .chip2', 0],
    ['.tnow .spin', 2],
    ['.working .spin', 2],
  ] as const)
    expect(Math.abs((await left(what, inset)) - text), what).toBeLessThanOrEqual(0.5);
});

test('a link stands on the same line as the words around it', async ({ page }) => {
  await openTask(page, 'Order export');
  const link = page.getByRole('link', { name: 'https://example.com/docs' });
  await expect(link).toBeVisible();
  const bottoms = await link.evaluate((a) => {
    const bottomOf = (text: Node | null) => {
      const range = document.createRange();
      range.selectNodeContents(text!);
      return range.getBoundingClientRect().bottom;
    };
    return { link: bottomOf(a.lastChild), before: bottomOf(a.parentElement!.querySelector('s')!.firstChild) };
  });
  expect(bottoms.link).toBeCloseTo(bottoms.before, 1);
});
