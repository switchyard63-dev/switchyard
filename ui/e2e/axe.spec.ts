import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { decreases, increases, readBaseline, shrinkBaseline } from './axe-baseline';
import { expect, test } from './mock-app';
import { screens } from './screens';

const themes = ['neon', 'classic'];
const wcagLevelAandAA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

/** Scans what is on screen. Returns the count per rule, and a line for each element to read when a check fails. */
async function scan(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(wcagLevelAandAA).analyze();
  return {
    counts: Object.fromEntries<number>(violations.map((v) => [v.id, v.nodes.length])),
    describe: (rules: string[]) =>
      violations
        .filter((v) => rules.includes(v.id))
        .map((v) => `${v.id}: ${v.help}\n${v.nodes.map((n) => `  ${n.target.join(' ')}  ${n.html}`).join('\n')}`)
        .join('\n'),
  };
}

for (const theme of themes) {
  for (const screen of screens) {
    const name = `${theme} / ${screen.name}`;

    test(`axe: ${name}`, async ({ page }, testInfo) => {
      // The fake data counts back from today, so a fixed day keeps the graphs, and what axe finds in them, the same.
      await page.clock.install({ time: new Date('2026-12-15T12:00:00Z') });
      await page.addInitScript((id) => localStorage.setItem('switchyard.theme', id), theme);
      await page.goto('/');
      await screen.open(page);

      // Off whatever was clicked: axe sees some hovered buttons differently from one run to the next.
      await page.mouse.move(0, 0);

      const known = readBaseline()[name] ?? {};
      const found = await scan(page);

      const worse = increases(known, found.counts);
      expect(worse, `New accessibility problems:\n${found.describe(Object.keys(worse))}`).toEqual({});

      const better = decreases(known, found.counts);
      if (Object.keys(better).length && testInfo.config.updateSnapshots === 'changed') {
        shrinkBaseline(name, found.counts);
        return;
      }
      expect(better, 'Fixed, thank you. Take it out of the baseline with "npm run test:axe:shrink"').toEqual({});
    });
  }
}

test('axe: the baseline lists only screens that are scanned', () => {
  const scanned = themes.flatMap((theme) => screens.map((screen) => `${theme} / ${screen.name}`));
  expect(Object.keys(readBaseline()).filter((name) => !scanned.includes(name))).toEqual([]);
});
