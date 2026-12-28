/** Tiling layout: a binary tree. A split puts [a] left of [b] ('h') or above it ('v'). Leaves are task ids. */
export type Zone = 'left' | 'right' | 'top' | 'bottom' | 'center';
export type LayoutNode =
  { t: 'leaf'; id: string } | { t: 'split'; dir: 'h' | 'v'; ratio: number; a: LayoutNode; b: LayoutNode };

export const MAX_PANES = 4;

export const leaf = (id: string): LayoutNode => ({ t: 'leaf', id });

export function leaves(n: LayoutNode | null): string[] {
  if (!n) return [];
  return n.t === 'leaf' ? [n.id] : [...leaves(n.a), ...leaves(n.b)];
}

/** Whether [v], read from storage, is a layout this version can draw. */
export function isPaneTree(v: unknown): v is LayoutNode {
  return isNode(v, 0) && leaves(v).length <= MAX_PANES;
}

function isNode(v: unknown, depth: number): v is LayoutNode {
  if (typeof v !== 'object' || v === null || depth >= 5) return false;
  const n: Partial<Record<string, unknown>> = { ...v };
  return n['t'] === 'leaf'
    ? typeof n['id'] === 'string'
    : n['t'] === 'split' &&
        (n['dir'] === 'h' || n['dir'] === 'v') &&
        typeof n['ratio'] === 'number' &&
        isNode(n['a'], depth + 1) &&
        isNode(n['b'], depth + 1);
}

/** The tree without leaf [id]; the sibling of a removed leaf takes the split's place. */
export function removeLeaf(n: LayoutNode | null, id: string): LayoutNode | null {
  if (!n) return null;
  if (n.t === 'leaf') return n.id === id ? null : n;
  const a = removeLeaf(n.a, id),
    b = removeLeaf(n.b, id);
  if (!a) return b;
  if (!b) return a;
  return a === n.a && b === n.b ? n : { ...n, a, b };
}

/** Replaces leaf [target] with whatever [fn] returns for it. */
export function mapLeaf(n: LayoutNode, target: string, fn: (l: LayoutNode) => LayoutNode): LayoutNode {
  if (n.t === 'leaf') return n.id === target ? fn(n) : n;
  return { ...n, a: mapLeaf(n.a, target, fn), b: mapLeaf(n.b, target, fn) };
}

export function swapLeaves(n: LayoutNode, x: string, y: string): LayoutNode {
  if (n.t === 'leaf') return n.id === x ? leaf(y) : n.id === y ? leaf(x) : n;
  return { ...n, a: swapLeaves(n.a, x, y), b: swapLeaves(n.b, x, y) };
}

/** Sets the ratio of the split at [path] ('a'/'b' steps from the root, '' is the root). */
export function setRatioAt(n: LayoutNode, path: string, ratio: number): LayoutNode {
  if (n.t === 'leaf') return n;
  if (path === '') return { ...n, ratio };
  return path[0] === 'a'
    ? { ...n, a: setRatioAt(n.a, path.slice(1), ratio) }
    : { ...n, b: setRatioAt(n.b, path.slice(1), ratio) };
}

/** The tree without the leaves that [keep] refuses, or the same tree when it keeps them all. */
export function prune(n: LayoutNode | null, keep: (id: string) => boolean): LayoutNode | null {
  if (!n) return null;
  if (n.t === 'leaf') return keep(n.id) ? n : null;
  const a = prune(n.a, keep),
    b = prune(n.b, keep);
  if (!a) return b;
  if (!b) return a;
  return a === n.a && b === n.b ? n : { ...n, a, b };
}

/** Where in a pane the pointer is. Near an edge splits that pane that way; the middle replaces or swaps. */
export function zoneAt(nx: number, ny: number, allowSplit: boolean): Zone {
  if (!allowSplit) return 'center';
  const d: [number, Zone][] = [
    [nx, 'left'],
    [1 - nx, 'right'],
    [ny, 'top'],
    [1 - ny, 'bottom'],
  ];
  const [distance, nearest] = d.reduce((least, next) => (next[0] < least[0] ? next : least));
  return distance < 0.28 ? nearest : 'center';
}

export function previewStyle(z: Zone): Record<string, string> {
  switch (z) {
    case 'left':
      return { left: '0', top: '0', width: '50%', height: '100%' };
    case 'right':
      return { left: '50%', top: '0', width: '50%', height: '100%' };
    case 'top':
      return { left: '0', top: '0', width: '100%', height: '50%' };
    case 'bottom':
      return { left: '0', top: '50%', width: '100%', height: '50%' };
    default:
      return { left: '0', top: '0', width: '100%', height: '100%' };
  }
}
