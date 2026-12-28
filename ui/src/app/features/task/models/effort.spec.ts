import { ComponentFixture, TestBed } from '@angular/core/testing';
import { getByRole } from '@testing-library/dom';
import { FakeBridge, settle } from '../../../../testing/fake-bridge';
import { aChat, aTask } from '../../../../testing/fixtures';
import { Bridge } from '../../../core/backend/bridge';
import { Models } from './models';

describe('Effort in the Models tab', () => {
  let bridge: FakeBridge;
  let fixture: ComponentFixture<Models>;
  let agentHas: Record<string, string>;

  const efforts = ['Low', 'Medium', 'High', 'Max'].map((name) => ({
    id: name.toLowerCase(),
    name,
    description: null,
  }));

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
    agentHas = { t1: 'low', t2: 'low' };
    bridge = new FakeBridge()
      .answer('getSettings', { subagentModel: '' })
      .answer('modelCatalog', { fetchedAt: 0, models: [], stale: false, arena: { fetchedAt: 0, date: '', boards: {} } })
      .answer('chatGet', ({ taskId }) => aChat({ usage: { effortId: agentHas[taskId], efforts } }))
      .answer('chatSetEffort', ({ taskId, value }) => {
        agentHas[taskId] = value;
        return null;
      });
    TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: bridge }] });
    fixture = TestBed.createComponent(Models);
    fixture.componentRef.setInput('task', aTask());
    await wait(0);
  });
  afterEach(() => vi.useRealTimers());

  async function wait(ms: number): Promise<void> {
    vi.advanceTimersByTime(ms);
    await settle(fixture);
  }
  const radio = (name: string) => getByRole<HTMLInputElement>(fixture.nativeElement as HTMLElement, 'radio', { name });
  /** What the browser does for an arrow key: it moves the choice and says so. */
  async function choose(name: string): Promise<void> {
    radio(name).click();
    await wait(50);
  }

  it('is sent once, when the choice has stood for a moment', async () => {
    await choose('Medium');
    await choose('High');
    await choose('Max');
    expect(radio('Max').checked).toBe(true);
    expect(bridge.callsTo('chatSetEffort')).toEqual([]);
    await wait(1000);
    expect(bridge.callsTo('chatSetEffort')).toEqual([{ taskId: 't1', value: 'max' }]);
    expect(radio('Max').checked).toBe(true);
  });

  it('is not sent when the person comes back to what it was', async () => {
    await choose('Medium');
    await choose('Low');
    await wait(1000);
    expect(bridge.callsTo('chatSetEffort')).toEqual([]);
    expect(radio('Low').checked).toBe(true);
  });

  it('goes to the Task it was chosen for when another one is selected at once', async () => {
    await choose('High');
    fixture.componentRef.setInput('task', aTask({ id: 't2' }));
    await wait(0);
    expect(radio('Low').checked).toBe(true);
    await choose('Medium');
    await wait(1000);
    expect(bridge.callsTo('chatSetEffort')).toEqual([
      { taskId: 't1', value: 'high' },
      { taskId: 't2', value: 'medium' },
    ]);
  });

  it('is still sent when the tab is left at once', async () => {
    await choose('High');
    fixture.destroy();
    expect(bridge.callsTo('chatSetEffort')).toEqual([{ taskId: 't1', value: 'high' }]);
  });

  it('goes back to what the agent has when it refuses', async () => {
    bridge.refuse('chatSetEffort', 'Not now');
    await choose('High');
    await wait(1000);
    expect(radio('Low').checked).toBe(true);
    expect(radio('High').checked).toBe(false);
  });

  it('keeps a newer choice while an older one is still being sent', async () => {
    let answer: (value: null) => void = () => undefined;
    bridge.answer('chatSetEffort', () => new Promise<null>((done) => (answer = done)));
    await choose('Medium');
    await wait(1000);
    await choose('High');
    answer(null);
    await wait(0);
    expect(radio('High').checked).toBe(true);
    await wait(1000);
    expect(bridge.callsTo('chatSetEffort').map((call) => call.value)).toEqual(['medium', 'high']);
  });
});
