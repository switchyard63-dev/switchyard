import { Component, DestroyRef, computed, inject, signal, viewChild } from '@angular/core';
import { Notifications } from '../../core/state/notifications';
import { DialogShell } from '../../shared/ui/dialog-shell';
import { AppStore } from '../../core/state/app-store';
import { Bridge } from '../../core/backend/bridge';
import { Dialogs } from '../../core/state/dialogs';

@Component({
  selector: 'sy-instructions-dialog',
  imports: [DialogShell],
  template: `<sy-dialog-shell #shell heading="Repo instructions" look="wide" [unsaved]="dirty" (closed)="closed()">
    <div class="sub">
      Standing rules for each repo. The agent is told them at the start of every task that includes the repo, as a
      writable or a read-only one.
    </div>
    <div class="ins-body">
      <div class="ins-list">
        @for (r of repos(); track r.id) {
          <button [attr.aria-current]="current() === r.id || null" (click)="current.set(r.id)">
            {{ r.name }}
            @if (has(r.id)) {
              <i class="ins-dot"></i>
            }
          </button>
        }
      </div>
      <div class="ins-edit">
        @if (cur(); as r) {
          <label class="k name" for="ins-text">{{ r.name }}</label>
          <!-- eslint-disable @angular-eslint/template/no-autofocus -->
          <textarea
            id="ins-text"
            autofocus
            class="w"
            rows="10"
            [readOnly]="saving()"
            [value]="text(r.id)"
            (input)="set($event)"
            placeholder="One rule per line, for example:&#10;Use the Result pattern for errors, never throw.&#10;Controllers stay thin; logic goes in services.&#10;Every endpoint needs a test."
          ></textarea
          ><!-- eslint-enable @angular-eslint/template/no-autofocus -->
          <div class="mu above">
            {{ text(r.id).length }} / 4000. Stored on this computer only, not added to the repo.
          </div>
        }
      </div>
    </div>
    <div class="mu later">
      Agents start with these in their first message, so a task that is already running picks them up the next time its
      agent starts (use Restart agent).
    </div>
    @if (error().length) {
      <div class="err" role="alert">
        @for (line of error(); track $index) {
          <div>{{ line }}</div>
        }
      </div>
    }
    <div class="bar buttons">
      <span class="sp"></span><button (click)="shell.close()">Cancel</button>
      <button class="pri" [disabled]="saving() || !dirty()" (click)="save()">
        {{ saving() ? 'Saving…' : 'Save' }}
      </button>
    </div>
  </sy-dialog-shell>`,
  styleUrl: '../../shared/ui/dialog-form.css',
  styles: `
    .ins-body {
      display: flex;
      gap: 14px;
      margin-top: 6px;
    }
    .ins-list {
      display: flex;
      flex-direction: column;
      gap: 3px;
      width: 170px;
      flex: none;
    }
    .ins-list button {
      text-align: left;
      padding: 6px 10px;
      border-radius: 8px;
      color: var(--mfg);
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .ins-list button[aria-current] {
      background: var(--mut);
      color: var(--fg);
    }
    .ins-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: var(--fg);
      opacity: 0.7;
    }
    .ins-edit {
      flex: 1;
      min-width: 0;
    }
    .ins-edit textarea {
      resize: vertical;
      min-height: 180px;
      font-family: var(--mono, monospace);
      font-size: 12.5px;
      line-height: 1.5;
    }
    .name {
      margin-top: 0;
    }
    .later {
      margin-top: 10px;
    }
  `,
})
export class InstructionsDialog {
  private readonly app = inject(AppStore);
  private readonly bridge = inject(Bridge);
  private readonly dialogs = inject(Dialogs);
  private readonly notifications = inject(Notifications);
  readonly repos = () => this.app.workspace()?.repos ?? [];
  readonly current = signal<string | null>(
    this.dialogs.instructionsRepo() ?? this.app.workspace()?.repos[0]?.id ?? null,
  );
  readonly drafts = signal<Record<string, string>>({});
  cur() {
    return this.repos().find((r) => r.id === this.current()) ?? null;
  }
  text(id: string) {
    return this.drafts()[id] ?? this.repos().find((r) => r.id === id)?.instructions ?? '';
  }
  has(id: string) {
    return this.text(id).trim().length > 0;
  }
  set(e: Event) {
    const id = this.current();
    if (id) this.drafts.update((d) => ({ ...d, [id]: (e.target as HTMLTextAreaElement).value.slice(0, 4000) }));
  }
  readonly saving = signal(false);
  /** What went wrong with the last save, one line each. */
  readonly error = signal<string[]>([]);
  /** Text saved from this dialog, by repo. The plugin's own copy arrives separately and may lag, and a retry must not send these again. */
  private readonly saved = signal<Record<string, string>>({});
  private gone = false;
  constructor() {
    inject(DestroyRef).onDestroy(() => (this.gone = true));
  }
  private changed(id: string) {
    return (
      this.text(id).trim() !== (this.saved()[id] ?? this.repos().find((r) => r.id === id)?.instructions ?? '').trim()
    );
  }
  readonly dirty = computed(() => Object.keys(this.drafts()).some((id) => this.changed(id)));
  private readonly shell = viewChild.required(DialogShell);
  closed() {
    this.dialogs.close();
  }
  async save() {
    const ws = this.app.workspace();
    if (!ws || this.saving()) return;
    this.saving.set(true);
    this.error.set([]);
    const done: string[] = [],
      failed: string[] = [];
    for (const [id, text] of Object.entries(this.drafts()).filter(([id]) => this.changed(id))) {
      const name = this.repos().find((r) => r.id === id)?.name ?? id;
      try {
        await this.bridge.call('setRepoInstructions', { workspaceId: ws.id, repoId: id, text });
        this.saved.update((m) => ({ ...m, [id]: text }));
        done.push(name);
      } catch (e) {
        failed.push('Could not save ' + name + ': ' + (e as Error).message);
      }
    }
    this.saving.set(false);
    if (failed.length) {
      const lines = done.length ? ['Saved: ' + done.join(', ') + '.', ...failed] : failed;
      // Closed while saving: there is no dialog left to show it in.
      if (this.gone) this.notifications.error(lines.join(' '));
      else this.error.set(lines);
      return;
    }
    this.notifications.info('Instructions saved.');
    if (!this.gone) this.shell().close();
  }
}
