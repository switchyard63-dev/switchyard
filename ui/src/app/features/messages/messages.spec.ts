import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { getByRole, getByText, queryByRole, queryByText } from '@testing-library/dom';
import { FakeBridge } from '../../../testing/fake-bridge';
import { aChat } from '../../../testing/fixtures';
import { Bridge } from '../../core/backend/bridge';
import { Notifications } from '../../core/state/notifications';
import { DialogShell } from '../../shared/ui/dialog/dialog-shell';
import { Messages } from './messages';

@Component({
  imports: [DialogShell, Messages],
  template: `
    <button (click)="open.set(true)">Open</button>
    @if (open()) {
      <sy-dialog-shell heading="Settings" [unsaved]="unsaved" (closed)="open.set(false)">
        <button>Save</button>
      </sy-dialog-shell>
    }
    <sy-messages />
  `,
})
class Page {
  readonly open = signal(false);
  readonly unsaved = signal(false);
}

describe('Messages', () => {
  let fixture: ComponentFixture<Page>;
  let page: HTMLElement;
  let bridge: FakeBridge;
  let notifications: Notifications;
  const dismiss = (text: string) => getByRole(page, 'button', { name: 'Dismiss: ' + text });
  const alerts = () => [...page.querySelectorAll('[role=alert]')].map((el) => el.textContent?.trim());
  const status = () => getByRole(page, 'status').textContent?.trim();

  beforeEach(async () => {
    vi.useFakeTimers();
    bridge = new FakeBridge();
    TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: bridge }] });
    notifications = TestBed.inject(Notifications);
    fixture = TestBed.createComponent(Page);
    page = fixture.nativeElement as HTMLElement;
    document.body.append(page);
    await pass(0);
  });
  afterEach(() => {
    page.remove();
    vi.useRealTimers();
  });

  async function pass(ms: number): Promise<void> {
    await vi.advanceTimersByTimeAsync(ms);
    // Angular draws from a timer too, so what changed in that time takes a moment more to show.
    await vi.advanceTimersByTimeAsync(20);
  }
  async function press(button: HTMLElement): Promise<void> {
    button.focus();
    button.click();
    await pass(0);
  }
  const box = () => page.querySelector('dialog[open]');

  it('announces information politely and errors at once', async () => {
    notifications.info('Saved.');
    notifications.error('Disk is full');
    await pass(100);
    expect(status()).toBe('Saved.');
    expect(alerts()).toEqual(['Disk is full']);
  });

  it('announces that an agent needs an answer, without showing a message', async () => {
    bridge.send('chat', { taskId: 'g1', chat: aChat({ state: 'WAITING' }) });
    await pass(100);
    expect(status()).toBe('Ghost chat New chat: the agent needs your answer.');
    expect(queryByRole(page, 'group', { name: 'Messages' })).toBeNull();
  });

  it('keeps an error on screen after it has been announced, until it is dismissed', async () => {
    notifications.error('Disk is full');
    await pass(60_000);
    expect(alerts()).toEqual([]);
    await press(dismiss('Disk is full'));
    expect(queryByText(page, 'Disk is full')).toBeNull();
  });

  it('moves focus to the next message when one is dismissed, and back at the end', async () => {
    notifications.error('Disk is full');
    notifications.error('No access');
    await pass(0);
    const opener = getByRole(page, 'button', { name: 'Open' });
    opener.focus();
    await press(dismiss('Disk is full'));
    expect(document.activeElement).toBe(dismiss('No access'));
    await press(dismiss('No access'));
    expect(document.activeElement).toBe(opener);
  });

  it('are inside the dialog that is open, where they can be heard and reached', async () => {
    await press(getByRole(page, 'button', { name: 'Open' }));
    notifications.error('Disk is full');
    await pass(100);
    expect(box()?.contains(getByRole(page, 'alert'))).toBe(true);
    expect(box()?.contains(dismiss('Disk is full'))).toBe(true);
  });

  it('move to the question a dialog asks, and back', async () => {
    await press(getByRole(page, 'button', { name: 'Open' }));
    const first = box();
    fixture.componentInstance.unsaved.set(true);
    notifications.error('Disk is full');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    await pass(0);
    expect(dismiss('Disk is full').closest('dialog')).not.toBe(first);
    await press(getByRole(page, 'button', { name: 'Keep editing' }));
    expect(dismiss('Disk is full').closest('dialog')).toBe(first);
  });

  it('do not repeat an announcement when a dialog opens or closes', async () => {
    notifications.error('Disk is full');
    await pass(200);
    expect(alerts()).toEqual(['Disk is full']);
    await press(getByRole(page, 'button', { name: 'Open' }));
    expect(alerts()).toEqual([]);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    await pass(200);
    expect(box()).toBeNull();
    expect(alerts()).toEqual([]);
    expect(getByText(page, 'Disk is full').closest('dialog')).toBeNull();
  });

  it('announce what is said just as a dialog closes', async () => {
    await press(getByRole(page, 'button', { name: 'Open' }));
    notifications.info('Instructions saved.');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    await pass(100);
    expect(queryByRole(page, 'dialog')).toBeNull();
    expect(status()).toBe('Instructions saved.');
  });
});
