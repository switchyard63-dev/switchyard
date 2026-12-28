import { ComponentFixture, TestBed } from '@angular/core/testing';
import { getAllByRole, getByRole, queryByRole } from '@testing-library/dom';
import { settle } from '../../../../testing/fake-bridge';
import { OptionPicker, PickerOption } from './option-picker';

const models: PickerOption[] = [
  { id: 'opus', name: 'Opus', description: 'Slow and careful' },
  { id: 'sonnet', name: 'Sonnet' },
  { id: 'haiku', name: 'Haiku' },
];

describe('OptionPicker', () => {
  let fixture: ComponentFixture<OptionPicker<PickerOption>>;
  let page: HTMLElement;
  let picked: string[];

  beforeEach(async () => {
    fixture = TestBed.createComponent(OptionPicker<PickerOption>);
    page = fixture.nativeElement as HTMLElement;
    document.body.append(page);
    fixture.componentRef.setInput('label', 'Model');
    fixture.componentRef.setInput('options', models);
    fixture.componentRef.setInput('value', 'sonnet');
    picked = [];
    fixture.componentInstance.picked.subscribe((option) => picked.push(option.id));
    await settle(fixture);
  });
  afterEach(() => page.remove());

  const button = () => getByRole(page, 'combobox', { name: 'Model' });
  const list = () => queryByRole(page, 'listbox', { name: 'Model' });
  const active = () => document.getElementById(button().getAttribute('aria-activedescendant') ?? '');
  async function press(...keys: string[]): Promise<void> {
    for (const key of keys) {
      button().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
      await settle(fixture);
    }
  }

  it('names itself, shows the choice and says that it is closed', () => {
    expect(button().textContent?.trim()).toBe('Sonnet');
    expect(button().getAttribute('aria-haspopup')).toBe('listbox');
    expect(button().getAttribute('aria-expanded')).toBe('false');
    expect(list()).toBeNull();
  });

  it('opens on the current choice and says which one is selected', async () => {
    await press('ArrowDown');
    expect(button().getAttribute('aria-expanded')).toBe('true');
    expect(button().getAttribute('aria-controls')).toBe(list()?.id);
    expect(getAllByRole(page, 'option').map((option) => option.getAttribute('aria-selected'))).toEqual([
      'false',
      'true',
      'false',
    ]);
    expect(active()?.textContent?.trim()).toBe('Sonnet');
  });

  it('moves with the arrow keys, Home and End, and picks with Enter', async () => {
    await press('Enter', 'Home');
    expect(active()?.textContent).toContain('Opus');
    await press('End');
    expect(active()?.textContent?.trim()).toBe('Haiku');
    await press('ArrowUp', 'ArrowUp');
    expect(active()?.textContent).toContain('Opus');
    expect(picked).toEqual([]);
    await press('Enter');
    expect(picked).toEqual(['opus']);
    expect(list()).toBeNull();
  });

  it('closes on Escape without picking', async () => {
    await press('Enter', 'ArrowDown', 'Escape');
    expect(list()).toBeNull();
    expect(picked).toEqual([]);
  });

  it('picks with a click, and only closes when the current choice is clicked', async () => {
    button().click();
    await settle(fixture);
    getByRole(page, 'option', { name: 'Haiku' }).click();
    await settle(fixture);
    expect(picked).toEqual(['haiku']);
    expect(list()).toBeNull();
    button().click();
    await settle(fixture);
    getByRole(page, 'option', { name: 'Sonnet' }).click();
    await settle(fixture);
    expect(picked).toEqual(['haiku']);
    expect(list()).toBeNull();
  });

  it('stays open, and picks nothing, when its options arrive again or the current one goes away', async () => {
    await press('Enter');
    fixture.componentRef.setInput('options', [...models]);
    await settle(fixture);
    expect(list()).not.toBeNull();
    fixture.componentRef.setInput('options', [models[0], models[2]]);
    await settle(fixture);
    expect(picked).toEqual([]);
  });

  it('does not open while disabled', async () => {
    fixture.componentRef.setInput('disabled', true);
    await settle(fixture);
    button().click();
    await press('Enter');
    expect(list()).toBeNull();
  });

  it('says so when there is nothing to pick', async () => {
    fixture.componentRef.setInput('options', []);
    fixture.componentRef.setInput('fallback', 'No Workspace');
    fixture.componentRef.setInput('empty', 'No Workspaces yet');
    await settle(fixture);
    expect(button().textContent?.trim()).toBe('No Workspace');
    await press('Enter');
    expect(page.textContent).toContain('No Workspaces yet');
  });
});
