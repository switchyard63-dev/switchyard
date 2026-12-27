import { Service, signal } from '@angular/core';

export type DialogName = 'newTask' | 'workspace' | 'repo' | 'settings' | 'instructions';

/** Which dialog is open. There is at most one. */
@Service()
export class Dialogs {
  private readonly name = signal<DialogName | null>(null);
  readonly current = this.name.asReadonly();
  private readonly repo = signal<string | null>(null);
  /** The repo the instructions dialog shows first, or null for the first of the Workspace. */
  readonly instructionsRepo = this.repo.asReadonly();

  open(name: Exclude<DialogName, 'instructions'>): void {
    this.name.set(name);
  }

  openInstructions(repoId: string | null = null): void {
    this.repo.set(repoId);
    this.name.set('instructions');
  }

  close(): void {
    this.name.set(null);
  }
}
