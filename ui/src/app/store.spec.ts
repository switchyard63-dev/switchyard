import { TestBed } from '@angular/core/testing';
import { FakeBridge } from '../testing/fake-bridge';
import { Bridge } from './bridge';
import { leaf } from './layouts';
import { Store } from './store';

describe('The saved pane layout', () => {
  const split = { t: 'split', dir: 'h', ratio: 0.5, a: leaf('t1'), b: leaf('t2') };
  const load = (saved: unknown) => {
    localStorage.setItem('switchyard.tree', JSON.stringify(saved));
    TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: new FakeBridge() }] });
    return TestBed.inject(Store).root();
  };

  it.each([
    ['one pane', leaf('t1')],
    ['a split', split],
  ])('comes back with %s', (_what, saved) => expect(load(saved)).toEqual(saved));

  it.each([
    ['nothing', null],
    ['text', 'leaf'],
    ['a pane with no Task', { t: 'leaf' }],
    ['a split with a side missing', { ...split, b: undefined }],
    ['a split in no known direction', { ...split, dir: 'x' }],
  ])('is ignored when it holds %s', (_what, saved) => expect(load(saved)).toBeNull());
});
