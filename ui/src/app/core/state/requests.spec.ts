import { TestBed } from '@angular/core/testing';
import { FakeBridge } from '../../../testing/fake-bridge';
import { Bridge } from '../backend/bridge';
import { Notifications } from './notifications';
import { Requests } from './requests';

describe('A request that is repeated', () => {
  let bridge: FakeBridge;
  let requests: Requests;
  let notifications: Notifications;
  beforeEach(() => {
    bridge = new FakeBridge().refuse('agentDocs', 'The worktree is locked');
    TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: bridge }] });
    requests = TestBed.inject(Requests);
    notifications = TestBed.inject(Notifications);
  });

  /** How many errors are shown by [ask]. */
  async function errors(ask: () => Promise<unknown>): Promise<number> {
    const before = notifications.messages().at(-1)?.id ?? 0;
    await ask();
    return (notifications.messages().at(-1)?.id ?? 0) - before;
  }

  it('shows its error once while it keeps failing, and again after it has worked', async () => {
    const repeated = requests.repeating();
    const ask = () => repeated.run('agentDocs', { taskId: 't1' });
    expect([await errors(ask), await errors(ask), await errors(ask)]).toEqual([1, 0, 0]);
    bridge.answer('agentDocs', []);
    expect(await ask()).toEqual([]);
    bridge.refuse('agentDocs', 'The worktree is locked');
    expect([await errors(ask), await errors(ask)]).toEqual([1, 0]);
  });

  it('shows the error of another Task as well', async () => {
    const repeated = requests.repeating();
    await repeated.run('agentDocs', { taskId: 't1' });
    expect(await errors(() => repeated.run('agentDocs', { taskId: 't2' }))).toBe(1);
  });

  it('shows every error of what the user asks for', async () => {
    const ask = () => requests.run('agentDocs', { taskId: 't1' });
    expect([await errors(ask), await errors(ask)]).toEqual([1, 1]);
  });
});
