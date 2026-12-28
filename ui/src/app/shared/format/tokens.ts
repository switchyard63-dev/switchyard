import { Pipe, PipeTransform } from '@angular/core';

/** A token count, short enough for a tile or a chip: 950, 12.3k, 200k, 1.5M. */
export function tokens(count: number): string {
  if (count >= 1_000_000) return (count / 1_000_000).toFixed(1) + 'M';
  if (count >= 1000) return (count / 1000).toFixed(count >= 100_000 ? 0 : 1) + 'k';
  return String(Math.round(count));
}

@Pipe({ name: 'tokens' })
export class TokensPipe implements PipeTransform {
  readonly transform = tokens;
}
