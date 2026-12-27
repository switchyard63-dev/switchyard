import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FakeBridge, settle } from '../../../testing/fake-bridge';
import { aTask, anAppState } from '../../../testing/fixtures';
import { Bridge } from '../../core/backend/bridge';
import { LayoutStore } from '../../core/state/layout-store';
import { leaf } from '../../core/models/layout-node';
import { PaneTree } from './pane-tree';

const KEY = 'switchyard.tree';
const saved = () => (JSON.parse(localStorage.getItem(KEY)!) as { ratio: number }).ratio;

describe('The divider between two panes', () => {
  let fixture: ComponentFixture<PaneTree>;
  let page: HTMLElement;

  beforeEach(async () => {
    localStorage.setItem(KEY, JSON.stringify({ t: 'split', dir: 'h', ratio: 0.5, a: leaf('a'), b: leaf('b') }));
    const bridge = new FakeBridge().answer('getState', anAppState({ tasks: [aTask({ id: 'a' }), aTask({ id: 'b' })] }));
    TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: bridge }] });
    fixture = TestBed.createComponent(PaneTree);
    page = fixture.nativeElement as HTMLElement;
    await show();
    // jsdom has neither layout nor pointer capture.
    page.querySelector<HTMLElement>('.tsplit')!.getBoundingClientRect = () => new DOMRect(0, 0, 1000, 500);
    divider().setPointerCapture = () => {};
  });

  async function show(): Promise<void> {
    fixture.componentRef.setInput('node', TestBed.inject(LayoutStore).tree());
    await settle(fixture);
  }
  const divider = () => page.querySelector<HTMLElement>('.tdiv')!;
  const pointer = (type: string, clientX = 0) => divider().dispatchEvent(new PointerEvent(type, { clientX }));
  const share = () => Number(page.querySelector<HTMLElement>('.tchild')!.style.flexGrow);

  it('follows the drag, and is saved once when it ends', async () => {
    pointer('pointerdown', 500);
    pointer('pointermove', 400);
    pointer('pointermove', 300);
    await settle(fixture);
    expect(share()).toBe(0.3);
    expect(saved()).toBe(0.5);
    pointer('pointerup', 300);
    expect(saved()).toBe(0.3);
    await show();
    expect(share()).toBe(0.3);
  });

  it('is saved when the drag is cut short, and then stays put', async () => {
    pointer('pointerdown', 500);
    pointer('pointermove', 700);
    pointer('pointercancel');
    expect(saved()).toBe(0.7);
    await show();
    pointer('pointermove', 200);
    await settle(fixture);
    expect(share()).toBe(0.7);
  });

  it('leaves room for both panes', () => {
    pointer('pointerdown', 500);
    pointer('pointermove', 10);
    pointer('pointerup');
    expect(saved()).toBe(0.15);
  });

  it('forgets a drag whose split has gone', async () => {
    const tree = TestBed.inject(LayoutStore).tree();
    pointer('pointerdown', 500);
    pointer('pointermove', 300);
    fixture.componentRef.setInput('node', leaf('a'));
    await settle(fixture);
    fixture.componentRef.setInput('node', tree);
    await settle(fixture);
    expect(share()).toBe(0.5);
    pointer('pointermove', 200);
    await settle(fixture);
    expect(share()).toBe(0.5);
  });
});
