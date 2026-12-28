import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { FormField, applyEach, disabled, form, maxLength, readonly } from '@angular/forms/signals';
import { Bridge } from '../../core/backend/bridge';
import { Res } from '../../core/backend/commands';
import { AppStore } from '../../core/state/app-store';
import { Dialogs } from '../../core/state/layout/dialogs';
import { lateFailure } from '../../core/state/late-failure';
import { Notifications } from '../../core/state/notifications';
import { Requests } from '../../core/state/requests';
import { taskResource } from '../../core/state/tasks/task-resource';
import { branchLabel } from '../../shared/format/branch';
import { DialogShell } from '../../shared/ui/dialog/dialog-shell';
import { Field, FieldControl, FormProblems } from '../../shared/ui/form/field';
import { Form, SendResult } from '../../shared/ui/form/form';

interface RepoSettings {
  id: string;
  name: string;
  text: string;
  /** The branch new Tasks start from. */
  base: string;
}

/** What can be set for each repo of the Workspace: the branch new Tasks start from, and the standing instructions for agents. */

@Component({
  selector: 'sy-instructions-dialog',
  imports: [DialogShell, Form, Field, FieldControl, FormField, FormProblems],
  templateUrl: './instructions-dialog.html',
  styleUrl: '../../shared/ui/dialog/dialog-form.css',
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
    .ins-edit sy-field:first-of-type {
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
  private readonly requests = inject(Requests);
  private readonly failed = lateFailure();
  private readonly shell = viewChild.required(DialogShell);

  protected readonly max = 4000;
  private readonly opened: readonly RepoSettings[] = (this.app.workspace()?.repos ?? []).map(
    ({ id, name, instructions, defaultBranch }) => ({ id, name, text: instructions, base: defaultBranch }),
  );
  /** As it was when the dialog opened, then as saved from here. The plugin's own copy arrives separately and may lag, and a retry must not send it again. */
  private readonly saved = signal(this.opened);
  protected readonly repos = form(signal<RepoSettings[]>(this.opened.map((repo) => ({ ...repo }))), (p) =>
    applyEach(p, (repo) => {
      maxLength(repo.text, this.max, { message: `Keep it to ${this.max} characters.` });
      // Otherwise what is changed while saving would be lost when the dialog closes.
      readonly(repo.text, { when: ({ state }) => state.submitting() });
      // A select cannot be read-only.
      disabled(repo.base, { when: ({ state }) => state.submitting() });
    }),
  );
  protected readonly current = signal(this.dialogs.instructionsRepo() ?? this.repos[0]?.id().value());
  protected readonly shown = computed(() => [...this.repos].find((r) => r.id().value() === this.current()));

  /** What the repo on show can branch from. */
  private readonly reading = taskResource<Res<'repoBranches'> | null>({
    id: () => this.current(),
    empty: null,
    load: (repoId) => this.requests.run('repoBranches', { workspaceId: this.app.workspace()!.id, repoId }),
  });
  /** The base branch the repo had on opening stays first, so it can be chosen again, also while the others are not in. */
  protected readonly branches = computed(() => {
    const read = this.reading.value();
    const first = this.opened.find((r) => r.id === this.current())?.base ?? '';
    return [...new Set([first, ...(read?.branches ?? [])])].map((id) => ({
      id,
      label: branchLabel(id, read?.onOrigin),
    }));
  });
  protected readonly branchesNote = computed(() => {
    if (this.reading.value()) return '';
    return this.reading.failed() ? 'Branches could not be read' : 'Reading branches…';
  });

  private readonly changed = computed(() => {
    const saved = this.saved();
    return this.repos()
      .value()
      .flatMap((repo, at) => {
        const text = repo.text.trim() !== saved[at]?.text.trim();
        const base = repo.base !== saved[at]?.base;
        return text || base ? [{ ...repo, at, changes: { text, base } }] : [];
      });
  });
  protected readonly unsaved = computed(() => this.changed().length > 0);

  protected readonly save = async (): Promise<SendResult> => {
    const workspaceId = this.app.workspace()?.id;
    if (workspaceId === undefined) return;
    const done: string[] = [];
    const lines: string[] = [];
    const changed = this.changed();
    const keep = (at: number, part: Partial<RepoSettings>) =>
      this.saved.update((all) => all.map((was, i) => (i === at ? { ...was, ...part } : was)));
    for (const { id, name, text, base, at, changes } of changed) {
      try {
        if (changes.base) {
          await this.bridge.call('setRepoBase', { workspaceId, repoId: id, branch: base });
          keep(at, { base });
        }
        if (changes.text) {
          await this.bridge.call('setRepoInstructions', { workspaceId, repoId: id, text });
          keep(at, { text });
        }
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
    const onlyText = changed.every((repo) => !repo.changes.base);
    this.notifications.info(onlyText ? 'Instructions saved.' : 'Repo options saved.');
    this.shell().close();
  };
}
