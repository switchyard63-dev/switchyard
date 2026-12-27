import { Pipe, PipeTransform } from '@angular/core';

const two = (n: number) => String(n).padStart(2, '0');

/** A length of time in its two largest units: 42s, 5m 03s, 3h 04m, 2d 3h. */
export function duration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return s + 's';
  const m = Math.floor(s / 60);
  if (m < 60) return m + 'm ' + two(s % 60) + 's';
  const h = Math.floor(m / 60);
  if (h < 24) return h + 'h ' + two(m % 60) + 'm';
  return Math.floor(h / 24) + 'd ' + (h % 24) + 'h';
}

/** How long something that began at `since` has been going. The caller owns the clock, so the result can be pure. */
export function elapsed(since: number, now: number): string {
  return duration(now - since);
}

@Pipe({ name: 'duration' })
export class DurationPipe implements PipeTransform {
  readonly transform = duration;
}

@Pipe({ name: 'elapsed' })
export class ElapsedPipe implements PipeTransform {
  readonly transform = elapsed;
}
