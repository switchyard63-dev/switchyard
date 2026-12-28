import { FakeBridge } from './fake-bridge';
import { anAppState } from './fixtures';

describe('FakeBridge', () => {
  it('answers by payload and remembers what was asked', async () => {
    const bridge = new FakeBridge().answer('chatGet', (payload) => ({ sessionId: 's-' + payload.taskId }));
    expect(await bridge.call('chatGet', { taskId: 't2' })).toEqual({ sessionId: 's-t2' });
    expect(bridge.callsTo('chatGet')).toEqual([{ taskId: 't2' }]);
  });

  it('fails a refused request with the given message', async () => {
    await expect(
      new FakeBridge().refuse('chatSend', 'Agent has stopped').call('chatSend', { taskId: 't1', text: 'Hi' }),
    ).rejects.toThrow('Agent has stopped');
  });

  it('names the request a test forgot to answer', async () => {
    await expect(new FakeBridge().call('getChanges', { taskId: 't1' })).rejects.toThrow('no answer for "getChanges"');
  });

  it('pushes an event to everything listening for it', () => {
    const bridge = new FakeBridge(),
      heard: string[] = [];
    bridge.on('state', (state) => heard.push('first ' + state.ide));
    bridge.on('state', (state) => heard.push('second ' + state.ide));
    bridge.on('chat', () => heard.push('chat'));
    bridge.send('state', anAppState({ ide: 'Rider' }));
    expect(heard).toEqual(['first Rider', 'second Rider']);
  });
});
