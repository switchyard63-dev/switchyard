import { Pipe, PipeTransform } from '@angular/core';

/** An amount spent. Under one unit it keeps a third decimal, because a single turn often costs less than a cent. */
export function money(amount: number, currency?: string | null): string {
  const symbol = !currency || currency === 'USD' ? '$' : currency + ' ';
  return symbol + amount.toFixed(amount < 1 ? 3 : 2);
}

@Pipe({ name: 'money' })
export class MoneyPipe implements PipeTransform {
  readonly transform = money;
}
