import { ArenaRow, CatalogDto, CatalogModel, ModelOption } from '../../../core/models/model-catalog';

/** Where a model stands on one board of the Arena. */
export interface ModelRank {
  board: 'overall' | 'coding';
  label: string;
  row: ArenaRow;
  /** How many percent of the ranked models it beats. */
  score: number;
  tip: string;
}

/** A model the agent offers, with what is known about it online. */
export interface ModelFacts {
  model: ModelOption;
  specs: CatalogModel | null;
  ranks: ModelRank[];
}

const FAMILIES = ['sonnet', 'opus', 'haiku', 'fable', 'mythos'];
const BOARDS = [
  { board: 'overall', label: 'Arena' },
  { board: 'coding', label: 'Coding' },
] as const;
/** Names that differ in length by this or more are not the same model. */
const TOO_FAR = 99;
/** A shorter name that begins another one says too little, as in "gpt" and "gpt-5-mini". */
const SHORTEST_PREFIX = 8;

/** Without the provider, spaces, date stamps and notes in brackets, which every source writes differently. */
const tidy = (name: string): string =>
  (name.split('/').pop() ?? name)
    .replace(/\[.*?\]|\(.*?\)/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .replace(/(20\d{6}|latest)$/, '');

/** Keys a model can be matched by, from its id and its name. */
function keysOf(id: string, name: string): string[] {
  const keys = [tidy(id), tidy(name)].filter((key) => key.length > 2);
  // Claude reports "Sonnet 5.5" where the catalogue says "Claude Sonnet 5.5".
  const withBrand = keys
    .filter((key) => FAMILIES.some((family) => key.startsWith(family) && key.length > family.length))
    .map((key) => 'claude' + key);
  return [...new Set([...keys, ...withBrand])];
}

function distance(wanted: string, candidate: string): number {
  if (wanted === candidate) return 0;
  const isPrefix = wanted.startsWith(candidate) || candidate.startsWith(wanted);
  return isPrefix && Math.min(wanted.length, candidate.length) >= SHORTEST_PREFIX
    ? Math.abs(wanted.length - candidate.length)
    : TOO_FAR;
}

interface Entry {
  keys: string[];
  model: CatalogModel;
}

/** The exact match, or else the closest prefix (so "sonnet 4" does not claim "sonnet 4.5"). */
function specsOf(keys: string[], catalogue: readonly Entry[]): CatalogModel | null {
  let best: CatalogModel | null = null;
  let gap = TOO_FAR;
  for (const entry of catalogue)
    for (const wanted of keys)
      for (const candidate of entry.keys) {
        const difference = distance(wanted, candidate);
        if (difference < gap) [gap, best] = [difference, entry.model];
      }
  if (best) return best;
  // A bare family name ("sonnet", "haiku") means the newest model of that family.
  const family = FAMILIES.find((family) => keys.some((key) => key === family || key === 'claude' + family));
  if (!family) return null;
  const released = (entry: Entry) => entry.model.released ?? '';
  const [newest] = catalogue
    .filter((entry) => entry.model.provider === 'anthropic' && entry.keys.some((key) => key.includes(family)))
    .sort((first, second) => released(second).localeCompare(released(first)));
  return newest?.model ?? null;
}

/** A board by model key. A model listed several times (variants such as "(High)") keeps its best rank. */
function indexBoard(rows: readonly ArenaRow[]): Map<string, ArenaRow> {
  const index = new Map<string, ArenaRow>();
  for (const row of rows) {
    const key = tidy(row.name);
    const known = index.get(key);
    if (key.length > 2 && (!known || row.rank < known.rank)) index.set(key, row);
  }
  return index;
}

function rankOn(board: (typeof BOARDS)[number], row: ArenaRow, listed: number): ModelRank {
  const total = Math.max(listed, row.rank, 2);
  const score = Math.max(0, Math.min(100, Math.round(((total - row.rank) / (total - 1)) * 100)));
  return {
    ...board,
    row,
    score,
    tip: `${row.name}: rank ${row.rank} of ${total} on the Arena ${board.board} board, rating ${Math.round(row.rating)}, ${row.votes.toLocaleString()} votes. Score ${score} out of 100: it beats about ${score}% of the models on this board.`,
  };
}

/** Looks each model up once, in the catalogue and on the boards. */
export function modelFacts(models: readonly ModelOption[], catalog: CatalogDto | null): ModelFacts[] {
  const catalogue = (catalog?.models ?? []).map((model) => ({ keys: keysOf(model.id, model.name), model }));
  const boards = BOARDS.map((board) => {
    const rows: ArenaRow[] = catalog?.arena.boards[board.board] ?? [];
    return { board, listed: rows.length, index: indexBoard(rows) };
  });
  return models.map((model) => {
    const own = keysOf(model.id, model.name);
    const specs = specsOf(own, catalogue);
    // The catalogue's name may be the one the board uses.
    const keys = specs ? [...own, ...keysOf(specs.id, specs.name)] : own;
    const ranks = boards.flatMap(({ board, listed, index }) => {
      const key = keys.find((key) => index.has(key));
      return key ? [rankOn(board, index.get(key)!, listed)] : [];
    });
    return { model, specs, ranks };
  });
}

export type ModelOrder = 'agent' | 'best' | 'coding' | 'cheap' | 'ctx';

/** What to sort by, lowest first, or null for a model without that figure. */
function sortKey({ specs, ranks }: ModelFacts, order: Exclude<ModelOrder, 'agent'>): number | null {
  if (order === 'cheap') return specs?.costIn === undefined ? null : specs.costIn + (specs.costOut ?? 0);
  if (order === 'ctx') return specs?.context ? -specs.context : null;
  const rank = ranks.find((rank) => rank.board === (order === 'best' ? 'overall' : 'coding'));
  return rank ? -rank.row.rating : null;
}

/** Models without the figure go last. Those that are equal keep the agent's own order. */
export function sortModels(models: readonly ModelFacts[], order: ModelOrder): readonly ModelFacts[] {
  if (order === 'agent') return models;
  const keyed = models.map((facts) => ({ facts, key: sortKey(facts, order) ?? Infinity }));
  return keyed
    .sort((first, second) => (first.key === second.key ? 0 : first.key - second.key))
    .map(({ facts }) => facts);
}
