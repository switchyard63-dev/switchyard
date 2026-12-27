/** The colour themes people can pick in Settings. A theme is a block of CSS scoped to <html data-theme="id">; Classic is the base styles with no override. */
export type ThemeId = 'classic' | 'neon';

export interface ThemeInfo {
  id: ThemeId;
  name: string;
  tip: string;
  swatch: string[];
}

export const THEMES: readonly ThemeInfo[] = [
  {
    id: 'classic',
    name: 'Classic',
    tip: 'Neutral dark with white highlights. Quiet and plain.',
    swatch: ['#0a0a0a', '#171717', '#262626', '#e5e5e5', '#7fb592'],
  },
  {
    id: 'neon',
    name: 'Spectrum Neon',
    tip: 'Vivid colour on near-black. Every area has its own colour, and the selected one glows.',
    swatch: ['#3d8bff', '#ffb020', '#19e68c', '#b14dff', '#00e5ff'],
  },
];

export const DEFAULT_THEME: ThemeId = 'neon';
export const THEME_KEY = 'switchyard.theme';

export function isTheme(v: unknown): v is ThemeId {
  return THEMES.some((t) => t.id === v);
}
