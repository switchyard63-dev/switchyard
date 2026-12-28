import { Type } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { getAllByRole, getByLabelText, getByRole, queryByRole } from '@testing-library/dom';
import { FakeBridge, settle } from '../../testing/fake-bridge';
import { aRepo, anAppState } from '../../testing/fixtures';
import { Bridge } from '../core/backend/bridge';
import { InstructionsDialog } from '../features/workspace/instructions-dialog';
import { NewTaskDialog } from '../features/task/new-task/new-task-dialog';
import { RepoDialog } from '../features/workspace/repo-dialog';
import { SettingsDialog } from '../features/settings/settings-dialog';
import { AppStore } from '../core/state/app-store';
import { Dialogs } from '../core/state/layout/dialogs';
import { Notifications } from '../core/state/notifications';
import { WorkspaceDialog } from '../features/workspace/workspace-dialog';

let bridge: FakeBridge;
let dialogStore: Dialogs;
let fixture: ComponentFixture<unknown>;
let page: HTMLElement;

const state = anAppState({
  activeWorkspaceId: 'w1',
  workspaces: [
    {
      id: 'w1',
      name: 'Shop',
      repos: [aRepo({ id: 'r1', name: 'api' })],
    },
  ],
});

async function show(dialog: Type<unknown>): Promise<void> {
  bridge = new FakeBridge().answer('getState', state);
  TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: bridge }] });
  dialogStore = TestBed.inject(Dialogs);
  TestBed.inject(AppStore).receive(state);
  dialogStore.open('settings'); // which one does not matter here, only that closing clears it
  fixture = TestBed.createComponent(dialog);
  page = fixture.nativeElement as HTMLElement;
  // Focus only moves inside a page, so the component has to be in one.
  document.body.append(page);
  await settle(fixture);
}
afterEach(() => page.remove());

async function press(name: string): Promise<void> {
  getByRole(page, 'button', { name }).click();
  await settle(fixture);
}
async function write(label: string, text: string): Promise<void> {
  const field = getByLabelText<HTMLInputElement>(page, label);
  field.value = text;
  field.dispatchEvent(new Event('input'));
  await settle(fixture);
}
async function escape(): Promise<void> {
  document.activeElement!.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
  );
  await settle(fixture);
}
/** Without layout every box is empty and at the top left, so any other point is outside it. */
async function drag(from: Element, to: Element): Promise<void> {
  const at = { clientX: 5, clientY: 5, bubbles: true };
  from.dispatchEvent(new MouseEvent('pointerdown', at));
  to.dispatchEvent(new MouseEvent('click', at));
  await settle(fixture);
}
const question = () => queryByRole(page, 'dialog', { name: 'Discard your changes?' });

const dialogs = [
  { name: 'New Workspace', type: WorkspaceDialog, first: 'Name', cancel: 'Cancel' },
  { name: 'Add repo', type: RepoDialog, first: 'Folder path', cancel: 'Cancel' },
  { name: 'New task', type: NewTaskDialog, first: 'Ticket id or short name', cancel: 'Cancel' },
  { name: 'Repo options', type: InstructionsDialog, first: 'api', cancel: 'Cancel' },
  { name: 'Settings', type: SettingsDialog, first: null, cancel: 'Close' },
];

