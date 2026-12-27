import { Block, Item } from './md';

export interface ListItem {
  item: Item;
  /** Levels between this item and the one it sits in: more than one when a level was skipped. */
  steps: number;
  lists: ListGroup[];
}
/** Neighbouring items that are all numbered, or all not. */
export interface ListGroup {
  ordered: boolean;
  items: ListItem[];
}
export type HeadingTag = 2 | 3 | 4 | 5 | 6;
type Plain = Exclude<Block, { k: 'h' | 'list' }>;
export type Section = Plain | (Extract<Block, { k: 'h' }> & { tag: HeadingTag }) | { k: 'list'; lists: ListGroup[] };

/** The parser gives each item a depth; HTML wants lists inside items. */
export function nestItems(items: readonly Item[]): ListGroup[] {
  const top: ListGroup[] = [];
  const parents: ListItem[] = [];
  for (const item of items) {
    while (parents.length && parents.at(-1)!.item.d >= item.d) parents.pop();
    const parent = parents.at(-1);
    const lists = parent?.lists ?? top;
    const ordered = item.mark !== '•';
    let list = lists.at(-1);
    if (!list || list.ordered !== ordered) lists.push((list = { ordered, items: [] }));
    const entry = { item, steps: item.d - (parent?.item.d ?? 0), lists: [] };
    list.items.push(entry);
    parents.push(entry);
  }
  return top;
}

/**
 * Gives every heading its place on the page, under the page's own h1. Agents start at any level and skip some, which a page may not:
 * a heading here is one below the heading it sits under. It depends only on what came before, so nothing changes level while a reply streams in.
 */
export function structure(blocks: readonly Block[]): Section[] {
  const above: number[] = [];
  return blocks.map((b): Section => {
    if (b.k === 'list') return { k: 'list', lists: nestItems(b.items) };
    if (b.k !== 'h') return b;
    while (above.length && above.at(-1)! >= b.level) above.pop();
    above.push(b.level);
    return { ...b, tag: Math.min(above.length + 1, 6) as HeadingTag };
  });
}
