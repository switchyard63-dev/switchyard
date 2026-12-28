import { ComponentFixture, TestBed } from '@angular/core/testing';
import { getAllByRole, getByRole } from '@testing-library/dom';
import { settle } from '../../../../testing/fake-bridge';
import { Segmented } from './segmented';

// Arrow keys are the browser's own for radio buttons and jsdom has none: see e2e/keyboard.spec.ts.
describe('Segmented', () => {
  let fixture: ComponentFixture<Segmented<string>>;
  let page: HTMLElement;
  let picked: string[];

  beforeEach(async () => {
    fixture = TestBed.createComponent(Segmented<string>);
    page = fixture.nativeElement as HTMLElement;
    fixture.componentRef.setInput('label', 'Layout');
    fixture.componentRef.setInput('look', 'pill');
    fixture.componentRef.setInput('options', [
      { id: 'list', label: 'List', tip: 'One flat list' },
      { id: 'tree', label: 'Folders' },
    ]);
    fixture.componentRef.setInput('value', 'list');
    picked = [];
    fixture.componentInstance.valueChange.subscribe((id) => picked.push(id));
    await settle(fixture);
  });

  const radio = (name: string) => getByRole<HTMLInputElement>(page, 'radio', { name });

  it('is a named group of radio buttons that says which is chosen', () => {
    expect(page.getAttribute('role')).toBe('radiogroup');
    expect(page.getAttribute('aria-label')).toBe('Layout');
    expect(radio('List').checked).toBe(true);
    expect(radio('Folders').checked).toBe(false);
    expect(new Set(getAllByRole<HTMLInputElement>(page, 'radio').map((radio) => radio.name)).size).toBe(1);
  });

  it('reports a choice, and shows it once its owner takes it', async () => {
    radio('Folders').click();
    expect(picked).toEqual(['tree']);
    fixture.componentRef.setInput('value', 'tree');
    await settle(fixture);
    expect(radio('Folders').checked).toBe(true);
    expect(radio('List').checked).toBe(false);
  });

  it('keeps showing the old choice when its owner refuses the new one', async () => {
    radio('Folders').click();
    await settle(fixture);
    expect(radio('List').checked).toBe(true);
    expect(radio('Folders').checked).toBe(false);
  });

  it('cannot be changed while disabled', async () => {
    fixture.componentRef.setInput('disabled', true);
    await settle(fixture);
    radio('Folders').click();
    expect(picked).toEqual([]);
  });
});
