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
type Plain = Exclude<Block, { kind: 'h' | 'list' }>;
export type Section =
  Plain | (Extract<Block, { kind: 'h' }> & { tag: HeadingTag }) | { kind: 'list'; lists: ListGroup[] };

/** The parser gives each item a depth; HTML wants lists inside items. */
export function nestItems(items: readonly Item[]): ListGroup[] {
  const top: ListGroup[] = [];
  const parents: ListItem[] = [];
  for (const item of items) {
    while (parents.length && parents.at(-1)!.item.depth >= item.depth) parents.pop();
    const parent = parents.at(-1);
    const lists = parent?.lists ?? top;
    const ordered = item.mark !== '•';
    let list = lists.at(-1);
    if (!list || list.ordered !== ordered) lists.push((list = { ordered, items: [] }));
    const entry = { item, steps: item.depth - (parent?.item.depth ?? 0), lists: [] };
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
  return blocks.map((block): Section => {
    if (block.kind === 'list') return { kind: 'list', lists: nestItems(block.items) };
    if (block.kind !== 'h') return block;
    while (above.length && above.at(-1)! >= block.level) above.pop();
    above.push(block.level);
    return { ...block, tag: Math.min(above.length + 1, 6) as HeadingTag };
  });
}
