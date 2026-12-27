import { Pipe, PipeTransform } from '@angular/core';

/** A token count, short enough for a tile or a chip: 950, 12.3k, 200k, 1.5M. */
export function tokens(n: number): string {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + 'M';
  if (n >= 1000) return (n / 1000).toFixed(n >= 100_000 ? 0 : 1) + 'k';
  return String(Math.round(n));
}

@Pipe({ name: 'tokens' })
export class TokensPipe implements PipeTransform {
  readonly transform = tokens;
}
