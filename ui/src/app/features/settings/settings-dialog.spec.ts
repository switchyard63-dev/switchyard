import { ComponentFixture, TestBed } from '@angular/core/testing';
import { getAllByRole, getByLabelText, getByRole, queryByRole } from '@testing-library/dom';
import { FakeBridge, settle } from '../../../testing/fake-bridge';
import { anAppState } from '../../../testing/fixtures';
import { Bridge } from '../../core/backend/bridge';
import { AppStore } from '../../core/state/app-store';
import { Notifications } from '../../core/state/notifications';
import { SettingsDialog } from './settings-dialog';

const copilot = 'Copilot CLI command';
const chat = 'Claude Code chat command (an ACP adapter)';
const terminal = 'Claude Code terminal command';
const database = 'WebStorm MCP server URL (for database access)';

describe('The commands in Settings', () => {
  let bridge: FakeBridge;
  let fixture: ComponentFixture<SettingsDialog>;
  let page: HTMLElement;

  beforeEach(async () => {
    const state = anAppState();
    bridge = new FakeBridge().answer('getState', state).answer('setSettings', {});
    TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: bridge }] });
    TestBed.inject(AppStore).receive(state);
    fixture = TestBed.createComponent(SettingsDialog);
    page = fixture.nativeElement as HTMLElement;
    document.body.append(page);
    await settle(fixture);
  });
  afterEach(() => page.remove());

  const field = (label: string) => getByLabelText<HTMLInputElement>(page, label);
  const problemOf = (label: string) =>
    document.getElementById(field(label).getAttribute('aria-describedby') ?? '')?.textContent?.trim();
  const said = () =>
    TestBed.inject(Notifications)
      .messages()
      .map((message) => message.text);
  async function write(label: string, text: string): Promise<void> {
    field(label).value = text;
    field(label).dispatchEvent(new Event('input'));
    await settle(fixture);
  }
  /** Presses the Save that belongs to this field. */
  async function save(label: string): Promise<void> {
    getByRole(field(label).form!, 'button', { name: 'Save' }).click();
    await settle(fixture);
  }

  it('are saved on their own, and Claude Code’s two together', async () => {
    await write(copilot, 'gh copilot');
    await write(chat, 'my-adapter');
    await write(terminal, '/opt/claude');
    await write(database, 'http://127.0.0.1:64342/stream');
    await save(copilot);
    await save(terminal);
    await save(database);
    expect(bridge.callsTo('setSettings')).toEqual([
      { copilotExe: 'gh copilot' },
      { claudeAcp: 'my-adapter', claudeExe: '/opt/claude' },
      { ideMcpUrl: 'http://127.0.0.1:64342/stream' },
    ]);
    expect(said()).toEqual(['Saved.']);
  });

  it('may be left empty, for the default', async () => {
    for (const label of [copilot, chat, terminal, database]) await write(label, '');
    for (const label of [copilot, chat, database]) await save(label);
    expect(bridge.callsTo('setSettings')).toHaveLength(3);
    expect(queryByRole(page, 'alert')).toBeNull();
  });

  it('do not take a database address that is not one', async () => {
    await write(database, '127.0.0.1:64342');
    await save(database);
    expect(problemOf(database)).toBe('The address must start with http:// or https://.');
    expect(document.activeElement).toBe(field(database));
    expect(bridge.callsTo('setSettings')).toEqual([]);
    // It is not in the way of the others.
    await save(copilot);
    expect(bridge.callsTo('setSettings')).toHaveLength(1);
  });

  it('show why they were not saved, where they are, and can be sent again', async () => {
    bridge.refuse('setSettings', 'The settings file is locked');
    await write(copilot, 'gh copilot');
    await save(copilot);
    expect(problemOf(copilot)).toBe('The settings file is locked');
    await save(chat);
    expect(getAllByRole(field(chat).form!, 'alert').map((alert) => alert.textContent?.trim())).toEqual([
      'The settings file is locked',
    ]);
    expect(said()).toEqual([]);

    bridge.answer('setSettings', {});
    await save(copilot);
    expect(problemOf(copilot)).toBeUndefined();
    expect(said()).toEqual(['Saved.']);
  });
});
