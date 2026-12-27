import { Service, inject, signal } from '@angular/core';
import { DailyUsageDto, TaskUsageDto } from '../models/usage';
import { Requests } from './requests';

/** Tokens, cost and time, recorded by the plugin across sessions and restarts. */
@Service()
export class UsageStore {
  private readonly requests = inject(Requests);

  private readonly tasks = signal<Record<string, TaskUsageDto>>({});
  /** Totals by Task ID. */
  readonly byTask = this.tasks.asReadonly();
  private readonly days = signal<Record<string, DailyUsageDto>>({});
  readonly daily = this.days.asReadonly();

  // A failed load shows its error and leaves the last figures in place.
  async loadByTask(): Promise<void> {
    const usage = await this.requests.run('projectStats', {});
    if (usage) this.tasks.set(usage);
  }

  async loadDaily(): Promise<void> {
    const usage = await this.requests.run('dailyStats', {});
    if (usage) this.days.set(usage);
  }
}
