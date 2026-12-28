import { Injector, Service, computed, inject, linkedSignal, signal, untracked } from '@angular/core';
import { form, validate } from '@angular/forms/signals';
import { Bridge } from '../../../core/backend/bridge';
import { RequestOf, ReplyOf } from '../../../core/backend/commands';
import { AppStore } from '../../../core/state/app-store';
import { lateFailure } from '../../../core/state/late-failure';
import { Preferences } from '../../../core/state/preferences';
import { Requests } from '../../../core/state/requests';
import { TaskResource, taskResource } from '../../../core/state/tasks/task-resource';
import { branchLabel } from '../../../shared/format/branch';
import { filledIn } from '../../../shared/ui/form/form';
import { taskPlan } from './task-plan';

type RepoBranches = ReplyOf<'repoBranches'>;

export type RepoUse = 'off' | 'edit' | 'read';
interface RepoChoice {
  id: string;
  name: string;
  use: RepoUse;
  /** The branch to start from. Empty for the default one, which a first commit may still change. */
  base: string;
  /** The branch to read a read-only repo from. Empty for its current folder. */
  readFrom: string;
}
interface NewTask {
  ticket: string;
  title: string;
  repos: RepoChoice[];
  designDir: string;
  database: boolean;
  /** The data source to use. Only asked when the Task gets the database tools. */
  dataSource: string;
}

/** What is filled in for a new Task, what it would create, and what is known about the repos it could use. The New task dialog provides it to its parts. */
@Service({ autoProvided: false })
export class NewTaskForm {
  private readonly app = inject(AppStore);
  private readonly bridge = inject(Bridge);
  private readonly requests = inject(Requests);
  private readonly preferences = inject(Preferences);
  private readonly injector = inject(Injector);
  private readonly failed = lateFailure();

  readonly fields = form(
    signal<NewTask>({
      ticket: '',
      title: '',
      repos: (this.app.workspace()?.repos ?? []).map(({ id, name }) => ({
        id,
        name,
        use: 'off',
        base: '',
        readFrom: '',
      })),
      designDir: '',
      database: false,
      dataSource: '',
    }),
    (path) => {
      filledIn(path.ticket, 'Enter a ticket id or a short name.');
      validate(path.repos, ({ value }) => {
        const edited = value().filter((repo) => repo.use === 'edit');
        if (!edited.length) return { kind: 'none', message: 'Choose Edit for at least one repo.' };
        const empty = edited.find((repo) => this.emptyOf(repo.id));
        return empty && { kind: 'empty', message: `${empty.name} needs a first commit before a task can edit it.` };
      });
    },
  );

  private readonly choices = computed(() => this.fields.repos().value());
  private readonly edited = computed(() => idsOf(this.choices(), 'edit'));
  /** The repo the agent starts in: the first one that was set to Edit, until another is chosen or it is no longer edited. */
  private readonly start = linkedSignal<string[], string>({
    source: this.edited,
    computation: (edited, before) => edited.find((id) => id === before?.value) ?? edited.at(0) ?? '',
  });
  readonly startsIn = this.start.asReadonly();

  /** The agent is not counted: that choice is remembered as soon as it is made. */
  readonly unsaved = computed(() => {
    const { ticket, title, repos, designDir, database, dataSource } = this.fields().value();
    const typed = [ticket, title, designDir, dataSource].some((text) => text.trim());
    return typed || database || repos.some((repo) => repo.use !== 'off');
  });

  readonly request = computed((): RequestOf<'planTask'> => {
    const { ticket, title, repos, designDir, database, dataSource } = this.fields().value();
    return {
      workspaceId: this.app.workspace()!.id,
      ticket,
      title,
      repoIds: this.edited(),
      primaryRepoId: this.start(),
      agent: this.preferences.agent(),
      readOnlyRepoIds: idsOf(repos, 'read'),
      designDir,
      ideDatabase: database,
      databaseHint: dataSource,
      baseBranches: Object.fromEntries(repos.filter((repo) => repo.base).map((repo) => [repo.id, repo.base])),
      readOnlyBranches: Object.fromEntries(
        repos.filter((repo) => repo.use === 'read' && repo.readFrom).map((repo) => [repo.id, repo.readFrom]),
      ),
    };
  });
  readonly plan = taskPlan(this.request);

  /** The branches of each repo that was set to Edit or Read only, by repo ID. */
  private readonly branches = signal<Partial<Record<string, TaskResource<RepoBranches | null>>>>({});
  private readonly fixing = signal('');
  /** The repo that is getting its first commit. */
  readonly committing = this.fixing.asReadonly();
  private readonly commitFailure = signal<{ repoId: string; message: string } | null>(null);

  startIn(repoId: string): void {
    this.start.set(repoId);
  }

  defaultBranch(repoId: string): string {
    return this.app.workspace()?.repos.find((repo) => repo.id === repoId)?.defaultBranch ?? '';
  }

  /** Every branch a read-only repo can be read from. */
  allBranches(repoId: string): string[] {
    return this.branches()[repoId]?.value()?.branches ?? [];
  }

  /** The branches to choose from besides the default one. */
  otherBranches(repoId: string): string[] {
    return this.allBranches(repoId).filter((branch) => branch !== this.defaultBranch(repoId));
  }

  branchLabel(repoId: string, branch: string): string {
    return branchLabel(branch, this.branches()[repoId]?.value()?.onOrigin);
  }

  /** Why the list is missing the branches, when it is. Empty once the others are in. */
  branchesNote(repoId: string): string {
    const reading = this.branches()[repoId];
    if (!reading || reading.value()) return '';
    return reading.failed() ? 'Branches could not be read' : 'Reading branches…';
  }

  /** An edited repo with no commits yet: a Task has nothing to branch from until someone makes the first commit. */
  emptyOf(repoId: string): { files: number } | null {
    const read = this.branches()[repoId]?.value();
    return this.edited().includes(repoId) && read?.empty ? { files: read.files } : null;
  }

  /** Reads what a repo can branch from, unless that is known. */
  needBranches(repoId: string): void {
    if (!untracked(this.branches)[repoId]?.value()) this.readBranches(repoId);
  }

  commitProblem(repoId: string): string | undefined {
    const failure = this.commitFailure();
    return failure?.repoId === repoId ? failure.message : undefined;
  }

  async firstCommit(repoId: string, includeFiles: boolean): Promise<void> {
    this.fixing.set(repoId);
    this.commitFailure.set(null);
    try {
      await this.bridge.call('makeFirstCommit', { workspaceId: this.app.workspace()!.id, repoId, includeFiles });
      [...this.fields.repos]
        .find((repo) => repo.id().value() === repoId)
        ?.base()
        .value.set('');
      this.readBranches(repoId);
      this.plan.refresh();
    } catch (error) {
      const failure = this.failed(error);
      if (failure) this.commitFailure.set({ repoId, message: failure.message });
    } finally {
      this.fixing.set('');
    }
  }

  private readBranches(repoId: string): void {
    const workspaceId = this.app.workspace()!.id;
    const reading = taskResource<RepoBranches | null>({
      id: () => repoId,
      empty: null,
      load: () => this.requests.run('repoBranches', { workspaceId, repoId }),
      injector: this.injector,
    });
    this.branches.update((all) => ({ ...all, [repoId]: reading }));
  }
}

function idsOf(repos: readonly RepoChoice[], use: RepoUse): string[] {
  return repos.filter((repo) => repo.use === use).map((repo) => repo.id);
}
