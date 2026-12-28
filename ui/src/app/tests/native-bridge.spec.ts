import type { MockInstance } from 'vitest';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { getAllByText, getByRole, queryByRole, queryByText } from '@testing-library/dom';
import { anAppState, aTask } from '../../testing/fixtures';
import { App } from '../app';
import { Bridge } from '../core/backend/bridge';
import { bridgeProvider } from '../core/backend/bridge.provider';

// The whole app over the real bridge, with this file playing the plugin's side of it as WebHost.kt does.
describe('Reaching the IDE', () => {
  let fixture: ComponentFixture<App>;
  let page: HTMLElement;
  const state = anAppState({
    workspaces: [{ id: 'w1', name: 'Shop', repos: [] }],
    tasks: [aTask({ title: 'Real work' })],
  });

  beforeEach(() => {
    vi.useFakeTimers();
    delete window.switchyardNative;
    TestBed.configureTestingModule({ providers: [bridgeProvider] });
  });
  afterEach(() => {
    vi.useRealTimers();
    delete window.switchyardNative;
  });

  /** Connects the way WebHost.kt does, and returns the type of every request the UI then sends. */
  function connect(): string[] {
    const asked: string[] = [];
    window.switchyardNative = {
      post: (text) => {
        const { id, type } = JSON.parse(text) as { id: number; type: string };
        asked.push(type);
        window.__switchyardReceive!(
          type === 'getState' ? { id, ok: true, result: state } : { id, ok: false, error: 'No' },
        );
      },
    };
    window.__switchyardReady?.();
    return asked;
  }

  async function show(): Promise<void> {
    fixture = TestBed.createComponent(App);
    page = fixture.nativeElement as HTMLElement;
    await pass(0);
  }

  async function pass(ms: number): Promise<void> {
    await vi.advanceTimersByTimeAsync(ms);
    await vi.advanceTimersByTimeAsync(50); // change detection runs on a timer too
  }

  it('says it cannot reach the IDE after 10 seconds, and shows no Tasks', async () => {
    await show();
    await pass(9_000);
    expect(queryByText(page, /Can't reach the IDE/)).toBeNull();
    await pass(1_000);
    expect(queryByText(page, /Add login/)).toBeNull();
    expect(getByRole(page, 'heading', { name: "Can't reach the IDE" })).toBeTruthy();
    expect(getByRole(page, 'button', { name: 'Retry' })).toBeTruthy();
    expect(queryByRole(page, 'button', { name: 'New task' })).toBeNull();
  });

  it('loads the real state when the IDE connects late, without a Retry', async () => {
    await show();
    await pass(60_000);
    connect();
    await pass(0);
    expect(queryByText(page, /Can't reach the IDE/)).toBeNull();
    expect(getAllByText(page, /Real work/).length).toBeGreaterThan(0);
  });

  it('stays connected once the IDE has answered', async () => {
    await show();
    await pass(2_000);
    connect();
    await pass(60_000);
    expect(queryByText(page, /Can't reach the IDE/)).toBeNull();
    expect(getAllByText(page, /Real work/).length).toBeGreaterThan(0);
  });

  it('uses a connection that was there before the app started', async () => {
    connect();
    await show();
    expect(getAllByText(page, /Real work/).length).toBeGreaterThan(0);
  });

  it('does not act late on something asked for while there was no IDE', async () => {
    await show();
    const asking = expect(TestBed.inject(Bridge).call('ghostOpen', { agent: 'copilot' })).rejects.toThrow(
      "Can't reach the IDE",
    );
    await pass(10_000);
    await asking;
    const asked = connect();
    await pass(0);
    expect(asked).toEqual(['getState']);
  });

  describe('given a message', () => {
    let bridge: Bridge;
    let sent: { id: number; type: string }[];
    let warn: MockInstance<typeof console.warn>;
    const receive = (message: unknown) => window.__switchyardReceive!(message);

    beforeEach(() => {
      warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      sent = [];
      window.switchyardNative = { post: (text) => sent.push(JSON.parse(text) as { id: number; type: string }) };
      bridge = TestBed.inject(Bridge);
    });
    afterEach(() => warn.mockRestore());

    it.each([
      ['nothing', null],
      ['text', 'state'],
      ['an unknown event', { event: 'statee', payload: {} }],
      ['an event named like a built-in', { event: 'toString', payload: {} }],
      ['an event with no payload', { event: 'state' }],
      ['a reply with no id', { ok: true, result: {} }],
      ['a reply nobody asked for', { id: 99, ok: true, result: {} }],
    ])('logs and drops %s', (_what, message) => {
      const heard = vi.fn();
      bridge.on('state', heard);
      expect(() => receive(message)).not.toThrow();
      expect(heard).not.toHaveBeenCalled();
      expect(warn).toHaveBeenCalledOnce();
    });

    it('never logs what the message held', () => {
      receive({ event: 'chatt', payload: { text: 'my password' } });
      expect(JSON.stringify(warn.mock.calls)).not.toContain('my password');
    });

    it('passes on the events the plugin sends, and stops when asked', () => {
      const heard = vi.fn();
      const stop = bridge.on('state', heard);
      receive({ event: 'state', payload: state });
      receive({ event: 'reviewProgress', payload: { taskId: 't1' } });
      stop();
      receive({ event: 'state', payload: state });
      expect(heard.mock.calls).toEqual([[state]]);
      expect(warn).not.toHaveBeenCalled();
    });

    it('gives each reply to the request with its id', async () => {
      const first = bridge.call('attachmentData', { taskId: 't1', name: 'a.png' }),
        second = bridge.call('attachmentData', { taskId: 't1', name: 'b.png' });
      receive({ id: sent[1]!.id, ok: true, result: 'B' });
      receive({ id: sent[0]!.id, ok: false, error: 'Gone' });
      await expect(first).rejects.toThrow('Gone');
      await expect(second).resolves.toBe('B');
    });

    it('gives up on a quick read after 30 seconds, counted from when it was sent', async () => {
      const failed = vi.fn();
      bridge.call('getState', {}).catch((error: Error) => void failed(error.message));
      await vi.advanceTimersByTimeAsync(29_999);
      expect(failed).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(failed).toHaveBeenCalledExactlyOnceWith('The IDE did not answer within 30 seconds');
    });

    it('leaves no timer behind once a quick read is answered', async () => {
      const before = vi.getTimerCount();
      const asked = bridge.call('getState', {});
      expect(vi.getTimerCount()).toBe(before + 1);
      receive({ id: sent[0]!.id, ok: true, result: state });
      await asked;
      expect(vi.getTimerCount()).toBe(before);
    });

    it.each<[string, () => Promise<unknown>]>([
      ['a folder picker', () => bridge.call('pickFolder', {})],
      ['a git operation', () => bridge.call('reviewPush', { taskId: 't1' })],
      ['a read that runs git', () => bridge.call('getChanges', { taskId: 't1' })],
      ['an agent command', () => bridge.call('chatOpen', { taskId: 't1' })],
    ])('waits as long as it takes for %s', async (_what, ask) => {
      const asked = ask();
      await vi.advanceTimersByTimeAsync(60 * 60_000);
      receive({ id: sent[0]!.id, ok: true, result: null });
      await expect(asked).resolves.toBeNull();
    });

    it('fails the request, rather than leaving it waiting, when its reply is malformed', async () => {
      const asked = bridge.call('chatCancel', { taskId: 't1' });
      receive({ id: sent[0]!.id, result: null });
      await expect(asked).rejects.toThrow('Request failed');
      expect(warn).toHaveBeenCalledOnce();
    });
  });
});
