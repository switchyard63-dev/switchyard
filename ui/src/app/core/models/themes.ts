/** The colour themes people can pick in Settings. A theme sets variables, in one block of styles.css for <html data-theme="id">, and no other rules; Classic is the defaults in :root. */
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

export function isTheme(value: unknown): value is ThemeId {
  return THEMES.some((theme) => theme.id === value);
}
