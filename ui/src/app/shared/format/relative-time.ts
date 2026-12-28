import { Pipe, PipeTransform } from '@angular/core';

/**
 * How long ago `at` was: just now, 5m ago, 3h ago, 2d ago. The caller owns the clock, so the result can be pure.
 * `short` drops the words, for the narrow Task list. A time of 0 means "not known" and gives nothing.
 */
export function relativeTime(at: number, now: number, style: 'long' | 'short' = 'long'): string {
  if (!at) return '';
  const minutes = Math.max(0, Math.round((now - at) / 60_000));
  if (minutes < 1) return style === 'short' ? 'now' : 'just now';
  const age =
    minutes < 60 ? minutes + 'm' : minutes < 1440 ? Math.round(minutes / 60) + 'h' : Math.round(minutes / 1440) + 'd';
  return style === 'short' ? age : age + ' ago';
}

@Pipe({ name: 'relativeTime' })
export class RelativeTimePipe implements PipeTransform {
  readonly transform = relativeTime;
}