describe.each(dialogs)('The $name dialog', ({ name, type, first, cancel }) => {
  const typeInto = first ?? 'Copilot CLI command';
  const box = () => getByRole(page, 'dialog', { name });
  beforeEach(() => show(type));

  it('is named by its heading and starts on its first field', () => {
    expect(getByRole(box(), 'heading', { name })).toBeTruthy();
    const start = first
      ? getByLabelText(box(), first)
      : getByRole(getByRole(box(), 'radiogroup', { name: 'Theme' }), 'radio', { checked: true });
    expect(document.activeElement).toBe(start);
  });

  it('keeps Tab inside, both ways', () => {
    // A group of radio buttons is one stop, on the chosen one.
    const controls = [...box().querySelectorAll<HTMLElement>('button, input, select, textarea')].filter(
      (element) => !element.matches(':disabled, [type=radio]:not(:checked)'),
    );
    const tab = (shiftKey: boolean) =>
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true }),
      );
    controls.at(-1)!.focus();
    tab(false);
    expect(document.activeElement).toBe(controls[0]);
    tab(true);
    expect(document.activeElement).toBe(controls.at(-1));
  });

  it.each([
    { how: 'Escape', dismiss: escape },
    { how: 'a click outside', dismiss: () => drag(box(), box()) },
    { how: cancel, dismiss: () => press(cancel) },
  ])('closes on $how', async ({ dismiss }) => {
    await dismiss();
    expect(question()).toBeNull();
    expect(dialogStore.current()).toBeNull();
  });

  it('asks before Escape or a click outside throws away typing, and can go back to it', async () => {
    await write(typeInto, 'typed');
    for (const dismiss of [escape, () => drag(box(), box())]) {
      await dismiss();
      expect(question()).not.toBeNull();
      expect(document.activeElement).toBe(getByRole(page, 'button', { name: 'Keep editing' }));
      await escape(); // answers the question, not the dialog behind it
      expect(question()).toBeNull();
      expect(dialogStore.current()).not.toBeNull();
      expect(getByLabelText<HTMLInputElement>(page, typeInto).value).toBe('typed');
    }
    await escape();
    await press('Discard changes');
    expect(dialogStore.current()).toBeNull();
  });

  it('stays open when a press inside ends outside, as when selecting text', async () => {
    await drag(getByLabelText(page, typeInto), box());
    expect(dialogStore.current()).not.toBeNull();
  });
});

describe('Settings', () => {
  beforeEach(() => show(SettingsDialog));

  it('asks on Close too, because it does not say that typing will be lost', async () => {
    await write('Copilot CLI command', 'gh copilot');
    await press('Close');
    expect(question()).not.toBeNull();
    expect(dialogStore.current()).not.toBeNull();
  });

  it('counts a command as saved only once the plugin has it', async () => {
    const saveCopilot = async () => {
      getAllByRole(page, 'button', { name: 'Save' })[0]!.click();
      await settle(fixture);
    };
    await write('Copilot CLI command', 'gh copilot');
    bridge.refuse('setSettings', 'No');
    await saveCopilot();
    await escape();
    expect(question()).not.toBeNull();
    await press('Keep editing');

    bridge.answer('setSettings', {});
    await saveCopilot();
    await escape();
    expect(dialogStore.current()).toBeNull();
  });
});

describe('New task', () => {
  beforeEach(() => show(NewTaskDialog));

  it('does not ask about the agent, which is remembered as soon as it is chosen', async () => {
    getByRole(page, 'radio', { name: /^Claude Code/ }).click();
    await settle(fixture);
    await escape();
    expect(question()).toBeNull();
    expect(dialogStore.current()).toBeNull();
  });

  it('asks about a chosen repo', async () => {
    bridge.answer('repoBranches', { branches: ['main'], onOrigin: ['main'] });
    getByRole(page, 'radio', { name: 'Edit' }).click();
    await settle(fixture);
    await escape();
    expect(question()).not.toBeNull();
  });
});

describe('Add repo', () => {
  beforeEach(() => show(RepoDialog));

  it('leaves the next dialog alone when it was closed before the plugin answered', async () => {
    let finish: () => void = () => {};
    bridge.answer('inspectFolder', { kind: 'ready', files: 0, hasGitignore: true, added: null });
    bridge.answer('addRepo', () => new Promise<null>((done) => (finish = () => done(null))));
    await write('Folder path', '/web');
    await press('Add');
    await press('Cancel');
    fixture.destroy();
    dialogStore.open('workspace');
    finish();
    await new Promise((done) => setTimeout(done));
    expect(dialogStore.current()).toBe('workspace');
  });
});

it('Settings shows an error when the state cannot be read again after the hooks changed', async () => {
  await show(SettingsDialog);
  bridge.answer('hooksInstall', null).refuse('getState', 'The registry file is locked');
  await press('Enable status hooks');
  expect(TestBed.inject(Notifications).messages().at(-1)?.text).toBe('The registry file is locked');
});

it('Add repo announces why the folder cannot be added', async () => {
  await show(RepoDialog);
  bridge.answer('inspectFolder', { kind: 'missing', branch: '', files: 0, hasGitignore: false, added: null });
  await write('Folder path', '/work/nowhere');
  await press('Add');
  expect(getByRole(page, 'alert').textContent?.trim()).toBe('That folder does not exist.');
});
