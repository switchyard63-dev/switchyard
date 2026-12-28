import { Block, inline, parseMd } from './md';

/** The one block a text is expected to give. */
function only(raw: string): Block {
  const blocks = parseMd(raw);
  expect(blocks).toHaveLength(1);
  return blocks[0]!;
}
const kinds = (raw: string) => parseMd(raw).map((b) => b.k);

describe('inline', () => {
  it('reads code, bold, italic, struck-out text and named links', () => {
    expect(inline('a `b` **c** _d_ ~~e~~ [f](https://f.dev/x)')).toEqual([
      { k: 'text', v: 'a ' },
      { k: 'code', v: 'b' },
      { k: 'text', v: ' ' },
      { k: 'b', v: 'c' },
      { k: 'text', v: ' ' },
      { k: 'i', v: 'd' },
      { k: 'text', v: ' ' },
      { k: 's', v: 'e' },
      { k: 'text', v: ' ' },
      { k: 'a', v: 'f', href: 'https://f.dev/x' },
    ]);
  });

  it('leaves the full stop after a bare link out of the link', () => {
    expect(inline('See https://a.dev/x.')).toEqual([
      { k: 'text', v: 'See ' },
      { k: 'a', v: 'https://a.dev/x', href: 'https://a.dev/x' },
      { k: 'text', v: '.' },
    ]);
  });

  it.each(['snake_case_name', '2 * 3 * 4', '**not closed', '`not closed', '[x](javascript:alert(1))', '<b>html</b>'])(
    'leaves %s as plain text',
    (s) => {
      expect(inline(s).map((x) => x.k)).toEqual(['text']);
      expect(inline(s)[0]!.v).toBe(s);
    },
  );

  it('does not read markup inside code', () => {
    expect(inline('`**x**`')).toEqual([{ k: 'code', v: '**x**' }]);
  });

  it('gives nothing for an empty string', () => expect(inline('')).toEqual([]));
});

describe('parseMd', () => {
  it('joins lines into a paragraph and splits paragraphs at a blank line', () => {
    expect(parseMd('one\ntwo\n\nthree')).toEqual([
      { k: 'p', inl: [{ k: 'text', v: 'one two' }] },
      { k: 'p', inl: [{ k: 'text', v: 'three' }] },
    ]);
  });

  it('gives nothing for empty or blank text', () => {
    expect(parseMd('')).toEqual([]);
    expect(parseMd('\n  \n')).toEqual([]);
  });

  it('reads heading levels, drops closing hashes and needs a space', () => {
    expect(only('### Plan ##')).toEqual({ k: 'h', level: 3, inl: [{ k: 'text', v: 'Plan' }] });
    expect(kinds('#123 is fixed')).toEqual(['p']);
  });

  it('keeps code exactly as written, with its language', () => {
    expect(only('```ts\n# not a heading\n\n  - x\n```')).toEqual({
      k: 'code',
      lang: 'ts',
      v: '# not a heading\n\n  - x',
    });
  });

  it('shows a code block that is still being written', () => {
    expect(parseMd('Here:\n```\nnpm te')[1]).toEqual({ k: 'code', lang: '', v: 'npm te' });
  });

  it('reads nested, numbered and ticked list items', () => {
    expect(only('- a\n  - b\n2. c\n- [x] d\n- [ ] e')).toEqual({
      k: 'list',
      items: [
        { inl: [{ k: 'text', v: 'a' }], d: 0, mark: '•', checked: null },
        { inl: [{ k: 'text', v: 'b' }], d: 1, mark: '•', checked: null },
        { inl: [{ k: 'text', v: 'c' }], d: 0, mark: '2.', checked: null },
        { inl: [{ k: 'text', v: 'd' }], d: 0, mark: '•', checked: true },
        { inl: [{ k: 'text', v: 'e' }], d: 0, mark: '•', checked: false },
      ],
    });
  });

  it('stops indenting a deeply nested list at four levels', () => {
    expect(only(' '.repeat(20) + '- deep')).toMatchObject({ items: [{ d: 4 }] });
  });

  it('reads a table with its column alignment', () => {
    expect(only('| A | B | C |\n|:--|:--:|--:|\n| 1 | **2** | 3 |')).toEqual({
      k: 'table',
      align: ['left', 'center', 'right'],
      head: [[{ k: 'text', v: 'A' }], [{ k: 'text', v: 'B' }], [{ k: 'text', v: 'C' }]],
      rows: [[[{ k: 'text', v: '1' }], [{ k: 'b', v: '2' }], [{ k: 'text', v: '3' }]]],
    });
  });

  it('repairs a table sent on a single line', () => {
    expect(only('| A | B | |---|---| | 1 | 2 | | 3 | 4 |')).toMatchObject({
      k: 'table',
      rows: [
        [[{ v: '1' }], [{ v: '2' }]],
        [[{ v: '3' }], [{ v: '4' }]],
      ],
    });
  });

  it('reads a table whose separator cells have a single dash', () => {
    expect(only('| A | B | C |\n| :-: | - | -: |\n| 1 | 2 | 3 |')).toMatchObject({
      k: 'table',
      align: ['center', 'left', 'right'],
      rows: [[[{ v: '1' }], [{ v: '2' }], [{ v: '3' }]]],
    });
    expect(only('| A |\n|:-:|\n| 1 |')).toMatchObject({ k: 'table', align: ['center'] });
    expect(only('| A | B |\n-|-\n| 1 | 2 |')).toMatchObject({ k: 'table', align: ['left', 'left'] });
  });

  it.each([
    ['a lone dash under it', '| note |\n-'],
    ['a dash row with fewer cells', '| a | b |\n| - |'],
    ['a dash row with more cells', '| a |\n| - | - |'],
    ['a row of values and dashes', '| a | b |\n| - | 2 |'],
    ['empty and dash cells on one line', '| a | | - |'],
    ['a dash between empty cells on one line', '| a | | - | | b |'],
    ['no pipe at the start', 'a | b\n- c | d'],
  ])('leaves a line with pipes and %s as text', (_, raw) => expect(kinds(raw)).not.toContain('table'));

  it('keeps a row with an empty cell before a dash in one piece', () => {
    expect(only('| A | B | C |\n|---|---|---|\n| x | | - |')).toMatchObject({
      k: 'table',
      rows: [[[{ v: 'x' }], [], [{ v: '-' }]]],
    });
  });

  it('leaves a line with pipes but no table under it as text', () => expect(kinds('| not a table |')).toEqual(['p']));

  it('tells a rule from a list item, and joins quoted lines', () => {
    expect(kinds('---\n- - -\n- a')).toEqual(['hr', 'hr', 'list']);
    expect(only('> one\n> two')).toEqual({ k: 'quote', inl: [{ k: 'text', v: 'one two' }] });
  });

  it('starts a new block without needing a blank line first', () => {
    expect(kinds('text\n# head\ntext\n- item\ntext\n```\ncode\n```\ntext')).toEqual([
      'p',
      'h',
      'p',
      'list',
      'p',
      'code',
      'p',
    ]);
  });
});
