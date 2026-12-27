import { TestBed } from '@angular/core/testing';
import { PinStore, pinnedText } from './pin-store';

describe('Pinned answers', () => {
  const answer = (id: string, a = 'because') => ({
    id,
    anchorId: 'm1',
    anchorText: 'I changed the form',
    q: 'why?',
    a,
  });
  let store: PinStore;
  beforeEach(() => (store = TestBed.inject(PinStore)));

  it('are added to one chat only', () => {
    store.pin('a', answer('p1'));
    expect(store.pins()['a']).toEqual([{ ...answer('p1'), sent: false }]);
    expect(store.isPinned('a', 'p1')).toBe(true);
    expect(store.isPinned('b', 'p1')).toBe(false);
  });

  it('replace the earlier copy when pinned again, and are to be sent again', () => {
    store.pin('a', answer('p1'));
    store.markSent('a', store.unsent('a'));
    store.pin('a', answer('p1', 'the whole story'));
    expect(store.pins()['a']).toEqual([{ ...answer('p1', 'the whole story'), sent: false }]);
  });

  it('are removed one at a time, or all with their chat', () => {
    store.pin('a', answer('p1'));
    store.pin('a', answer('p2'));
    store.pin('b', answer('p3'));
    store.unpin('a', 'p1');
    expect(store.pins()['a']?.map((p) => p.id)).toEqual(['p2']);
    store.clear('a');
    expect(store.isPinned('a', 'p2')).toBe(false);
    expect(store.isPinned('b', 'p3')).toBe(true);
  });

  it('read as one block for the agent, grouped by the message they branch from', () => {
    const other = {
      ...answer('p3'),
      anchorId: 'm2',
      anchorText: 'All\n tests pass',
      q: ' which? ',
      a: 'x'.repeat(2000),
    };
    const text = pinnedText([answer('p1'), other, answer('p2', 'so')].map((p) => ({ ...p, sent: false })));
    expect(text).toBe(
      'Context from a side thread about your earlier message "I changed the form":\n' +
        'Q: why?\nA: because\nQ: why?\nA: so\n\n' +
        'Context from a side thread about your earlier message "All tests pass":\n' +
        `Q: which?\nA: ${'x'.repeat(1500)}`,
    );
    expect(pinnedText([])).toBe('');
  });
});
