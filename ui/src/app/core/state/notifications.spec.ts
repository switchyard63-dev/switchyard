import { TestBed } from '@angular/core/testing';
import { Announcer } from './announcer';
import { Notifications } from './notifications';

describe('Notifications', () => {
  let notifications: Notifications;
  const texts = () => notifications.messages().map((message) => message.text);

  beforeEach(() => {
    vi.useFakeTimers();
    notifications = TestBed.inject(Notifications);
  });
  afterEach(() => vi.useRealTimers());

  it('shows nothing to begin with', () => expect(texts()).toEqual([]));

  it('shows information for five seconds', () => {
    notifications.info('Run settings saved.');
    vi.advanceTimersByTime(4999);
    expect(notifications.messages()).toMatchObject([{ kind: 'info', text: 'Run settings saved.' }]);
    vi.advanceTimersByTime(1);
    expect(texts()).toEqual([]);
  });

  it('keeps an error until it is dismissed', () => {
    notifications.error('No access to the remote');
    vi.advanceTimersByTime(3_600_000);
    expect(notifications.messages()).toMatchObject([{ kind: 'error', text: 'No access to the remote' }]);
    notifications.dismiss(notifications.messages()[0]!.id);
    expect(texts()).toEqual([]);
  });

  it('shows several at once, and lets each go in its own time', () => {
    notifications.error('No access to the remote');
    notifications.info('Saved.');
    vi.advanceTimersByTime(3000);
    notifications.info('Hooks installed.');
    expect(texts()).toEqual(['No access to the remote', 'Saved.', 'Hooks installed.']);
    vi.advanceTimersByTime(2000);
    expect(texts()).toEqual(['No access to the remote', 'Hooks installed.']);
    vi.advanceTimersByTime(3000);
    expect(texts()).toEqual(['No access to the remote']);
  });

  it('shows the same message once, with its own five seconds from the last time', () => {
    notifications.info('Not merged yet.');
    vi.advanceTimersByTime(3000);
    notifications.info('Not merged yet.');
    vi.advanceTimersByTime(3000);
    expect(texts()).toEqual(['Not merged yet.']);
    vi.advanceTimersByTime(2000);
    expect(texts()).toEqual([]);
  });

  it('announces each message once, errors at once and information politely', () => {
    const announcer = TestBed.inject(Announcer);
    notifications.info('Saved.');
    notifications.error('No access to the remote');
    vi.advanceTimersByTime(100);
    expect(announcer.announcements()).toMatchObject([
      { text: 'Saved.', how: 'status' },
      { text: 'No access to the remote', how: 'alert' },
    ]);
    vi.advanceTimersByTime(3000);
    expect(announcer.announcements()).toEqual([]);
    expect(texts()).toContain('No access to the remote');
  });
});
