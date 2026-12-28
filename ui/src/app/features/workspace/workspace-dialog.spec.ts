import { ComponentFixture, TestBed } from '@angular/core/testing';
import { getByLabelText, getByRole, queryByRole } from '@testing-library/dom';
import { FakeBridge, settle } from '../../../testing/fake-bridge';
import { anAppState } from '../../../testing/fixtures';
import { Bridge } from '../../core/backend/bridge';
import { Dialogs } from '../../core/state/layout/dialogs';
import { Notifications } from '../../core/state/notifications';
import { WorkspaceDialog } from './workspace-dialog';

describe('New Workspace', () => {
  let bridge: FakeBridge;
  let dialogs: Dialogs;
  let fixture: ComponentFixture<WorkspaceDialog>;
  let page: HTMLElement;

  beforeEach(async () => {
    bridge = new FakeBridge().answer('createWorkspace', anAppState());
    TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: bridge }] });
    dialogs = TestBed.inject(Dialogs);
    dialogs.open('workspace');
    fixture = TestBed.createComponent(WorkspaceDialog);
    page = fixture.nativeElement as HTMLElement;
    document.body.append(page);
    await settle(fixture);
  });
  afterEach(() => page.remove());

  const name = () => getByLabelText<HTMLInputElement>(page, 'Name');
  async function write(text: string): Promise<void> {
    name().value = text;
    name().dispatchEvent(new Event('input'));
    await settle(fixture);
  }
  async function create(): Promise<void> {
    getByRole(page, 'button', { name: 'Create' }).click();
    await settle(fixture);
  }
  /** What a screen reader adds after the name of the field. */
  const description = () => document.getElementById(name().getAttribute('aria-describedby') ?? '')?.textContent?.trim();

  it('creates the Workspace and closes', async () => {
    await write('Shop');
    await create();
    expect(bridge.callsTo('createWorkspace')).toEqual([{ name: 'Shop' }]);
    expect(dialogs.current()).toBeNull();
  });

  it.each(['', '   '])('asks for a name instead of sending "%s"', async (text) => {
    if (text) await write(text);
    getByRole(page, 'button', { name: 'Cancel' }).focus();
    await settle(fixture);
    expect(queryByRole(page, 'alert')).toBeNull(); // nothing jumps when a field is left on the way to Cancel

    await create();
    expect(bridge.callsTo('createWorkspace')).toEqual([]);
    expect(description()).toBe('Give the Workspace a name.');
    expect(name().getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(name());

    await write('Shop');
    expect(queryByRole(page, 'alert')).toBeNull();
    expect(name().hasAttribute('aria-invalid')).toBe(false);
  });

  it('shows why it was refused, keeps the name, and can send the same again', async () => {
    bridge.refuse('createWorkspace', 'The registry file is locked');
    await write('Shop');
    await create();
    expect(description()).toBe('The registry file is locked');
    expect(name().value).toBe('Shop');
    expect(dialogs.current()).toBe('workspace');

    bridge.answer('createWorkspace', anAppState());
    await create();
    expect(bridge.callsTo('createWorkspace')).toHaveLength(2);
    expect(dialogs.current()).toBeNull();
  });

  it('shows a refusal that comes after it was closed as a message', async () => {
    let refuse: () => void = () => {};
    bridge.answer('createWorkspace', () => new Promise((_, no) => (refuse = () => no(new Error('Locked')))));
    await write('Shop');
    getByRole(page, 'button', { name: 'Create' }).click();
    getByRole(page, 'button', { name: 'Cancel' }).click();
    fixture.destroy();
    refuse();
    await new Promise((done) => setTimeout(done));
    expect(TestBed.inject(Notifications).messages().at(-1)?.text).toBe('Locked');
  });
});
