import { TestBed } from '@angular/core/testing';
import { FakeBridge } from '../../../testing/fake-bridge';
import { Bridge } from '../backend/bridge';
import { Notifications } from './notifications';
import { UsageStore } from './usage-store';

describe('Recorded usage', () => {
  let bridge: FakeBridge;
  let usage: UsageStore;
  beforeEach(() => {
    bridge = new FakeBridge()
      .answer('projectStats', { t1: { totalTokens: 500 } })
      .answer('dailyStats', { '2026-12-27': { totalTokens: 200 } });
    TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: bridge }] });
    usage = TestBed.inject(UsageStore);
  });
  const load = () => Promise.all([usage.loadByTask(), usage.loadDaily()]);

  it('is empty until it is loaded, by Task and by day', async () => {
    expect([usage.byTask(), usage.daily()]).toEqual([{}, {}]);
    await load();
    expect(usage.byTask()).toEqual({ t1: { totalTokens: 500 } });
    expect(usage.daily()).toEqual({ '2026-12-27': { totalTokens: 200 } });
  });

  it('keeps the last figures when a refresh fails, and shows why', async () => {
    await load();
    bridge.refuse('projectStats', 'Busy').refuse('dailyStats', 'Busy');
    await load();
    expect(usage.byTask()).toEqual({ t1: { totalTokens: 500 } });
    expect(usage.daily()).toEqual({ '2026-12-27': { totalTokens: 200 } });
    expect(TestBed.inject(Notifications).messages()).toMatchObject([{ kind: 'error', text: 'Busy' }]);
  });
});
