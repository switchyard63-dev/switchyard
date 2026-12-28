import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DurationPipe, ElapsedPipe, duration, elapsed } from './duration';
import { FileSizePipe, fileSize } from './file-size';
import { MoneyPipe, money } from './money';
import { RelativeTimePipe, relativeTime } from './relative-time';
import { StatusColourPipe, statusColour } from './status-colour';
import { TokensPipe, tokens } from './tokens';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

describe('tokens', () => {
  it.each([
    [0, '0'],
    [999, '999'],
    [12.4, '12'],
    [1000, '1.0k'],
    [8192, '8.2k'],
    [64_000, '64.0k'],
    [100_000, '100k'],
    [241_400, '241k'],
    [1_000_000, '1.0M'],
    [1_540_000, '1.5M'],
  ])('writes %d as %s', (value, text) => expect(tokens(value)).toBe(text));
});

describe('money', () => {
  it.each([
    [0, undefined, '$0.000'],
    [0.0421, undefined, '$0.042'],
    [1, undefined, '$1.00'],
    [12.345, 'USD', '$12.35'],
    [2.5, 'EUR', 'EUR 2.50'],
    [2.5, null, '$2.50'],
  ])('writes %d in %s as %s', (value, currency, text) => expect(money(value, currency)).toBe(text));
});

describe('duration', () => {
  it.each([
    [-5 * SECOND, '0s'],
    [59 * SECOND, '59s'],
    [59.6 * SECOND, '1m 00s'],
    [5 * MINUTE + 3 * SECOND, '5m 03s'],
    [HOUR, '1h 00m'],
    [3 * HOUR + 4 * MINUTE, '3h 04m'],
    [DAY - MINUTE, '23h 59m'],
    [DAY, '1d 0h'],
    [2 * DAY + 3 * HOUR, '2d 3h'],
  ])('writes %d ms as %s', (ms, text) => expect(duration(ms)).toBe(text));

  it('measures from a start to the time it is given', () => {
    expect(elapsed(10 * MINUTE, 15 * MINUTE + 3 * SECOND)).toBe('5m 03s');
    expect(elapsed(10 * MINUTE, 9 * MINUTE)).toBe('0s');
  });
});

describe('relativeTime', () => {
  const now = 1_800_000_000_000;

  it.each([
    [-MINUTE, 'just now', 'now'],
    [20 * SECOND, 'just now', 'now'],
    [5 * MINUTE, '5m ago', '5m'],
    [HOUR, '1h ago', '1h'],
    [23 * HOUR, '23h ago', '23h'],
    [DAY, '1d ago', '1d'],
    [40 * DAY, '40d ago', '40d'],
  ])('writes %d ms ago as "%s", or "%s" in short', (age, long, short) => {
    expect(relativeTime(now - age, now)).toBe(long);
    expect(relativeTime(now - age, now, 'short')).toBe(short);
  });

  it('writes nothing for a time that is not known', () => expect(relativeTime(0, now)).toBe(''));
});

describe('fileSize', () => {
  it.each([
    [0, '0 B'],
    [1023, '1023 B'],
    [1024, '1 KB'],
    [2600, '3 KB'],
    [1_048_576, '1.0 MB'],
    [3_565_158, '3.4 MB'],
  ])('writes %d bytes as %s', (value, text) => expect(fileSize(value)).toBe(text));
});

describe('statusColour', () => {
  it('names the theme variable for each status', () => {
    expect(statusColour('WORKING')).toBe('var(--status-working)');
    expect(statusColour('READY')).toBe('var(--status-ready)');
  });
  it('treats a status it does not know as stopped', () => {
    expect(statusColour('PAUSED')).toBe('var(--status-stopped)');
  });
});

@Component({
  selector: 'sy-format-host',
  imports: [TokensPipe, MoneyPipe, DurationPipe, ElapsedPipe, RelativeTimePipe, FileSizePipe, StatusColourPipe],
  template: `{{ 8192 | tokens }}, {{ 2.5 | money: 'EUR' }}, {{ 63000 | duration }}, {{ 1000 | elapsed: 6000 }},
    {{ 1000 | relativeTime: 301000 }}, {{ 1000 | relativeTime: 301000 : 'short' }}, {{ 2048 | fileSize }},
    {{ 'DONE' | statusColour }}`,
})
class FormatHost {}

it('offers each format as a pipe', async () => {
  const fixture = TestBed.createComponent(FormatHost);
  await fixture.whenStable();
  const text = (fixture.nativeElement as HTMLElement).textContent.replace(/\s+/g, ' ').trim();
  expect(text).toBe('8.2k, EUR 2.50, 1m 03s, 5s, 5m ago, 5m, 2 KB, var(--status-done)');
});
