import { Component, inject, input } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { settle } from '../../../testing/fake-bridge';
import { Clock } from './clock';

const START = new Date('2026-03-01T12:00:00Z').getTime();

@Component({ selector: 'sy-seconds', template: `{{ now() }}` })
class Seconds {
  readonly running = input(true);
  readonly now = inject(Clock).everySecond(() => this.running());
}

@Component({ selector: 'sy-ages', template: `{{ now() }}` })
class Ages {
  readonly now = inject(Clock).forAges();
}

describe('Clock', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now: START });
  });
  afterEach(() => vi.useRealTimers());

  const shown = (f: ComponentFixture<unknown>) => Number((f.nativeElement as HTMLElement).textContent) - START;

  it('has no timer until something needs the time', () => {
    TestBed.inject(Clock);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('moves on by the second for something running', async () => {
    const f = TestBed.createComponent(Seconds);
    await settle(f);
    expect(shown(f)).toBe(0);
    vi.advanceTimersByTime(3000);
    await settle(f);
    expect(shown(f)).toBe(3000);
  });

  it('moves on every ten seconds for ages', async () => {
    const f = TestBed.createComponent(Ages);
    await settle(f);
    vi.advanceTimersByTime(9000);
    await settle(f);
    expect(shown(f)).toBe(0);
    vi.advanceTimersByTime(1000);
    await settle(f);
    expect(shown(f)).toBe(10_000);
  });

  it('shares one timer, which stops when the last user has gone', async () => {
    const one = TestBed.createComponent(Seconds);
    const two = TestBed.createComponent(Seconds);
    await settle(one);
    await settle(two);
    expect(vi.getTimerCount()).toBe(1);
    one.destroy();
    expect(vi.getTimerCount()).toBe(1);
    two.destroy();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('stops while its user has nothing running, and is right at once when it starts again', async () => {
    const f = TestBed.createComponent(Seconds);
    await settle(f);
    f.componentRef.setInput('running', false);
    await settle(f);
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(3_600_500);
    f.componentRef.setInput('running', true);
    await settle(f);
    expect(vi.getTimerCount()).toBe(1);
    expect(shown(f)).toBe(3_600_500);
  });
});
