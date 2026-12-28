import {
  LayoutNode,
  leaf,
  leaves,
  mapLeaf,
  previewStyle,
  prune,
  removeLeaf,
  setRatioAt,
  swapLeaves,
  zoneAt,
} from './layout-node';

const split = (dir: 'h' | 'v', first: LayoutNode, second: LayoutNode, ratio = 0.5): LayoutNode => ({
  t: 'split',
  dir,
  ratio,
  a: first,
  b: second,
});

describe('the pane layout tree', () => {
  /** x on the left; y above z on the right. */
  const tree = split('h', leaf('x'), split('v', leaf('y'), leaf('z'), 0.3), 0.6);

  it('lists its Tasks from left to right and top to bottom', () => {
    expect(leaves(tree)).toEqual(['x', 'y', 'z']);
    expect(leaves(leaf('x'))).toEqual(['x']);
    expect(leaves(null)).toEqual([]);
  });

  describe('removing a pane', () => {
    it('gives its space to its neighbour and keeps the other splits as they were', () => {
      expect(removeLeaf(tree, 'y')).toEqual(split('h', leaf('x'), leaf('z'), 0.6));
      expect(removeLeaf(tree, 'x')).toEqual(split('v', leaf('y'), leaf('z'), 0.3));
    });
    it('leaves nothing after the last pane', () => {
      expect(removeLeaf(leaf('x'), 'x')).toBeNull();
      expect(removeLeaf(null, 'x')).toBeNull();
    });
    it('returns the same tree when the pane is not there', () => expect(removeLeaf(tree, 'nope')).toBe(tree));
  });

  it('replaces one pane, for example with a split', () => {
    expect(mapLeaf(tree, 'x', (pane) => split('v', pane, leaf('new')))).toEqual(
      split('h', split('v', leaf('x'), leaf('new')), split('v', leaf('y'), leaf('z'), 0.3), 0.6),
    );
    expect(mapLeaf(tree, 'nope', () => leaf('new'))).toEqual(tree);
  });

  it('swaps two panes at different depths without changing the shape', () => {
    expect(swapLeaves(tree, 'x', 'z')).toEqual(split('h', leaf('z'), split('v', leaf('y'), leaf('x'), 0.3), 0.6));
  });

  it('resizes only the split at the given path', () => {
    expect(setRatioAt(tree, '', 0.2)).toEqual({ ...tree, ratio: 0.2 });
    expect(setRatioAt(tree, 'b', 0.8)).toEqual(split('h', leaf('x'), split('v', leaf('y'), leaf('z'), 0.8), 0.6));
    expect(setRatioAt(tree, 'a', 0.8)).toEqual(tree);
  });

  it('drops every pane whose Task has gone', () => {
    expect(prune(tree, (id) => id !== 'x')).toEqual(split('v', leaf('y'), leaf('z'), 0.3));
    expect(prune(tree, (id) => id === 'z')).toEqual(leaf('z'));
    expect(prune(tree, () => false)).toBeNull();
    expect(prune(null, () => true)).toBeNull();
  });

  it('is the same tree when no Task has gone', () => expect(prune(tree, () => true)).toBe(tree));

  it('never changes the tree it was given', () => {
    const before = structuredClone(tree);
    removeLeaf(tree, 'y');
    mapLeaf(tree, 'x', () => leaf('q'));
    swapLeaves(tree, 'x', 'y');
    setRatioAt(tree, 'b', 0.9);
    prune(tree, (id) => id === 'y');
    expect(tree).toEqual(before);
  });
});

describe('dropping on a pane', () => {
  it.each([
    [0.1, 0.5, 'left'],
    [0.9, 0.5, 'right'],
    [0.5, 0.1, 'top'],
    [0.5, 0.9, 'bottom'],
    [0.5, 0.5, 'center'],
    [0.1, 0.05, 'top'],
  ] as const)('at %f, %f lands on the %s', (x, y, zone) => {
    expect(zoneAt(x, y, true)).toBe(zone);
  });

  it('only offers the centre when there is no room for another pane', () =>
    expect(zoneAt(0.01, 0.5, false)).toBe('center'));

  it('previews the half that will be used, or the whole pane', () => {
    expect(previewStyle('right')).toEqual({ left: '50%', top: '0', width: '50%', height: '100%' });
    expect(previewStyle('center')).toEqual({ left: '0', top: '0', width: '100%', height: '100%' });
  });
});
