import { Service, Signal, effect, signal } from '@angular/core';

const SECOND = 1000;

/** One rate of ticking. The timer exists only while the rate has users. */
class Ticker {
  private readonly time = signal(Date.now());
  readonly now = this.time.asReadonly();
  private users = 0;
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(private readonly every: number) {}

  /** Adds a user. Call the result to take it away again. */
  use(): () => void {
    if (this.users++ === 0) {
      const tick = () => this.time.set(Date.now());
      this.timer = setInterval(tick, this.every);
      setTimeout(tick); // it may have stood still for hours
    }
    return () => {
      if (--this.users === 0) clearInterval(this.timer);
    };
  }
}

/**
 * The current time, shared by everything that shows one. It ticks only while a component on screen needs it.
 * Call these where a component's fields are set up: they stop by themselves when the component goes.
 * `needed` can pause the clock while there is nothing to time, for example while no agent is working.
 */
@Service()
export class Clock {
  private readonly seconds = new Ticker(SECOND);
  private readonly ages = new Ticker(10 * SECOND);

  /** For lengths of time that are still running, such as "Working for 42s". */
  everySecond(needed?: () => boolean): Signal<number> {
    return this.follow(this.seconds, needed);
  }

  /** For ages in minutes or more, such as "5m ago". */
  forAges(needed?: () => boolean): Signal<number> {
    return this.follow(this.ages, needed);
  }

  private follow(ticker: Ticker, needed: () => boolean = () => true): Signal<number> {
    // A timer is not a signal: it has to be started and stopped as the need comes and goes, and with the component.
    effect((onCleanup) => {
      if (needed()) onCleanup(ticker.use());
    });
    return ticker.now;
  }
}
