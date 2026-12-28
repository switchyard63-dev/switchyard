import { Pipe, PipeTransform } from '@angular/core';

const two = (value: number) => String(value).padStart(2, '0');

/** A length of time in its two largest units: 42s, 5m 03s, 3h 04m, 2d 3h. */
export function duration(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return seconds + 's';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return minutes + 'm ' + two(seconds % 60) + 's';
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours + 'h ' + two(minutes % 60) + 'm';
  return Math.floor(hours / 24) + 'd ' + (hours % 24) + 'h';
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
