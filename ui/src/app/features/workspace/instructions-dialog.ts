import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { FormField, applyEach, form, maxLength, readonly } from '@angular/forms/signals';
import { Bridge } from '../../core/backend/bridge';
import { AppStore } from '../../core/state/app-store';
import { Dialogs } from '../../core/state/dialogs';
import { lateFailure } from '../../core/state/late-failure';
import { Notifications } from '../../core/state/notifications';
import { DialogShell } from '../../shared/ui/dialog-shell';
import { Field, FieldControl, FormProblems } from '../../shared/ui/field';
import { Form, SendResult } from '../../shared/ui/form';

interface RepoInstructions {
  id: string;
  name: string;
  text: string;
}

@Component({
  selector: 'sy-instructions-dialog',
  imports: [DialogShell, Form, Field, FieldControl, FormField, FormProblems],
  template: `<sy-dialog-shell
    #shell
    heading="Repo instructions"
    look="wide"
    [unsaved]="unsaved"
    (closed)="dialogs.close()"
  >
    <form [syForm]="repos" [send]="save">
      <div class="sub">
        Standing rules for each repo. The agent is told them at the start of every task that includes the repo, as a
        writable or a read-only one.
      </div>
      <div class="ins-body">
        <div class="ins-list">
          @for (r of repos; track r.id().value()) {
            <button
              type="button"
              [attr.aria-current]="current() === r.id().value() || null"
              (click)="current.set(r.id().value())"
            >
              {{ r.name().value() }}
              @if (r.text().value().trim()) {
                <i class="ins-dot"></i>
              }
            </button>
          }
        </div>
        <div class="ins-edit">
          @if (shown(); as r) {
            <sy-field
              [label]="r.name().value()"
              [hint]="r.text().value().length + ' / ' + max + '. Stored on this computer only, not added to the repo.'"
            >
              <!-- eslint-disable @angular-eslint/template/no-autofocus -->
              <textarea
                syControl
                autofocus
                class="w"
                rows="10"
                [formField]="r.text"
                placeholder="One rule per line, for example:&#10;Use the Result pattern for errors, never throw.&#10;Controllers stay thin; logic goes in services.&#10;Every endpoint needs a test."
              ></textarea
              ><!-- eslint-enable @angular-eslint/template/no-autofocus -->
            </sy-field>
          }
        </div>
      </div>
      <div class="mu later">
        Agents start with these in their first message, so a task that is already running picks them up the next time
        its agent starts (use Restart agent).
      </div>
      <sy-form-problems />
      <div class="bar buttons">
        <span class="sp"></span><button type="button" (click)="shell.close()">Cancel</button>
        <button type="submit" class="pri" [disabled]="repos().submitting() || !unsaved()">
          {{ repos().submitting() ? 'Saving…' : 'Save' }}
        </button>
      </div>
    </form>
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
    .ins-edit sy-field {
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
  protected readonly dialogs = inject(Dialogs);
  private readonly notifications = inject(Notifications);
  private readonly failed = lateFailure();
  private readonly shell = viewChild.required(DialogShell);

  protected readonly max = 4000;
  /** As it was when the dialog opened, then as saved from here. The plugin's own copy arrives separately and may lag, and a retry must not send a repo again. */
  private readonly saved = signal((this.app.workspace()?.repos ?? []).map((r) => r.instructions));
  protected readonly repos = form(
    signal<RepoInstructions[]>(
      (this.app.workspace()?.repos ?? []).map(({ id, name, instructions }) => ({ id, name, text: instructions })),
    ),
    (p) =>
      applyEach(p, (repo) => {
        maxLength(repo.text, this.max, { message: `Keep it to ${this.max} characters.` });
        // Otherwise what is typed while saving would be lost when the dialog closes.
        readonly(repo.text, { when: ({ state }) => state.submitting() });
      }),
  );
  protected readonly current = signal(this.dialogs.instructionsRepo() ?? this.repos[0]?.id().value());
  protected readonly shown = computed(() => [...this.repos].find((r) => r.id().value() === this.current()));

  private readonly changed = computed(() => {
    const saved = this.saved();
    return this.repos()
      .value()
      .flatMap((r, i) => (r.text.trim() === saved[i].trim() ? [] : [i]));
  });
  protected readonly unsaved = computed(() => this.changed().length > 0);

  protected readonly save = async (): Promise<SendResult> => {
    const workspaceId = this.app.workspace()?.id;
    if (workspaceId === undefined) return;
    const done: string[] = [];
    const lines: string[] = [];
    for (const i of this.changed()) {
      const { id, name, text } = this.repos().value()[i];
      try {
        await this.bridge.call('setRepoInstructions', { workspaceId, repoId: id, text });
        this.saved.update((all) => all.map((was, at) => (at === i ? text : was)));
        done.push(name);
      } catch (e) {
        lines.push(`Could not save ${name}: ${(e as Error).message}`);
      }
    }
    if (lines.length) {
      if (done.length) lines.unshift(`Saved: ${done.join(', ')}.`);
      const failure = this.failed(new Error(lines.join(' ')));
      return failure && lines.map((message) => ({ message }));
    }
    this.notifications.info('Instructions saved.');
    this.shell().close();
  };
}
