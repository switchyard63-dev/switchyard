import { ComponentFixture, TestBed } from '@angular/core/testing';
import { getAllByRole, getByRole, queryByRole } from '@testing-library/dom';
import { settle } from '../../../testing/fake-bridge';
import { Chart } from './chart';
import { ChartData, ChartKind } from './chart-data';

describe('Chart', () => {
  let fixture: ComponentFixture<Chart>;
  let page: HTMLElement;

  const turns: ChartData = {
    rowName: 'Turn',
    series: [{ name: 'In' }, { name: 'Out' }],
    rows: [
      { name: 'Turn 1', values: [400, 20] },
      { name: 'Turn 2', values: [900, null] },
    ],
    format: (value) => `${value} t`,
  };

  async function show(kind: ChartKind, data: ChartData): Promise<void> {
    fixture = TestBed.createComponent(Chart);
    fixture.componentRef.setInput('label', 'Tokens per turn');
    fixture.componentRef.setInput('kind', kind);
    fixture.componentRef.setInput('data', data);
    page = fixture.nativeElement as HTMLElement;
    await settle(fixture);
  }
  async function press(name: string): Promise<void> {
    getByRole(page, 'button', { name }).click();
    await settle(fixture);
  }
  const table = () => getAllByRole(page, 'row').map((row) => [...row.children].map((cell) => cell.textContent?.trim()));

  it.each<ChartKind>(['bars', 'stacked', 'line'])(
    'has a name and a key, and shows its figures as a table: %s',
    async (kind) => {
      await show(kind, turns);
      expect(getByRole(page, 'img', { name: 'Tokens per turn' })).toBeTruthy();
      expect(getAllByRole(page, 'listitem').map((item) => item.textContent?.trim())).toEqual(['In', 'Out']);
      await press('Show as table (Tokens per turn)');
      expect(queryByRole(page, 'img')).toBeNull();
      expect(getByRole(page, 'table', { name: 'Tokens per turn' })).toBeTruthy();
      expect(getAllByRole(page, 'columnheader').map((header) => header.textContent?.trim())).toEqual([
        'Turn',
        'In',
        'Out',
      ]);
      expect(getByRole(page, 'rowheader', { name: 'Turn 2' })).toBeTruthy();
      expect(table().slice(1)).toEqual([
        ['Turn 1', '400 t', '20 t'],
        ['Turn 2', '900 t', '–'],
      ]);
      await press('Show as chart (Tokens per turn)');
      expect(getByRole(page, 'img')).toBeTruthy();
    },
  );

  it('gives shares in words beside the bar and in the table', async () => {
    await show('share', {
      rowName: 'Status',
      series: [{ name: 'Tasks' }],
      rows: [
        { name: 'Working', values: [3], colour: 'red' },
        { name: 'Done', values: [1], colour: 'blue' },
      ],
      format: String,
    });
    expect(getAllByRole(page, 'listitem').map((item) => item.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
      'Working 3 75%',
      'Done 1 25%',
    ]);
    await press('Show as table (Tokens per turn)');
    expect(table()).toEqual([
      ['Status', 'Tasks', 'Share'],
      ['Working', '3', '75%'],
      ['Done', '1', '25%'],
    ]);
  });
});
