import type { Locator, Page } from '@playwright/test';
import { expect, test } from './mock-app';
import { closeSettings, conversation, openSettings, openTask, place, remembered, styleOf } from './steps';

// The commands of the agent in a chat, drawn in the way chosen in Settings. What each view holds is in tool-views.spec.ts of the app.

test.use({ viewport: { width: 1500, height: 900 } });
test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await openTask(page, 'Add login');
});

async function choose(page: Page, view: 'Classic' | 'Summary' | 'Timeline' | 'Chips'): Promise<void> {
  await (await openSettings(page)).getByRole('radio', { name: view, exact: true }).click();
  await closeSettings(page);
}
const cards = (page: Page) => conversation(page).getByRole('button', { name: /\d+ steps$/ });
const steps = (within: Locator) =>
  within.getByRole('button', { name: /^(Running )?(Read|Searched|Edited|Created|Ran) / });

test('Summary, the first choice, says in plain words what a run did, and opens on its steps', async ({ page }) => {
  await expect(cards(page)).toHaveCount(2);
  const card = cards(page).filter({ hasText: 'ran 1 command' });
  await expect(card).toHaveText(/Explored .* changed .* ran /);
  const run = page.locator('sy-tool-run').filter({ has: page.getByRole('button', { name: /ran 1 command/ }) });
  await expect(card).toHaveAttribute('aria-expanded', 'true'); // the agent is at work on it
  await expect(steps(run)).not.toHaveCount(0);
  await card.click();
  await expect(card).toHaveAttribute('aria-expanded', 'false');
  await expect(steps(run)).toHaveCount(0);
  await card.click();
  await expect(run.getByRole('button', { name: /^Edited csv\.ts/ })).toBeVisible();
  await expect(run.getByRole('button', { name: /^Created export\.ts/ })).toBeVisible();
  // The target alone, without the options the command had.
  await expect(run.getByRole('button', { name: 'Searched requireAuth', exact: true })).toBeVisible();

  // It fills its row, so it does not shrink when it is pressed, as other buttons do.
  const { x, y } = await place(card);
  await page.mouse.move(x + 40, y + 8);
  await page.mouse.down();
  expect(await card.evaluate((el) => el.matches(':active'))).toBe(true);
  expect(await styleOf(card, 'transform')).toBe('none');
  await page.mouse.up();
});

test('the view is chosen in Settings, explained there, and remembered', async ({ page }) => {
  const settings = await openSettings(page);
  const views = settings.getByRole('radiogroup', { name: 'Command view' });
  await expect(views.locator('label')).toHaveText(['Classic', 'Summary', 'Timeline', 'Chips']);
  await expect(views.getByRole('radio', { name: 'Summary' })).toBeChecked();
  await expect(settings.getByText(/card per run/)).toBeVisible();
  await closeSettings(page);
  // Only there: it used to stand below the message box as well.
  await expect(page.getByRole('radiogroup', { name: 'Command view' })).toHaveCount(0);

  await choose(page, 'Classic');
  await expect(cards(page)).toHaveCount(0);
  await expect(conversation(page).getByRole('button', { name: /npm test -- orders$/ })).toBeVisible();
  await expect.poll(() => conversation(page).locator('sy-tool-call').count()).toBeGreaterThanOrEqual(4);
  expect(await remembered(page, 'switchyard.toolView')).toBe('classic');
});

test('Timeline shows the same steps on a rail, each dot level with its text', async ({ page }) => {
  await choose(page, 'Timeline');
  await expect(cards(page)).toHaveCount(0);
  const run = conversation(page).locator('sy-tool-run').last();
  await expect.poll(() => steps(run).count()).toBeGreaterThanOrEqual(5);
  // The dots are drawn by the stylesheet, so there is no element to ask for their place.
  const offsets = await run.locator('.ttl').evaluate((rail) => {
    const middle = rail.getBoundingClientRect().left + parseFloat(getComputedStyle(rail).borderLeftWidth) / 2;
    return [...rail.querySelectorAll('.stpb')].map((step) => {
      const box = step.getBoundingClientRect();
      const dot = getComputedStyle(step, '::before');
      const text = step.querySelector('.stg, .sv')!.getBoundingClientRect();
      const half = parseFloat(dot.width) / 2;
      return {
        fromRail: box.left + parseFloat(dot.left) + half - middle,
        fromText: box.top + parseFloat(dot.top) + half - (text.top + text.height / 2),
      };
    });
  });
  expect(offsets.length).toBeGreaterThanOrEqual(5);
  for (const { fromRail, fromText } of offsets) {
    expect(Math.abs(fromRail)).toBeLessThanOrEqual(1);
    expect(Math.abs(fromText)).toBeLessThanOrEqual(2.5);
  }
});

test('Chips counts the steps of each kind in its own colour, and lists those of one', async ({ page }) => {
  await choose(page, 'Chips');
  await expect(cards(page)).toHaveCount(0);
  const run = conversation(page).locator('sy-tool-run').last();
  const chips = run.getByRole('button', { name: /^(Read|Searched|Edited|Created|Ran|Thinking) \d+$/ });
  await expect.poll(() => chips.count()).toBeGreaterThanOrEqual(3);
  const colours = await chips.evaluateAll((all) => all.map((chip) => getComputedStyle(chip).backgroundColor));
  expect(new Set(colours).size).toBeGreaterThanOrEqual(3);

  const before = await run.getByRole('button').count();
  await chips.filter({ hasText: 'Edited' }).click();
  await expect.poll(() => run.getByRole('button').count()).toBeGreaterThan(before);
  const listed = run.locator('sy-tool-step').getByRole('button');
  await expect(listed).not.toHaveCount(0);
  for (const step of await listed.all()) await expect(step).toHaveText(/Edited|Created/);
});

test('in Classic the sign that the agent works is in line with the dots of its commands', async ({ page }) => {
  await choose(page, 'Classic');
  const middle = async (target: Locator) => {
    const box = await place(target);
    return box.x + box.width / 2;
  };
  const sign = await middle(page.locator('.working .spin'));
  expect(Math.abs(sign - (await middle(page.locator('sy-tool-call .ts').last())))).toBeLessThanOrEqual(3);
});
