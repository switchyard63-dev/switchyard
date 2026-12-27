import { Component, computed, inject, linkedSignal, signal, viewChild } from '@angular/core';
import { FieldTree, FormField, LogicFn, applyWhen, form, pattern, readonly } from '@angular/forms/signals';
import { Bridge } from '../../core/backend/bridge';
import { FolderInfoDto } from '../../core/models/workspace';
import { AppStore } from '../../core/state/app-store';
import { Dialogs } from '../../core/state/dialogs';
import { lateFailure } from '../../core/state/late-failure';
import { Requests } from '../../core/state/requests';
import { DialogShell } from '../../shared/ui/dialog-shell';
import { Field, FieldControl, FormProblems } from '../../shared/ui/field';
import { Form, SendResult, filledIn } from '../../shared/ui/form';
import { Choice, Segmented } from '../../shared/ui/segmented';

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
  template: `<sy-dialog-shell #shell heading="Add repo" [unsaved]="unsaved" (closed)="dialogs.close()">
    <form [syForm]="repo" [send]="add">
      <div class="bar">
        <sy-segmented look="pill" label="What to add" [options]="modes" [formField]="repo.mode" />
      </div>
      @if (repo.mode().value() === 'add') {
        <div class="sub">Pick the folder of a project. If it is not a git repository yet, you can create one here.</div>
        <sy-field label="Folder path">
          <div class="bar">
            <!-- eslint-disable-next-line @angular-eslint/template/no-autofocus -->
            <input syControl class="w sp" autofocus placeholder="Folder path" [formField]="repo.path" />
            <button type="button" class="out" (click)="browse(repo.path)">Browse…</button>
          </div>
        </sy-field>
        <sy-field label="Name (optional)"><input syControl class="w" [formField]="repo.name" /></sy-field>
        @if (pending(); as p) {
          <div class="rd-prep">
            @if (p.added) {
              <b role="alert"
                >{{ p.added }} is already in this workspace, but it
                {{ p.kind === 'not_git' ? 'is not a git repository' : 'has no commits' }} yet.</b
              >
              <div class="mu">
                That is why tasks cannot start in it. Switchyard can
                {{ p.kind === 'not_git' ? 'create the repository' : 'make the first commit' }} now and fix the repo,
                without adding it twice.
              </div>
            } @else if (p.kind === 'not_git') {
              <b role="alert">This folder is not a git repository yet.</b>
              <div class="mu">
                Switchyard needs git so each task can work on its own branch. It can create the repository here, on a
                branch called main.
              </div>
            } @else {
              <b role="alert">This repository has no commits yet.</b>
              <div class="mu">
                A task branches from a commit, so there has to be a first one. Switchyard can make it now.
              </div>
            }
            @if (p.files > 0) {
              <label class="rd-chk"
                ><input type="checkbox" [formField]="repo.includeFiles" />
                <span
                  >Put the {{ p.files }} {{ p.files === 1 ? 'file or folder' : 'files and folders' }} already here in
                  the first commit
                  @if (!p.hasGitignore) {
                    <span class="mu">
                      (a starter .gitignore is added so node_modules, build output and .env stay out)</span
                    >
                  } @else {
                    <span class="mu"> (your .gitignore is respected)</span>
                  }
                </span></label
              >
            }
          </div>
        }
      } @else {
        <div class="sub">Creates a new folder with git set up and a first commit, then adds it.</div>
        <sy-field label="Project name"
          ><input syControl class="w" placeholder="my-new-app" [formField]="repo.projectName"
        /></sy-field>
        <sy-field label="Create it inside">
          <div class="bar">
            <input
              syControl
              class="w sp"
              placeholder="Parent folder, for example C:\\Projects"
              [formField]="repo.parent"
            />
            <button type="button" class="out" (click)="browse(repo.parent)">Browse…</button>
          </div>
        </sy-field>
        @if (target()) {
          <div class="mu mono above">{{ target() }}</div>
        }
      }
      <sy-form-problems />
      <div class="bar buttons">
        <span class="sp"></span><button type="button" (click)="shell.close()">Cancel</button>
        <button type="submit" class="pri" [disabled]="repo().submitting()">{{ goLabel() }}</button>
      </div>
    </form>
  </sy-dialog-shell>`,
  styleUrl: '../../shared/ui/dialog-form.css',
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
