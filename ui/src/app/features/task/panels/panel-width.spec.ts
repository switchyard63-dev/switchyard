import { ComponentFixture, TestBed } from '@angular/core/testing';
import { getByRole, getByTitle } from '@testing-library/dom';
import { FakeBridge, settle } from '../../../../testing/fake-bridge';
import { aTask } from '../../../../testing/fixtures';
import { Bridge } from '../../../core/backend/bridge';
import { TaskView } from '../task-view';

const KEY = 'switchyard.panelW';

describe('The side panel width', () => {
  let fixture: ComponentFixture<TaskView>;
  let grip: HTMLElement;

  beforeEach(async () => {
    localStorage.setItem(KEY, '400');
    const bridge = new FakeBridge()
      .answer('getChanges', [])
      .answer('getComments', [])
      .answer('fileProgress', null)
      .answer('chatGet', null)
      .answer('chatOpen', null);
    TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: bridge }] });
    fixture = TestBed.createComponent(TaskView);
    fixture.componentRef.setInput('task', aTask());
    await settle(fixture);
    grip = getByTitle(fixture.nativeElement as HTMLElement, /Drag to resize the panel/);
    grip.setPointerCapture = () => {}; // jsdom has no pointer capture
    grip.releasePointerCapture = () => {};
  });

  const pointer = (type: string, clientX = 0) => grip.dispatchEvent(new PointerEvent(type, { clientX, pointerId: 1 }));
  const width = () => grip.closest('aside')!.style.width;

  it('follows the drag, and is saved once when it ends', async () => {
    pointer('pointerdown', 600);
    pointer('pointermove', 580);
    pointer('pointermove', 550);
    await settle(fixture);
    expect(width()).toBe('450px');
    expect(localStorage.getItem(KEY)).toBe('400');
    pointer('pointerup', 550);
    expect(localStorage.getItem(KEY)).toBe('450');
  });

  it('is saved when the drag is cut short', () => {
    pointer('pointerdown', 600);
    pointer('pointermove', 570);
    pointer('pointercancel');
    expect(localStorage.getItem(KEY)).toBe('430');
  });

  it('goes back to normal on a double click, and stays so', async () => {
    pointer('dblclick');
    await settle(fixture);
    expect(width()).toBe('392px');
    expect(localStorage.getItem(KEY)).toBe('392');
  });

  it('is a separator that the arrow keys move, and says how wide the panel is', async () => {
    const edge = getByRole(fixture.nativeElement as HTMLElement, 'separator', { name: 'Side panel width' });
    const press = async (key: string) => {
      edge.dispatchEvent(new KeyboardEvent('keydown', { key, cancelable: true }));
      await settle(fixture);
    };
    expect(edge.tabIndex).toBe(0);
    expect(edge.getAttribute('aria-valuenow')).toBe('400');
    await press('ArrowLeft');
    expect(width()).toBe('420px');
    expect(localStorage.getItem(KEY)).toBe('420');
    await press('ArrowRight');
    await press('ArrowRight');
    expect(edge.getAttribute('aria-valuenow')).toBe('380');
    await press('Home');
    expect(width()).toBe('300px');
    await press('ArrowRight');
    expect(edge.getAttribute('aria-valuenow')).toBe('300');
    await press('End');
    expect(edge.getAttribute('aria-valuenow')).toBe(edge.getAttribute('aria-valuemax'));
  });
});
