import { expect, test } from './mock-app';
import { openPage } from './steps';

test.use({ viewport: { width: 1500, height: 1300 } });
test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await openPage(page, 'Project stats', 'Stats');
});

test('usage is shown for each day, in a graph and in a table', async ({ page }) => {
  await expect.poll(() => page.getByRole('table', { name: 'Daily usage' }).getByRole('row').count()).toBeGreaterThan(3);
  const days = page.getByRole('img', { name: /^Tokens per / }).locator('rect.grow');
  await expect(days).toHaveCount(30);
  const drawn = () => days.evaluateAll((all) => all.filter((day) => day.getBoundingClientRect().height > 0).length);
  await expect.poll(drawn).toBeGreaterThanOrEqual(15);
});

test('usage can be grouped by longer periods, each with dates below the graph', async ({ page }) => {
  const graph = page.locator('sy-chart').filter({ has: page.getByRole('img', { name: /^Tokens per / }) });
  const dates = graph.locator('.axis span');
  await expect(dates.first()).toHaveText(/\S/);
  await expect.poll(() => page.locator('sy-chart .axis span').count()).toBeGreaterThanOrEqual(8);
  for (const [period, count] of [
    ['Weekly', 12],
    ['Monthly', 12],
    ['Yearly', 5],
  ] as const) {
    await page.getByRole('main').getByRole('radio', { name: period }).click();
    await expect(graph.locator('rect.grow'), period).toHaveCount(count);
    await expect(dates.first(), period).toHaveText(/\S/);
  }
});

test('the graphs can be drawn as lines, and as bars again', async ({ page }) => {
  const lines = page.locator('sy-chart polyline');
  await expect(page.locator('sy-chart rect.grow')).not.toHaveCount(0);
  await expect(lines).toHaveCount(0);
  await page.getByRole('main').getByRole('radio', { name: 'Line' }).click();
  // The Tasks started and finished are two lines, the usage is one.
  await expect(lines).toHaveCount(3);
  await page.getByRole('main').getByRole('radio', { name: 'Bars' }).click();
  await expect(lines).toHaveCount(0);
});
