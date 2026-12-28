import { Component, computed, inject, linkedSignal, signal, viewChild } from '@angular/core';
import { FieldTree, FormField, LogicFn, applyWhen, form, pattern, readonly } from '@angular/forms/signals';
import { Bridge } from '../../core/backend/bridge';
import { FolderInfoDto } from '../../core/models/workspace';
import { AppStore } from '../../core/state/app-store';
import { Dialogs } from '../../core/state/layout/dialogs';
import { lateFailure } from '../../core/state/late-failure';
import { Requests } from '../../core/state/requests';
import { DialogShell } from '../../shared/ui/dialog/dialog-shell';
import { Field, FieldControl, FormProblems } from '../../shared/ui/form/field';
import { Form, SendResult, filledIn } from '../../shared/ui/form/form';
import { Choice, Segmented } from '../../shared/ui/form/segmented';

/** An existing folder (path and name), or a new project (projectName and parent). What was typed for one stays while the other is shown. */
interface NewRepo {
  mode: 'add' | 'new';
  path: string;
  name: string;
  /** Only asked when the folder needs a first commit. */
  includeFiles: boolean;
  projectName: string;
  parent: string;
}
const isMode =
  (mode: NewRepo['mode']): LogicFn<NewRepo, boolean> =>
  ({ value }) =>
    value().mode === mode;

@Component({
  selector: 'sy-repo-dialog',
  imports: [DialogShell, Form, Field, FieldControl, FormField, FormProblems, Segmented],
  templateUrl: './repo-dialog.html',
  styleUrl: '../../shared/ui/dialog/dialog-form.css',
  styles: `
    .rd-prep {
      margin-top: 12px;
      padding: 10px 12px;
      border: 1px solid var(--warn);
      border-radius: 10px;
      background: color-mix(in srgb, var(--warn) 10%, transparent);
      font-size: 12.5px;
      line-height: 1.5;
    }
    .rd-prep .mu {
      margin-top: 2px;
    }
    .rd-chk {
      display: flex;
      gap: 8px;
      align-items: flex-start;
      margin-top: 8px;
      font-size: 12.5px;
      cursor: pointer;
    }
    .rd-chk input {
      margin-top: 3px;
    }
  `,
})
export class RepoDialog {
  private readonly app = inject(AppStore);
  private readonly requests = inject(Requests);
  private readonly bridge = inject(Bridge);
  protected readonly dialogs = inject(Dialogs);
  private readonly failed = lateFailure();
  private readonly shell = viewChild.required(DialogShell);

  protected readonly modes: readonly Choice<NewRepo['mode']>[] = [
    { id: 'add', label: 'Existing folder' },
    { id: 'new', label: 'New project' },
  ];
  protected readonly repo = form(
    signal<NewRepo>({ mode: 'add', path: '', name: '', includeFiles: true, projectName: '', parent: '' }),
    (p) => {
      // Otherwise the answer about one folder could arrive with another one in the box.
      readonly(p.path, { when: ({ state }) => state.submitting() });
      applyWhen(p, isMode('add'), (existing) => filledIn(existing.path, 'Choose the folder to add.'));
      applyWhen(p, isMode('new'), (project) => {
        filledIn(project.projectName, 'Give the project a name.');
        pattern(project.projectName, /^[^\\/:*?"<>|]*$/, {
          message: 'A project name cannot contain \\ / : * ? " < > |',
        });
        filledIn(project.parent, 'Choose the folder to create it in.');
      });
    },
  );
  protected readonly unsaved = computed(() => {
    const { path, name, projectName, parent } = this.repo().value();
    return [path, name, projectName, parent].some((typed) => typed.trim());
  });

  private readonly path = computed(() => this.repo.path().value());
  /** Set when the chosen folder needs a repository or a first commit before it can be added. It is about that folder only. */
  protected readonly pending = linkedSignal<string, FolderInfoDto | null>({
    source: this.path,
    computation: () => null,
  });
  protected readonly target = computed(() => {
    const parent = this.repo.parent().value().trim();
    const name = this.repo.projectName().value().trim();
    return parent && name ? parent.replace(/[\\/]+$/, '') + (parent.includes('\\') ? '\\' : '/') + name : '';
  });
  protected readonly goLabel = computed(() => {
    if (this.repo().submitting()) return 'Working…';
    if (this.repo.mode().value() === 'new') return 'Create project';
    const p = this.pending();
    if (!p) return 'Add';
    const act = p.kind === 'not_git' ? 'Create repository' : 'Make first commit';
    return p.added ? act : act + ' and add';
  });

  protected async browse(folder: FieldTree<string>): Promise<void> {
    const r = await this.requests.run('pickFolder', {});
    if (r) folder().value.set(r.path);
  }

  protected readonly add = async (): Promise<SendResult> => {
    const { mode, path, name, projectName, parent } = this.repo().value();
    const workspaceId = this.app.workspace()!.id;
    try {
      if (mode === 'new') {
        await this.bridge.call('createProject', { workspaceId, parent: parent.trim(), name: projectName.trim() });
        this.shell().close();
        return;
      }
      if (!this.pending()) {
        const info = await this.bridge.call('inspectFolder', { workspaceId, path: path.trim() });
        if (info.kind === 'missing') return { message: 'That folder does not exist.', field: this.repo.path };
        if (info.kind === 'ready' && info.added)
          return { message: `That folder is already in this workspace as ${info.added}.`, field: this.repo.path };
        if (info.kind !== 'ready') {
          this.repo.includeFiles().value.set(info.files > 0);
          this.pending.set(info);
          return;
        }
      }
      const p = this.pending();
      const includeFiles = !!p && p.files > 0 && this.repo.includeFiles().value();
      await this.bridge.call('addRepo', { workspaceId, path: path.trim(), name, prepare: !!p, includeFiles });
      this.shell().close();
    } catch (e) {
      return this.failed(e);
    }
  };
}
