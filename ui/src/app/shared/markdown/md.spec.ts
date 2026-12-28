import { Block, inline, parseMd } from './md';

/** The one block a text is expected to give. */
function only(raw: string): Block {
  const blocks = parseMd(raw);
  expect(blocks).toHaveLength(1);
  return blocks[0]!;
}
const kinds = (raw: string) => parseMd(raw).map((block) => block.kind);

describe('inline', () => {
  it('reads code, bold, italic, struck-out text and named links', () => {
    expect(inline('a `b` **c** _d_ ~~e~~ [f](https://f.dev/x)')).toEqual([
      { kind: 'text', text: 'a ' },
      { kind: 'code', text: 'b' },
      { kind: 'text', text: ' ' },
      { kind: 'b', text: 'c' },
      { kind: 'text', text: ' ' },
      { kind: 'i', text: 'd' },
      { kind: 'text', text: ' ' },
      { kind: 's', text: 'e' },
      { kind: 'text', text: ' ' },
      { kind: 'a', text: 'f', href: 'https://f.dev/x' },
    ]);
  });

  it('leaves the full stop after a bare link out of the link', () => {
    expect(inline('See https://a.dev/x.')).toEqual([
      { kind: 'text', text: 'See ' },
      { kind: 'a', text: 'https://a.dev/x', href: 'https://a.dev/x' },
      { kind: 'text', text: '.' },
    ]);
  });

  it.each(['snake_case_name', '2 * 3 * 4', '**not closed', '`not closed', '[x](javascript:alert(1))', '<b>html</b>'])(
    'leaves %s as plain text',
    (source) => {
      expect(inline(source).map((part) => part.kind)).toEqual(['text']);
      expect(inline(source)[0]!.text).toBe(source);
    },
  );

  it('reads bold in underscores, italic in asterisks and a bare link', () => {
    expect(inline('__a__ *b* https://c.dev')).toEqual([
      { kind: 'b', text: 'a' },
      { kind: 'text', text: ' ' },
      { kind: 'i', text: 'b' },
      { kind: 'text', text: ' ' },
      { kind: 'a', text: 'https://c.dev', href: 'https://c.dev' },
    ]);
  });

  it('does not read markup inside code', () => {
    expect(inline('`**x**`')).toEqual([{ kind: 'code', text: '**x**' }]);
  });

  it('gives nothing for an empty string', () => expect(inline('')).toEqual([]));
});

describe('parseMd', () => {
  it('joins lines into a paragraph and splits paragraphs at a blank line', () => {
    expect(parseMd('one\ntwo\n\nthree')).toEqual([
      { kind: 'p', content: [{ kind: 'text', text: 'one two' }] },
      { kind: 'p', content: [{ kind: 'text', text: 'three' }] },
    ]);
  });

  it('gives nothing for empty or blank text', () => {
    expect(parseMd('')).toEqual([]);
    expect(parseMd('\n  \n')).toEqual([]);
  });

  it('reads heading levels, drops closing hashes and needs a space', () => {
    expect(only('### Plan ##')).toEqual({ kind: 'h', level: 3, content: [{ kind: 'text', text: 'Plan' }] });
    expect(kinds('#123 is fixed')).toEqual(['p']);
  });

  it('keeps code exactly as written, with its language', () => {
    expect(only('```ts\n# not a heading\n\n  - x\n```')).toEqual({
      kind: 'code',
      lang: 'ts',
      text: '# not a heading\n\n  - x',
    });
  });

  it('shows a code block that is still being written', () => {
    expect(parseMd('Here:\n```\nnpm te')[1]).toEqual({ kind: 'code', lang: '', text: 'npm te' });
  });

  it('reads nested, numbered and ticked list items', () => {
    expect(only('- a\n  - b\n2. c\n- [x] d\n- [ ] e')).toEqual({
      kind: 'list',
      items: [
        { content: [{ kind: 'text', text: 'a' }], depth: 0, mark: '•', checked: null },
        { content: [{ kind: 'text', text: 'b' }], depth: 1, mark: '•', checked: null },
        { content: [{ kind: 'text', text: 'c' }], depth: 0, mark: '2.', checked: null },
        { content: [{ kind: 'text', text: 'd' }], depth: 0, mark: '•', checked: true },
        { content: [{ kind: 'text', text: 'e' }], depth: 0, mark: '•', checked: false },
      ],
    });
  });

  it('stops indenting a deeply nested list at four levels', () => {
    expect(only(' '.repeat(20) + '- deep')).toMatchObject({ items: [{ depth: 4 }] });
  });

  it('reads a table with its column alignment', () => {
    expect(only('| A | B | C |\n|:--|:--:|--:|\n| 1 | **2** | 3 |')).toEqual({
      kind: 'table',
      align: ['left', 'center', 'right'],
      head: [[{ kind: 'text', text: 'A' }], [{ kind: 'text', text: 'B' }], [{ kind: 'text', text: 'C' }]],
      rows: [[[{ kind: 'text', text: '1' }], [{ kind: 'b', text: '2' }], [{ kind: 'text', text: '3' }]]],
    });
  });

  it('repairs a table sent on a single line', () => {
    expect(only('| A | B | |---|---| | 1 | 2 | | 3 | 4 |')).toMatchObject({
      kind: 'table',
      rows: [
        [[{ text: '1' }], [{ text: '2' }]],
        [[{ text: '3' }], [{ text: '4' }]],
      ],
    });
  });

  it('reads a table whose separator cells have a single dash', () => {
    expect(only('| A | B | C |\n| :-: | - | -: |\n| 1 | 2 | 3 |')).toMatchObject({
      kind: 'table',
      align: ['center', 'left', 'right'],
      rows: [[[{ text: '1' }], [{ text: '2' }], [{ text: '3' }]]],
    });
    expect(only('| A |\n|:-:|\n| 1 |')).toMatchObject({ kind: 'table', align: ['center'] });
    expect(only('| A | B |\n-|-\n| 1 | 2 |')).toMatchObject({ kind: 'table', align: ['left', 'left'] });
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
      kind: 'table',
      rows: [[[{ text: 'x' }], [], [{ text: '-' }]]],
    });
  });

  it('leaves a line with pipes but no table under it as text', () => expect(kinds('| not a table |')).toEqual(['p']));

  it('tells a rule from a list item, and joins quoted lines', () => {
    expect(kinds('---\n- - -\n- a')).toEqual(['hr', 'hr', 'list']);
    expect(only('> one\n> two')).toEqual({ kind: 'quote', content: [{ kind: 'text', text: 'one two' }] });
  });

  it('ends a table at the first line that is not a row', () =>
    expect(kinds('| A |\n|---|\n| 1 |\nafter')).toEqual(['table', 'p']));

  it('reads an indented fence, and a quote with no space after the mark', () => {
    expect(only('  ```sh \nls\n  ```')).toEqual({ kind: 'code', lang: 'sh', text: 'ls' });
    expect(only('>a')).toEqual({ kind: 'quote', content: [{ kind: 'text', text: 'a' }] });
  });

  it('reads the same text only once', () => expect(parseMd('cached *text*')).toBe(parseMd('cached *text*')));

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
