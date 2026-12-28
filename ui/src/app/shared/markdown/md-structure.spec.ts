import { parseMd } from './md';
import { ListGroup, nestItems } from './md-structure';

/** "a[b[c] d]" for a and, inside it, b with c, and d. */
const drawn = (lists: ListGroup[]): string =>
  lists
    .flatMap((list) => list.items)
    .map(
      (entry) =>
        entry.item.content.map((part) => part.text).join('') + (entry.lists.length ? `[${drawn(entry.lists)}]` : ''),
    )
    .join(' ');
const nest = (raw: string): ListGroup[] => {
  const [list] = parseMd(raw);
  return list?.kind === 'list' ? nestItems(list.items) : [];
};

describe('nestItems', () => {
  it.each([
    ['- a\n- b', 'a b'],
    ['- a\n  - b\n    - c\n  - d\n- e', 'a[b[c] d] e'],
    ['- a\n      - b\n  - c', 'a[b c]'],
    ['    - a\n- b', 'a b'],
  ])('nests %j', (raw, expected) => expect(drawn(nest(raw))).toBe(expected));

  it('keeps an item that skips a level as far in as it was written', () => {
    expect(nest('- a\n      - b')[0]!.items[0]!.lists[0]!.items[0]!.steps).toBe(3);
  });
});
