import { Period, addUp, bucketsUpTo, dayKey, rangeText } from './periods';

describe('periods', () => {
  it.each<[Period, number, string, string]>([
    ['day', 30, '2026-11-28', '2026-12-27'],
    ['week', 12, '2026-10-05', '2026-12-21'],
    ['month', 12, '2026-01-01', '2026-12-01'],
    ['year', 5, '2022-01-01', '2026-01-01'],
  ])('ends with the %s that today is in, and there are %i', (period, count, first, last) => {
    const buckets = bucketsUpTo('2026-12-27', period);
    expect(buckets).toHaveLength(count);
    expect([buckets[0]!.key, buckets.at(-1)?.key]).toEqual([first, last]);
    expect(rangeText(period)).toBe(`last ${count} ${period}s`);
  });

  it('has each day once when the clocks change', () => {
    for (const today of ['2026-04-10', '2026-11-10'])
      expect(new Set(bucketsUpTo(today, 'day').map((bucket) => bucket.key)).size).toBe(30);
  });

  it('starts a week on Monday, so Sunday belongs to the week before', () => {
    const buckets = bucketsUpTo('2026-12-27', 'week');
    const totals = addUp(
      [
        ['2026-12-20', 1],
        ['2026-12-21', 10],
        ['2026-12-27', 100],
      ],
      buckets,
      'week',
    );
    expect(totals.slice(-2)).toEqual([1, 110]);
  });

  it('leaves out what is older than the first bucket', () => {
    const buckets = bucketsUpTo('2026-12-27', 'day');
    expect(
      addUp(
        [
          ['2026-11-27', 5],
          ['2026-11-28', 7],
        ],
        buckets,
        'day',
      ).reduce((first, second) => first + second),
    ).toBe(7);
  });

  it('writes a date the way the plugin does', () => expect(dayKey(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05'));
});
