/** Tiling layout: a binary tree. A split puts [a] left of [b] ('h') or above it ('v'). Leaves are task ids. */
export type Zone = 'left' | 'right' | 'top' | 'bottom' | 'center';
export type LayoutNode =
  { t: 'leaf'; id: string } | { t: 'split'; dir: 'h' | 'v'; ratio: number; a: LayoutNode; b: LayoutNode };

export const MAX_PANES = 4;

export const leaf = (id: string): LayoutNode => ({ t: 'leaf', id });

export function leaves(node: LayoutNode | null): string[] {
  if (!node) return [];
  return node.t === 'leaf' ? [node.id] : [...leaves(node.a), ...leaves(node.b)];
}

/** Whether [value], read from storage, is a layout this version can draw. */
export function isPaneTree(value: unknown): value is LayoutNode {
  return isNode(value, 0) && leaves(value).length <= MAX_PANES;
}

function isNode(value: unknown, depth: number): value is LayoutNode {
  if (typeof value !== 'object' || value === null || depth >= 5) return false;
  const node: Partial<Record<string, unknown>> = { ...value };
  return node['t'] === 'leaf'
    ? typeof node['id'] === 'string'
    : node['t'] === 'split' &&
        (node['dir'] === 'h' || node['dir'] === 'v') &&
        typeof node['ratio'] === 'number' &&
        isNode(node['a'], depth + 1) &&
        isNode(node['b'], depth + 1);
}

/** The tree without leaf [id]; the sibling of a removed leaf takes the split's place. */
export function removeLeaf(node: LayoutNode | null, id: string): LayoutNode | null {
  if (!node) return null;
  if (node.t === 'leaf') return node.id === id ? null : node;
  const first = removeLeaf(node.a, id),
    second = removeLeaf(node.b, id);
  if (!first) return second;
  if (!second) return first;
  return first === node.a && second === node.b ? node : { ...node, a: first, b: second };
}

/** Replaces leaf [target] with whatever [replace] returns for it. */
export function mapLeaf(node: LayoutNode, target: string, replace: (pane: LayoutNode) => LayoutNode): LayoutNode {
  if (node.t === 'leaf') return node.id === target ? replace(node) : node;
  return { ...node, a: mapLeaf(node.a, target, replace), b: mapLeaf(node.b, target, replace) };
}

export function swapLeaves(node: LayoutNode, first: string, second: string): LayoutNode {
  if (node.t === 'leaf') {
    if (node.id === first) return leaf(second);
    return node.id === second ? leaf(first) : node;
  }
  return { ...node, a: swapLeaves(node.a, first, second), b: swapLeaves(node.b, first, second) };
}

/** Sets the ratio of the split at [path] ('a'/'b' steps from the root, '' is the root). */
export function setRatioAt(node: LayoutNode, path: string, ratio: number): LayoutNode {
  if (node.t === 'leaf') return node;
  if (path === '') return { ...node, ratio };
  return path[0] === 'a'
    ? { ...node, a: setRatioAt(node.a, path.slice(1), ratio) }
    : { ...node, b: setRatioAt(node.b, path.slice(1), ratio) };
}

/** The tree without the leaves that [keep] refuses, or the same tree when it keeps them all. */
export function prune(node: LayoutNode | null, keep: (id: string) => boolean): LayoutNode | null {
  if (!node) return null;
  if (node.t === 'leaf') return keep(node.id) ? node : null;
  const first = prune(node.a, keep),
    second = prune(node.b, keep);
  if (!first) return second;
  if (!second) return first;
  return first === node.a && second === node.b ? node : { ...node, a: first, b: second };
}

/** Where in a pane the pointer is. Near an edge splits that pane that way; the middle replaces or swaps. */
export function zoneAt(fractionX: number, fractionY: number, allowSplit: boolean): Zone {
  if (!allowSplit) return 'center';
  const distances: [number, Zone][] = [
    [fractionX, 'left'],
    [1 - fractionX, 'right'],
    [fractionY, 'top'],
    [1 - fractionY, 'bottom'],
  ];
  const [distance, nearest] = distances.reduce((least, next) => (next[0] < least[0] ? next : least));
  return distance < 0.28 ? nearest : 'center';
}

export function previewStyle(zone: Zone): Record<string, string> {
  switch (zone) {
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
