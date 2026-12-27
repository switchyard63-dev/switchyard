import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** How many elements break each axe rule on one screen. */
export type Counts = Record<string, number>;

const file = join(__dirname, 'axe-baseline.json');

/** The violations that were there when the scan was added, by "theme / screen". A screen with none is not listed. */
export const readBaseline = (): Record<string, Counts> =>
  JSON.parse(readFileSync(file, 'utf8')) as Record<string, Counts>;

/** What is worse now than the baseline allows. */
export const increases = (known: Counts, found: Counts): Counts =>
  Object.fromEntries(Object.entries(found).filter(([rule, count]) => count > (known[rule] ?? 0)));

/** What the baseline still allows although it has been fixed, with the count to lower it to. */
export const decreases = (known: Counts, found: Counts): Counts =>
  Object.fromEntries(
    Object.keys(known)
      .filter((rule) => (found[rule] ?? 0) < known[rule])
      .map((rule) => [rule, found[rule] ?? 0]),
  );

/** Lowers one screen's counts to what was found. The caller has checked that none of them went up. */
export function shrinkBaseline(screen: string, found: Counts): void {
  const baseline = readBaseline();
  if (Object.keys(found).length) baseline[screen] = found;
  else delete baseline[screen];
  writeFileSync(file, JSON.stringify(baseline, null, 2) + '\n');
}
