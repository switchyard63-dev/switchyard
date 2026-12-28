import { CatalogDto } from '../../models/model-catalog';

export function sampleCatalog(): CatalogDto {
  return {
    fetchedAt: Date.now(),
    stale: false,
    arena: { fetchedAt: Date.now(), date: '2026-11-09', boards: BOARDS },
    models: MODELS,
  };
}

const BOARDS: NonNullable<CatalogDto['arena']>['boards'] = {
  overall: [
    { name: 'Claude Opus 4.1 (thinking)', org: 'Anthropic', rating: 1448, rank: 9, votes: 31000 },
    { name: 'Claude Sonnet 4.5', org: 'Anthropic', rating: 1438, rank: 14, votes: 22000 },
    { name: 'Claude Haiku 4.5', org: 'Anthropic', rating: 1405, rank: 31, votes: 12000 },
    { name: 'GPT-5 (high)', org: 'OpenAI', rating: 1460, rank: 5, votes: 40000 },
    { name: 'Gemini 2.5 Pro', org: 'Google', rating: 1455, rank: 7, votes: 90000 },
  ],
  coding: [
    { name: 'Claude Opus 4.1 (thinking)', org: 'Anthropic', rating: 1490, rank: 3, votes: 15000 },
    { name: 'Claude Sonnet 4.5', org: 'Anthropic', rating: 1485, rank: 5, votes: 11000 },
    { name: 'GPT-5 (high)', org: 'OpenAI', rating: 1470, rank: 8, votes: 18000 },
    { name: 'Gemini 2.5 Pro', org: 'Google', rating: 1440, rank: 15, votes: 30000 },
  ],
};

const MODELS: CatalogDto['models'] = [
  {
    provider: 'anthropic',
    id: 'claude-sonnet-4-5-20250929',
    name: 'Claude Sonnet 4.5',
    context: 200000,
    output: 64000,
    costIn: 3,
    costOut: 15,
    reasoning: true,
    tools: true,
    attachments: true,
    released: '2025-09-29',
  },
  {
    provider: 'anthropic',
    id: 'claude-opus-4-1-20250805',
    name: 'Claude Opus 4.1',
    context: 200000,
    output: 32000,
    costIn: 15,
    costOut: 75,
    reasoning: true,
    tools: true,
    attachments: true,
    released: '2025-08-05',
  },
  {
    provider: 'anthropic',
    id: 'claude-haiku-4-5-20251001',
    name: 'Claude Haiku 4.5',
    context: 200000,
    output: 64000,
    costIn: 1,
    costOut: 5,
    reasoning: true,
    tools: true,
    attachments: true,
    released: '2025-10-15',
  },
  {
    provider: 'openai',
    id: 'gpt-5',
    name: 'GPT-5',
    context: 400000,
    output: 128000,
    costIn: 1.25,
    costOut: 10,
    reasoning: true,
    tools: true,
    attachments: true,
    released: '2025-08-07',
  },
  {
    provider: 'google',
    id: 'gemini-2.5-pro',
    name: 'Gemini 2.5 Pro',
    context: 1048576,
    output: 65536,
    costIn: 1.25,
    costOut: 10,
    reasoning: true,
    tools: true,
    attachments: true,
    released: '2025-03-20',
  },
];
