import { Service, inject, signal } from '@angular/core';
import { TaskDto, TaskRepoDto } from '../../core/models/task';
import { AppStore } from '../../core/state/app-store';
import { Requests } from '../../core/state/requests';

/** How one repo is run. Several commands stand on lines of their own. */
export interface RunCommands {
  setup: string;
  command: string;
  url: string;
}

/**
 * The run settings of each repo as they are on screen, saved or not, and what starts with them.
 * Every Task view has its own, so what is typed outlives a change of side tab or Task. The settings are the repo's, so all its Tasks share them.
 */
@Service({ autoProvided: false })
export class RunSettings {
  private readonly app = inject(AppStore);
  private readonly requests = inject(Requests);

  /** What was typed or filled in and is not saved yet, by repo ID. */
  private readonly drafts = signal<Partial<Record<string, Partial<RunCommands>>>>({});
  /** Where the commands that nobody typed came from, by repo ID. */
  private readonly sources = signal<Partial<Record<string, string>>>({});
  private readonly looked = new Set<string>();

  saved(repoId: string): RunCommands {
    const repo = this.app.workspace()?.repos.find((r) => r.id === repoId);
    return {
      setup: repo?.setupCommand.trim() ?? '',
      command: repo?.runCommand.trim() ?? '',
      url: repo?.runUrl.trim() ?? '',
    };
  }

  current(repoId: string): RunCommands {
    return { ...this.saved(repoId), ...this.drafts()[repoId] };
  }

  edit(repoId: string, change: Partial<RunCommands>): void {
    this.drafts.update((all) => ({ ...all, [repoId]: { ...all[repoId], ...change } }));
  }

  isUnsaved(repoId: string): boolean {
    const saved = this.saved(repoId);
    const now = this.current(repoId);
    return (['setup', 'command', 'url'] as const).some((field) => now[field].trim() !== saved[field]);
  }

  /** The file the commands were filled in from, if they were. */
  sourceOf(repoId: string): string | null {
    return this.sources()[repoId] ?? null;
  }

  /** Whether there is anything to start. */
  canRun(repo: TaskRepoDto): boolean {
    return !repo.merged && !!this.current(repo.repoId).command.trim();
  }

  /** The repo that Run in the header is about: the primary one if it has a command, otherwise the first that does. */
  mainRepo(task: TaskDto): TaskRepoDto | null {
    const able = task.repos.filter((r) => this.canRun(r));
    return able.find((r) => r.isPrimary) ?? able.at(0) ?? null;
  }

  /** Returns false when it could not be saved. The error is shown, and what was typed stays. */
  async save(repoId: string): Promise<boolean> {
    const workspaceId = this.app.workspace()?.id;
    if (workspaceId === undefined) return false;
    const sent = this.drafts()[repoId];
    const payload = { workspaceId, repoId, ...this.current(repoId) };
    if (!(await this.requests.run('setRepoRun', payload, 'Run settings saved.'))) return false;
    // What was typed while it was being saved is still unsaved.
    this.drafts.update((all) => (all[repoId] === sent ? { ...all, [repoId]: undefined } : all));
    return true;
  }

  /** Fills in empty commands from what the project's own files suggest. They can be started straight away: starting saves them first. */
  async fillIn(taskId: string, repoId: string): Promise<void> {
    const key = taskId + '/' + repoId;
    if (this.looked.has(key) || this.saved(repoId).command) return;
    this.looked.add(key);
    const found = await this.requests.run('detectRun', { taskId, repoId });
    if (!found || this.saved(repoId).command || this.drafts()[repoId]?.command !== undefined) return;
    this.edit(repoId, { command: found.command, url: found.url });
    this.sources.update((all) => ({ ...all, [repoId]: found.source }));
  }

  /** Saves what was typed first. If that fails nothing starts, as it would be the old commands. */
  async start(taskId: string, repoId: string, redoSetup = false): Promise<void> {
    if (this.isUnsaved(repoId) && !(await this.save(repoId))) return;
    await this.requests.run('runRepo', { taskId, repoId, redoSetup });
  }

  restart(taskId: string, repoId: string): void {
    this.requests.tell('restartRun', { taskId, repoId });
  }

  stop(taskId: string, repoId: string): void {
    this.requests.tell('stopRun', { taskId, repoId });
  }
}
