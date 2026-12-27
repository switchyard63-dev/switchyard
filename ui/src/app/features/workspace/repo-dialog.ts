import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { DialogShell } from '../../shared/ui/dialog-shell';
import { Choice, Segmented } from '../../shared/ui/segmented';
import { AppStore } from '../../core/state/app-store';
import { Requests } from '../../core/state/requests';
import { Bridge } from '../../core/backend/bridge';
import { Dialogs } from '../../core/state/dialogs';
import { FolderInfoDto } from '../../core/models/workspace';

@Component({
  selector: 'sy-repo-dialog',
  imports: [DialogShell, Segmented],
  template: `<sy-dialog-shell #shell heading="Add repo" [unsaved]="unsaved" (closed)="closed()">
    <div class="bar">
      <sy-segmented
        look="pill"
        label="What to add"
        [options]="modes"
        [value]="mode()"
        (valueChange)="setMode($event)"
      />
    </div>
    @if (mode() === 'add') {
      <div class="sub">Pick the folder of a project. If it is not a git repository yet, you can create one here.</div>
      <div class="bar">
        <!-- eslint-disable @angular-eslint/template/no-autofocus -->
        <input
          class="w sp"
          autofocus
          aria-label="Folder path"
          placeholder="Folder path"
          [value]="path()"
          (input)="onPath($event)"
        /><!-- eslint-enable @angular-eslint/template/no-autofocus -->
        <button class="out" (click)="browse()">Browse…</button>
      </div>
      <label class="k" for="repo-name">Name (optional)</label
      ><input id="repo-name" class="w" [value]="name()" (input)="name.set(val($event))" />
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
              ><input type="checkbox" [checked]="includeFiles()" (change)="includeFiles.set(!includeFiles())" />
              <span
                >Put the {{ p.files }} {{ p.files === 1 ? 'file or folder' : 'files and folders' }} already here in the
                first commit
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
      <label class="k" for="repo-project">Project name</label
      ><input
        id="repo-project"
        class="w"
        placeholder="my-new-app"
        [value]="projectName()"
        (input)="projectName.set(val($event))"
      />
      <label class="k" for="repo-parent">Create it inside</label>
      <div class="bar">
        <input
          id="repo-parent"
          class="w sp"
          placeholder="Parent folder, for example C:\\Projects"
          [value]="parent()"
          (input)="parent.set(val($event))"
        />
        <button class="out" (click)="browseParent()">Browse…</button>
      </div>
      @if (target()) {
        <div class="mu mono above">{{ target() }}</div>
      }
    }
    @if (error()) {
      <div class="err" role="alert">{{ error() }}</div>
    }
    <div class="bar buttons">
      <span class="sp"></span><button (click)="shell.close()">Cancel</button>
      <button class="pri" [disabled]="busy() || !canGo()" (click)="save()">{{ goLabel() }}</button>
    </div>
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
  private readonly dialogs = inject(Dialogs);
  protected readonly modes: readonly Choice<'add' | 'new'>[] = [
    { id: 'add', label: 'Existing folder' },
    { id: 'new', label: 'New project' },
  ];
  mode = signal<'add' | 'new'>('add');
  path = signal('');
  name = signal('');
  error = signal('');
  busy = signal(false);
  /** Set when the chosen folder needs a repository or a first commit before it can be added. */
  pending = signal<FolderInfoDto | null>(null);
  includeFiles = signal(true);
  projectName = signal('');
  parent = signal('');
  readonly target = computed(() => {
    const p = this.parent().trim(),
      n = this.projectName().trim();
    return p && n ? p.replace(/[\\/]+$/, '') + (p.includes('\\') ? '\\' : '/') + n : '';
  });
  val(e: Event) {
    return (e.target as HTMLInputElement).value;
  }
  readonly unsaved = computed(() =>
    [this.path(), this.name(), this.projectName(), this.parent()].some((typed) => typed.trim()),
  );
  private readonly shell = viewChild.required(DialogShell);
  closed() {
    this.dialogs.close();
  }
  setMode(m: 'add' | 'new') {
    this.mode.set(m);
    this.error.set('');
  }
  onPath(e: Event) {
    this.path.set(this.val(e));
    this.pending.set(null);
    this.error.set('');
  }
  async browse() {
    const r = await this.requests.run('pickFolder', {});
    if (r) {
      this.path.set(r.path);
      this.pending.set(null);
      this.error.set('');
    }
  }
  async browseParent() {
    const r = await this.requests.run('pickFolder', {});
    if (r) this.parent.set(r.path);
  }
  canGo() {
    return this.mode() === 'add' ? !!this.path().trim() : !!this.projectName().trim() && !!this.parent().trim();
  }
  goLabel() {
    if (this.busy()) return 'Working…';
    if (this.mode() === 'new') return 'Create project';
    const p = this.pending();
    if (!p) return 'Add';
    const act = p.kind === 'not_git' ? 'Create repository' : 'Make first commit';
    return p.added ? act : act + ' and add';
  }
  async save() {
    this.error.set('');
    this.busy.set(true);
    try {
      const ws = this.app.workspace()!.id;
      if (this.mode() === 'new') {
        await this.bridge.call('createProject', {
          workspaceId: ws,
          parent: this.parent().trim(),
          name: this.projectName().trim(),
        });
        this.shell().close();
        return;
      }
      if (!this.pending()) {
        const info = await this.bridge.call('inspectFolder', {
          workspaceId: ws,
          path: this.path().trim(),
        });
        if (info.kind === 'missing') {
          this.error.set('That folder does not exist.');
          return;
        }
        if (info.kind === 'ready' && info.added) {
          this.error.set('That folder is already in this workspace as ' + info.added + '.');
          return;
        }
        if (info.kind !== 'ready') {
          this.includeFiles.set(info.files > 0);
          this.pending.set(info);
          return;
        }
      }
      const p = this.pending();
      await this.bridge.call('addRepo', {
        workspaceId: ws,
        path: this.path().trim(),
        name: this.name(),
        prepare: !!p,
        includeFiles: !!p && p.files > 0 && this.includeFiles(),
      });
      this.shell().close();
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.busy.set(false);
    }
  }
}
