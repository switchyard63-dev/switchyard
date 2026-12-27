import { installColours } from './colours';
import { expect, test } from './mock-app';
import { states } from './states';

/** What is wrong with the way the focused control shows its focus, or null. Marks the control so a second visit is noticed. */
const focusProblem = () => {
  const { behind, contrast, name, over, parse } = window.colours;
  const el = document.activeElement;
  if (!el || el === document.body) return { seen: true, problem: null };
  const seen = el.hasAttribute('data-focus-seen');
  el.setAttribute('data-focus-seen', '');

  for (let e: Element | null = el; e; e = e.parentElement) {
    if (Number(getComputedStyle(e).opacity) < 1) return { seen, problem: `faded: ${name(el)}` };
  }

  // The message box and the search box have no edge of their own: the frame around them shows it.
  const problems: string[] = [];
  for (let e: Element | null = el, i = 0; e && i < 2; e = e.parentElement, i++) {
    const style = getComputedStyle(e);
    const width = parseFloat(style.outlineWidth);
    if (style.outlineStyle === 'none' || width < 2) {
      problems.push('no outline');
      continue;
    }
    // On the inside the ring lies on the control itself, on the outside on whatever is around it.
    const offset = parseFloat(style.outlineOffset);
    const under = behind(offset < 0 ? e : e.parentElement);
    const ratio = contrast(over(parse(style.outlineColor), under), under);
    if (ratio < 3) {
      problems.push(`outline at ${ratio.toFixed(2)}:1`);
      continue;
    }
    const box = e.getBoundingClientRect();
    const reach = width + offset;
    const ring = {
      left: box.left - reach,
      right: box.right + reach,
      top: box.top - reach,
      bottom: box.bottom + reach,
    };
    let cutBy: Element | null = null;
    let left = Math.max(ring.left, 0);
    let right = Math.min(ring.right, innerWidth);
    let top = Math.max(ring.top, 0);
    let bottom = Math.min(ring.bottom, innerHeight);
    // An open dialog or popover is drawn above the page, so nothing around it cuts it off.
    const page = e.closest(':modal, :popover-open')?.parentElement ?? null;
    for (let p = e.parentElement; p && p !== page; p = p.parentElement) {
      if (getComputedStyle(p).overflow === 'visible') continue;
      const clip = p.getBoundingClientRect();
      left = Math.max(left, clip.left + p.clientLeft);
      right = Math.min(right, clip.left + p.clientLeft + p.clientWidth);
      top = Math.max(top, clip.top + p.clientTop);
      bottom = Math.min(bottom, clip.top + p.clientTop + p.clientHeight);
      cutBy ??= p;
    }
    const cut = Math.max(left - ring.left, ring.right - right, top - ring.top, ring.bottom - bottom);
    // One pixel of a two pixel ring may go.
    if (cut > 1.01) {
      problems.push(`outline cut off by ${cutBy ? name(cutBy) : 'the window'}`);
      continue;
    }
    return { seen, problem: null };
  }
  return { seen, problem: `${problems[0]}: ${name(el)}` };
};

for (const theme of ['neon', 'classic']) {
  for (const state of states) {
    test(`focus: ${theme} / ${state.name}`, async ({ page }) => {
      await page.addInitScript((id) => localStorage.setItem('switchyard.theme', id), theme);
      await page.goto('/');
      await state.open(page);
      await page.evaluate(installColours);

      const problems: string[] = [];
      let visited = 0;
      // Leaving the last control goes round to the first, by way of the page itself.
      for (let presses = 0, repeats = 0; presses < 400 && repeats < 3; presses++) {
        await page.keyboard.press('Tab');
        const { seen, problem } = await page.evaluate(focusProblem);
        repeats = seen ? repeats + 1 : 0;
        if (!seen) visited++;
        if (problem && !problems.includes(problem)) problems.push(problem);
      }
      expect(visited, 'Tab reached the controls').toBeGreaterThanOrEqual(state.controls ?? 2);
      expect(problems, 'Controls that do not show that they have the focus').toEqual([]);
    });
  }
}
