import { TestBed } from '@angular/core/testing';
import { getByRole } from '@testing-library/dom';
import { FakeBridge, settle } from '../testing/fake-bridge';
import { aTask } from '../testing/fixtures';
import { Bridge } from './bridge';
import { TaskView } from './task-view';

describe('TaskView', () => {
  afterEach(() => vi.useRealTimers());

  it('leaves no timers running after a Task is opened and closed six times', async () => {
    // Repeating timers only: settle() needs the real setTimeout.
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const bridge = new FakeBridge()
      .answer('chatGet', { state: 'READY', sessionId: 's1', turnStartedAt: 0, error: null, items: [], commands: [] })
      .answer('getChanges', []).answer('listComments', []).answer('fileProgress', null);
    TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: bridge }] });
    const before = vi.getTimerCount();

    for (let i = 0; i < 6; i++) {
      const fixture = TestBed.createComponent(TaskView);
      fixture.componentRef.setInput('task', aTask());
      await settle(fixture);
      expect(getByRole(fixture.nativeElement, 'heading', { name: 'TB-1 Add login' })).toBeTruthy();
      expect(getByRole(fixture.nativeElement, 'button', { name: 'Send' })).toBeTruthy();
      expect(vi.getTimerCount()).toBeGreaterThan(before);
      fixture.destroy();
    }

    expect(vi.getTimerCount()).toBe(before);
  });
});
