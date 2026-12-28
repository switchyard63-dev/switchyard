import type { Page } from '@playwright/test';
import { installColours } from './colours';
import { expect, test } from './mock-app';
import { states } from './states';

/**
 * axe checks text as it stands with the pointer away, and skips what it cannot work out. This checks all text, also while
 * hovered or disabled, on more states than axe scans.
 */

/** Makes every :hover rule apply to the whole page at once. A class weighs the same as :hover, so nothing else changes. */
const hoverEverything = () => {
  for (const sheet of document.styleSheets) {
    for (const rule of sheet.cssRules) {
      if (rule instanceof CSSStyleRule && rule.selectorText.includes(':hover')) {
        rule.selectorText = rule.selectorText.replaceAll(':hover', '.hovered');
      }
    }
  }
  for (const el of document.body.querySelectorAll('*')) el.classList.add('hovered');
};

/** Each piece of text that is too faint, or that is dimmed with opacity. */
const faintText = () => {
  const { behind, contrast, name, over, parse } = window.colours;
  const found = new Set<string>();

  const check = (el: Element, text: string, colour: string, opacity: number) => {
    for (let e: Element | null = el; e; e = e.parentElement) opacity *= Number(getComputedStyle(e).opacity);
    if (!opacity) return;
    if (opacity < 1) found.add(`dimmed to ${opacity.toFixed(2)}: ${name(el)}`);
    const under = behind(el);
    const ratio = contrast(over(parse(colour), under), under);
    // A symbol on its own is a picture, and pictures need 3:1.
    const needed = /[\p{L}\p{N}]/u.test(text) ? 4.5 : 3;
    if (ratio < needed) found.add(`${ratio.toFixed(2)}: ${name(el)}`);
  };

  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    const el = texts.currentNode.parentElement;
    const text = texts.currentNode.nodeValue?.trim();
    if (!el || !text || !el.checkVisibility({ visibilityProperty: true })) continue;
    const style = getComputedStyle(el);
    check(el, text, el instanceof SVGElement ? style.fill : style.color, 1);
  }
  for (const box of document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')) {
    // The value of a box to tick or a radio button is not drawn.
    if (!box.checkVisibility() || box.type === 'checkbox' || box.type === 'radio') continue;
    if (box.value) check(box, box.value, getComputedStyle(box).color, 1);
    else if (box.placeholder) {
      const hint = getComputedStyle(box, '::placeholder');
      check(box, box.placeholder, hint.color, Number(hint.opacity));
    }
  }
  return [...found];
};

async function expectReadable(page: Page, when: string): Promise<void> {
  expect.soft(await page.evaluate(faintText), `Text that is hard to read ${when}`).toEqual([]);
}

for (const theme of ['neon', 'classic']) {
  for (const state of states) {
    test(`contrast: ${theme} / ${state.name}`, async ({ page }) => {
      await page.addInitScript((id) => localStorage.setItem('switchyard.theme', id), theme);
      await page.goto('/');
      await page.evaluate(installColours);
      await state.open(page);
      await page.mouse.move(0, 0);
      // Opening a state may load the page again.
      await page.evaluate(installColours);

      await expectReadable(page, 'with the pointer away');
      await page.evaluate(hoverEverything);
      await expectReadable(page, 'under the pointer');
    });
  }
}
