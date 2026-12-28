import { TestBed } from '@angular/core/testing';
import { FakeBridge } from '../../../testing/fake-bridge';
import { Bridge } from '../backend/bridge';
import { Announcer } from './announcer';
import { ModelCatalog } from './model-catalog';
import { Notifications } from './notifications';

describe('The model catalogue', () => {
  let bridge: FakeBridge;
  let models: ModelCatalog;
  beforeEach(() => {
    bridge = new FakeBridge().answer('modelCatalog', { models: [] });
    TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: bridge }] });
    models = TestBed.inject(ModelCatalog);
  });

  it('is fetched once, however often it is asked for', async () => {
    const first = models.load();
    expect(models.loading()).toBe(true);
    await Promise.all([first, models.load()]);
    await models.load();
    expect(models.loading()).toBe(false);
    expect(models.catalog()).toEqual({ models: [] });
    expect(bridge.callsTo('modelCatalog')).toEqual([{ refresh: false }]);
  });

  it('is fetched again when the latest is asked for', async () => {
    await models.load();
    await models.load(true);
    expect(bridge.callsTo('modelCatalog')).toEqual([{ refresh: false }, { refresh: true }]);
  });

  it('says aloud what the plugin could not fetch, as only the Models tab shows it', async () => {
    const say = vi.spyOn(TestBed.inject(Announcer), 'say');
    bridge.answer('modelCatalog', { models: [], error: 'models.dev did not answer' });
    await models.load();
    expect(say.mock.calls).toEqual([['models.dev did not answer', 'alert']]);
  });

  it('can be asked for again after a failure, which is shown and costs nothing already here', async () => {
    bridge.refuse('modelCatalog', 'No connection');
    await models.load();
    expect([models.catalog(), models.loading()]).toEqual([null, false]);
    expect(TestBed.inject(Notifications).messages()).toMatchObject([{ kind: 'error', text: 'No connection' }]);
    bridge.answer('modelCatalog', { models: [] });
    await models.load();
    bridge.refuse('modelCatalog', 'No connection');
    await models.load(true);
    expect(models.catalog()).toEqual({ models: [] });
  });
});
