import { Service, inject, signal } from '@angular/core';
import { CatalogDto } from '../models/model-catalog';
import { Announcer } from './announcer';
import { Requests } from './requests';

/** Public model specs and ranks from models.dev, fetched by the plugin on first use of the Models tab. */
@Service()
export class ModelCatalog {
  private readonly requests = inject(Requests);
  private readonly announcer = inject(Announcer);

  private readonly current = signal<CatalogDto | null>(null);
  readonly catalog = this.current.asReadonly();
  private readonly busy = signal(false);
  readonly loading = this.busy.asReadonly();

  /** Fetches the catalogue unless it is already here or on its way. [refresh] fetches the latest even if it is here. */
  async load(refresh = false): Promise<void> {
    if (this.loading() || (this.catalog() && !refresh)) return;
    this.busy.set(true);
    const catalog = await this.requests.run('modelCatalog', { refresh });
    if (catalog) this.current.set(catalog);
    // The plugin answers with what it has, and why there is no more.
    if (catalog?.error) this.announcer.say(catalog.error, 'alert');
    this.busy.set(false);
  }
}
