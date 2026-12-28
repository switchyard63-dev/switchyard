import { Component, inject, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { getByText } from '@testing-library/dom';
import { FakeBridge, settle } from '../../../../testing/fake-bridge';
import { runningApp } from '../../../../testing/running-app';
import { LayoutStore } from '../layout/layout-store';
import { Navigation } from '../layout/navigation';
import { aTask, anAppState } from '../../../../testing/fixtures';
import { leaf } from '../../models/layout-node';
import { DraggableTask } from './draggable-task';
import { TaskDrag } from './task-drag';

@Component({
  imports: [DraggableTask],
  template: `
    @if (shown()) {
      <div syDraggableTask="a" [attr.data-tab]="'a'"><button (click)="opened.push('a')">Task A</button></div>
    }
    <div syDraggableTask="b" [attr.data-tab]="'b'"><button (click)="opened.push('b')">Task B</button></div>
    <div class="body">
      @for (id of panes(); track id) {
        <div [attr.data-pane]="id">Pane {{ id }}</div>
      }
      Empty space
    </div>
  `,
})
class Host {
  readonly shown = signal(true);
  readonly panes = signal<string[]>([]);
  readonly opened: string[] = [];
  readonly drag = inject(TaskDrag);
}

describe('Dragging a Task', () => {
  let fixture: ComponentFixture<Host>;
  let page: HTMLElement;
  let layout: LayoutStore;
  let navigation: Navigation;
  let under: Element | null;
  /** Listeners on the window that have not been taken off, by event. */
  let listening: string[];

  beforeEach(async () => {
    listening = [];
    const add = window.addEventListener.bind(window);
    vi.spyOn(window, 'addEventListener').mockImplementation(
      (type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions) => {
        if (type.startsWith('pointer')) {
          listening.push(type);
          (options as AddEventListenerOptions).signal!.addEventListener('abort', () =>
            listening.splice(listening.indexOf(type), 1),
          );
        }
        add(type, listener, options);
      },
    );
    // jsdom lays nothing out, so a test says what is under the pointer and every pane is 100 by 100.
    document.elementFromPoint = () => under;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 100, 100));

    const bridge = new FakeBridge().answer(
      'getState',
      anAppState({
        activeWorkspaceId: 'w1',
        workspaces: [{ id: 'w1', name: 'Shop', repos: [] }],
        tasks: [aTask({ id: 'a' }), aTask({ id: 'b' })],
      }),
    );
    TestBed.configureTestingModule({ providers: runningApp(bridge) });
    layout = TestBed.inject(LayoutStore);
    navigation = TestBed.inject(Navigation);
    layout.open('a');
    layout.open('b');
    fixture = TestBed.createComponent(Host);
    page = fixture.nativeElement as HTMLElement;
    document.body.append(page);
    fixture.componentInstance.panes.set(['b']);
    await settle(fixture);
  });
  afterEach(() => {
    page.remove();
    vi.restoreAllMocks();
    Reflect.deleteProperty(document, 'elementFromPoint');
  });

  const at = (x: number, y: number, more: PointerEventInit = {}) => ({
    clientX: x,
    clientY: y,
    bubbles: true,
    ...more,
  });
  const press = (text: string, more?: PointerEventInit) =>
    getByText(page, text).dispatchEvent(new PointerEvent('pointerdown', at(0, 0, more)));
  function moveOver(text: string, x = 50, y = 50): void {
    under = getByText(page, text);
    window.dispatchEvent(new PointerEvent('pointermove', at(x, y)));
  }
  const release = () => window.dispatchEvent(new PointerEvent('pointerup'));
  const drag = () => fixture.componentInstance.drag;
  const styled = () => document.body.classList.contains('dragging-any');
  function expectNothingLeft(): void {
    expect(listening).toEqual([]);
    expect(styled()).toBe(false);
    expect([drag().taskId(), drag().dropHint(), drag().overTab()]).toEqual([null, null, null]);
  }

  it('shows where it would land, and drops it there', async () => {
    press('Task A');
    moveOver('Pane b', 90, 50);
    expect([drag().taskId(), drag().pointer(), drag().dropHint()]).toEqual([
      'a',
      { x: 90, y: 50 },
      { leaf: 'b', zone: 'right' },
    ]);
    expect(styled()).toBe(true);
    release();
    expect(layout.tree()).toEqual({ t: 'split', dir: 'h', ratio: 0.5, a: leaf('b'), b: leaf('a') });
    await settle(fixture);
    expect(navigation.page()).toBe('task');
    expectNothingLeft();
  });

  it('over another tab moves its own tab there', () => {
    press('Task B');
    moveOver('Task A');
    expect(drag().overTab()).toBe('a');
    release();
    expect(layout.openTabs()).toEqual(['b', 'a']);
    expect(navigation.page()).toBe('board');
    expectNothingLeft();
  });

  it('over its own pane, or over nothing that takes it, does nothing', () => {
    press('Task B');
    moveOver('Pane b', 90, 50);
    expect(drag().dropHint()).toBeNull();
    moveOver('Empty space');
    expect(drag().dropHint()).toBeNull();
    release();
    expect(layout.tree()).toEqual(leaf('b'));
    expectNothingLeft();
  });

  it('over the empty board opens it', () => {
    layout.closePane('b');
    press('Task A');
    moveOver('Empty space');
    expect(drag().dropHint()).toEqual({ leaf: null, zone: 'center' });
    release();
    expect(layout.tree()).toEqual(leaf('a'));
  });

  it('only starts after a few pixels, so a click still opens it', () => {
    press('Task A');
    moveOver('Pane b', 3, 3);
    expect(drag().taskId()).toBeNull();
    release();
    getByText(page, 'Task A').click();
    expect(fixture.componentInstance.opened).toEqual(['a']);
    expectNothingLeft();
  });

  it('swallows the click that ends it, and no later one', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    press('Task A');
    moveOver('Task A');
    release();
    getByText(page, 'Task A').click();
    expect(fixture.componentInstance.opened).toEqual([]);
    vi.setSystemTime(Date.now() + 200);
    getByText(page, 'Task A').click();
    expect(fixture.componentInstance.opened).toEqual(['a']);
    vi.useRealTimers();
  });

  it('ignores the other mouse buttons', () => {
    press('Task A', { button: 1 });
    expect(listening).toEqual([]);
  });

  it('leaves nothing behind when it is cancelled', () => {
    press('Task A');
    moveOver('Pane b', 90, 50);
    expect(listening).toHaveLength(3);
    window.dispatchEvent(new PointerEvent('pointercancel'));
    expectNothingLeft();
    release();
    expect(layout.tree()).toEqual(leaf('b'));
  });

  it('leaves nothing behind when what is dragged goes away', async () => {
    press('Task A');
    moveOver('Pane b', 90, 50);
    fixture.componentInstance.shown.set(false);
    await settle(fixture);
    expectNothingLeft();
    release();
    expect(layout.tree()).toEqual(leaf('b'));
  });

  it('goes on when another Task that could be dragged goes away', async () => {
    press('Task B');
    moveOver('Task A');
    fixture.componentInstance.shown.set(false);
    await settle(fixture);
    expect(drag().taskId()).toBe('b');
    expect(styled()).toBe(true);
    window.dispatchEvent(new PointerEvent('pointercancel'));
    expectNothingLeft();
  });
});
