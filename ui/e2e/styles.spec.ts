import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

// Rules about the source of the styles, which no screen can show. What the screens look like is in contrast.spec.ts and focus.spec.ts.

const src = join(__dirname, '..', 'src');
const withoutComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const read = (path: string) => withoutComments(readFileSync(join(src, path), 'utf8'));
const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter(
  (path) => /\.(css|ts|html)$/.test(path) && !/\.spec\.ts$|^testing/.test(path),
);
const shared = read('styles.css');

/** What stands before every `{`, and what the innermost blocks hold. */
const rules = [...shared.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector = '', body = '']) => ({
  selector: selector.trim(),
  body: body.trim(),
}));

test('a theme sets variables and nothing else', () => {
  const themes = rules.filter((r) => r.selector.includes('data-theme'));
  expect(themes.map((r) => r.selector)).toEqual(["html[data-theme='neon']"]);
  for (const { body } of themes)
    expect(body.split(';').filter((line) => line.trim() && !line.trim().startsWith('--'))).toEqual([]);
  const elsewhere = files.filter((path) => path !== 'styles.css' && /data-theme=/.test(read(path)));
  expect(elsewhere, 'Components that ask which theme it is').toEqual([]);
});

test('the shared stylesheet has only these classes', () => {
  const classes = new Set(rules.flatMap((r) => r.selector.match(/\.[a-z][\w-]*/gi) ?? []));
  // The variants of a button, the helpers, and the page while something is dragged. How a screen or a widget looks goes in its component.
  expect([...classes].sort()).toEqual(
    [
      '.bad',
      '.cover',
      '.dng',
      '.dragging-any',
      '.ghost',
      '.mono',
      '.mu',
      '.ok',
      '.out',
      '.pri',
      '.sp',
      '.sr-only',
    ].sort(),
  );
});

test('every variable that is used without a fallback is set somewhere', () => {
  const all = files.map(read).join('\n');
  const set = new Set([...all.matchAll(/(--[\w-]+)\s*:/g)].map(([, name = '']) => name));
  const used = new Set([...all.matchAll(/var\(\s*(--[\w-]+)\s*\)/g)].map(([, name = '']) => name));
  expect([...used].filter((name) => !set.has(name))).toEqual([]);
  const named = new Set([...all.matchAll(/var\(\s*(--[\w-]+)/g)].map(([, name = '']) => name));
  // The colours of a status are put together from its name.
  expect(
    [...set].filter((name) => !named.has(name) && !name.startsWith('--status-')),
    'Never used',
  ).toEqual([]);
});

test('no template has a fixed inline style', () => {
  const inline = files.filter((path) => /\sstyle="|host: \{[^}]*style: '/.test(read(path)));
  expect(inline).toEqual([]);
});
