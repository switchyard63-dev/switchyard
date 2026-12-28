export interface ModelOption {
  id: string;
  name: string;
  description: string | null;
}
export interface CatalogModel {
  provider: string;
  id: string;
  name: string;
  context?: number;
  output?: number;
  costIn?: number;
  costOut?: number;
  reasoning?: boolean;
  tools?: boolean;
  attachments?: boolean;
  released?: string;
}
export interface ArenaRow {
  name: string;
  org: string;
  rating: number;
  rank: number;
  votes: number;
}
export interface ArenaDto {
  /** 0 when the rankings could never be loaded. */
  fetchedAt: number;
  date: string;
  boards: Record<string, ArenaRow[]>;
  error?: string;
}
export interface CatalogDto {
  fetchedAt: number;
  models: CatalogModel[];
  stale: boolean;
  error?: string;
  arena: ArenaDto;
}
