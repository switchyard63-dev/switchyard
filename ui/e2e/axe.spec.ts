import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from './mock-app';
import { states } from './states';

const themes = ['neon', 'classic'];
const wcagLevelAandAA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

/** Scans what is on screen. Returns a line for each problem and for each element that has it. */
async function scan(page: Page): Promise<string[]> {
  const { violations } = await new AxeBuilder({ page }).withTags(wcagLevelAandAA).analyze();
  return violations.flatMap((v) => [`${v.id}: ${v.help}`, ...v.nodes.map((n) => `  ${n.target.join(' ')}  ${n.html}`)]);
}

for (const theme of themes) {
  for (const screen of states) {
    const name = `${theme} / ${screen.name}`;

    test(`axe: ${name}`, async ({ page }) => {
      // The fake data counts back from today, so a fixed day keeps the graphs, and what axe finds in them, the same.
      await page.clock.install({ time: new Date('2026-12-15T12:00:00Z') });
      await page.addInitScript((id) => localStorage.setItem('switchyard.theme', id), theme);
      await page.goto('/');
      await screen.open(page);

      // Off whatever was clicked: axe sees some hovered buttons differently from one run to the next.
      await page.mouse.move(0, 0);

      expect(await scan(page)).toEqual([]);
    });
  }
}
