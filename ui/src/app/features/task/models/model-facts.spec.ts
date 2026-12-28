import { ArenaRow, CatalogDto, CatalogModel, ModelOption } from '../../../core/models/model-catalog';
import { ModelOrder, modelFacts, sortModels } from './model-facts';

const offered = (id: string, name = id): ModelOption => ({ id, name, description: null });
const listed = (id: string, over: Partial<CatalogModel> = {}): CatalogModel => ({
  provider: 'anthropic',
  id,
  name: id,
  ...over,
});
const ranked = (name: string, rank: number, rating = 1000): ArenaRow => ({ name, org: '', rank, rating, votes: 5 });
const catalog = (models: CatalogModel[], overall: ArenaRow[] = [], coding: ArenaRow[] = []): CatalogDto => ({
  fetchedAt: 1,
  stale: false,
  models,
  arena: { fetchedAt: 1, date: '', boards: { overall, coding } },
});
const specs = (model: ModelOption, models: CatalogModel[]) => modelFacts([model], catalog(models))[0]!.specs?.id;

describe('the specs of a model', () => {
  it.each([
    ['its id with a provider and a date', offered('anthropic/claude-opus-4-1-20250805'), 'claude-opus-4.1'],
    ['its name with a note in brackets', offered('x1', 'Claude Opus 4.1 (thinking)'), 'claude-opus-4.1'],
    ['its name without the brand', offered('x1', 'Opus 4.1'), 'claude-opus-4.1'],
    ['the closest longer name', offered('x1', 'Claude Opus 4'), 'claude-opus-4.1'],
  ])('are found by %s', (_, model, id) =>
    expect(specs(model, [listed('claude-opus-4.1-preview'), listed('claude-opus-4.1')])).toBe(id),
  );

  it('are those of the newest model for a bare family name', () => {
    const models = [
      listed('claude-haiku-3', { released: '2024-03' }),
      listed('claude-haiku-4', { released: '2025-10' }),
      listed('claude-haiku-9', { released: '2026-10', provider: 'other' }),
    ];
    expect(specs(offered('haiku'), models)).toBe('claude-haiku-4');
  });

  it('are left out rather than guessed', () => {
    expect(specs(offered('gpt'), [listed('gpt-5-mini')])).toBeUndefined();
    expect(modelFacts([offered('gpt')], null)).toEqual([{ model: offered('gpt'), specs: null, ranks: [] }]);
  });
});

describe('the ranks of a model', () => {
  it('are the best of its variants on each board, scored by how many models it beats', () => {
    const board = [
      ranked('Swift 5', 3),
      ranked('Swift 5 (high)', 2),
      ...[1, 4, 5].map((rank) => ranked('Other ' + rank, rank)),
    ];
    const { ranks } = modelFacts([offered('swift-5')], catalog([], board, [ranked('Else', 1)]))[0]!;
    expect(ranks.map((rank) => [rank.board, rank.row.rank, rank.score])).toEqual([['overall', 2, 75]]);
    expect(ranks[0]?.tip).toMatch(/^Swift 5 \(high\): rank 2 of 5 on the Arena overall board/);
  });

  it('are also found under the name the catalogue has for it', () => {
    const models = catalog([listed('swift-five-0', { name: 'Swift Five' })], [ranked('Swift Five', 1)]);
    expect(modelFacts([offered('swift-five-0')], models)[0]!.ranks).toHaveLength(1);
  });
});

describe('sorting', () => {
  const models = modelFacts(
    ['alpha', 'bravo', 'charlie', 'delta'].map((id) => offered(id)),
    catalog(
      [
        listed('alpha', { costIn: 3, costOut: 15, context: 200 }),
        listed('bravo', { costIn: 0, costOut: 1 }),
        listed('delta', { costIn: 3, costOut: 15, context: 1000 }),
      ],
      [ranked('alpha', 2, 1200), ranked('charlie', 1, 1300)],
      [ranked('delta', 1, 1400)],
    ),
  );

  it.each<[ModelOrder, string[]]>([
    ['agent', ['alpha', 'bravo', 'charlie', 'delta']],
    ['best', ['charlie', 'alpha', 'bravo', 'delta']],
    ['coding', ['delta', 'alpha', 'bravo', 'charlie']],
    ['cheap', ['bravo', 'alpha', 'delta', 'charlie']],
    ['ctx', ['delta', 'alpha', 'bravo', 'charlie']],
  ])('by %s puts models without the figure last, in their own order', (order, ids) =>
    expect(sortModels(models, order).map((facts) => facts.model.id)).toEqual(ids),
  );
});
