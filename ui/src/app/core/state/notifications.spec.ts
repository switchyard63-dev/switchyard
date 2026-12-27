import { TestBed } from '@angular/core/testing';
import { Notifications } from './notifications';

describe('Notifications', () => {
  let notifications: Notifications;
  beforeEach(() => {
    vi.useFakeTimers();
    notifications = TestBed.inject(Notifications);
  });
  afterEach(() => vi.useRealTimers());

  it('shows nothing to begin with', () => expect(notifications.current()).toBeNull());

  it.each(['info', 'error'] as const)('shows an %s message for five seconds', (kind) => {
    notifications[kind]('Run settings saved.');
    expect(notifications.current()).toEqual({ kind, text: 'Run settings saved.' });
    vi.advanceTimersByTime(4999);
    expect(notifications.current()).not.toBeNull();
    vi.advanceTimersByTime(1);
    expect(notifications.current()).toBeNull();
  });

  it('gives a newer message its own five seconds, even with the same words', () => {
    notifications.info('Not merged yet.');
    vi.advanceTimersByTime(3000);
    notifications.info('Not merged yet.');
    vi.advanceTimersByTime(3000);
    expect(notifications.current()?.text).toBe('Not merged yet.');
    vi.advanceTimersByTime(2000);
    expect(notifications.current()).toBeNull();
  });
});
