import { Injector, Service, inject, linkedSignal, signal, untracked } from '@angular/core';
import { FieldTree, form } from '@angular/forms/signals';
import { Bridge } from '../../../core/backend/bridge';
import { TaskDto, TaskRepoDto } from '../../../core/models/task';
import { AppStore } from '../../../core/state/app-store';
import { Notifications } from '../../../core/state/notifications';
import { Requests } from '../../../core/state/requests';
import { webAddress } from '../../../shared/ui/form/form';

/** How one repo is run. Several commands stand on lines of their own. */
export interface RunCommands {
  setup: string;
  command: string;
  url: string;
}
const FIELDS = ['setup', 'command', 'url'] as const;

/**
 * The run settings of each repo as they are on screen, saved or not, and what starts with them.
 * Every Task view has its own, so what is typed outlives a change of side tab or Task. The settings are the repo's, so all its Tasks share them.
 */
@Service({ autoProvided: false })
export class RunSettings {
  private readonly app = inject(AppStore);
  private readonly bridge = inject(Bridge);
  private readonly requests = inject(Requests);
  private readonly notifications = inject(Notifications);
  private readonly injector = inject(Injector);

  private readonly forms = new Map<string, FieldTree<RunCommands>>();
  /** Where the commands that nobody typed came from, by repo ID. */
  private readonly sources = signal<Partial<Record<string, string>>>({});
  private readonly looked = new Set<string>();

  saved(repoId: string): RunCommands {
    const repo = this.app.workspace()?.repos.find((repo) => repo.id === repoId);
    return {
      setup: repo?.setupCommand.trim() ?? '',
      command: repo?.runCommand.trim() ?? '',
      url: repo?.runUrl.trim() ?? '',
    };
  }

  /** The form for a repo, made when it is first asked for. */
  form(repoId: string): FieldTree<RunCommands> {
    const known = this.forms.get(repoId);
    if (known) return known;
    const made = untracked(() => this.makeForm(repoId));
    this.forms.set(repoId, made);
    return made;
  }

  private makeForm(repoId: string): FieldTree<RunCommands> {
    // What was typed or filled in stays when the plugin pushes other settings; the rest follows them.
    const commands = linkedSignal<RunCommands, RunCommands>({
      source: () => this.saved(repoId),
      computation: (saved, before) => {
        const now = { ...saved };
        for (const field of FIELDS)
          if (before && before.value[field] !== before.source[field]) now[field] = before.value[field];
        return now;
      },
      equal: (first, second) => FIELDS.every((field) => first[field] === second[field]),
    });
    return form(commands, (path) => webAddress(path.url), { injector: this.injector });
  }

  private current(repoId: string): RunCommands {
    return this.form(repoId)().value();
  }

  isUnsaved(repoId: string): boolean {
    const saved = this.saved(repoId);
    const now = this.current(repoId);
    return FIELDS.some((field) => now[field].trim() !== saved[field]);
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
    const able = task.repos.filter((repo) => this.canRun(repo));
    return able.find((repo) => repo.isPrimary) ?? able.at(0) ?? null;
  }

  /** Rejects when it could not be saved. What was typed stays. */
  async save(repoId: string): Promise<void> {
    if (!this.isUnsaved(repoId)) return;
    const { value } = this.form(repoId)();
    const sent = value();
    await this.bridge.call('setRepoRun', { workspaceId: this.app.workspace()!.id, repoId, ...sent });
    this.notifications.info('Run settings saved.');
    // The plugin tidies what it saves, so show that. What was typed while it was being saved is still unsaved.
    if (value() === sent) value.set(this.saved(repoId));
  }

  /** Fills in empty commands from what the project's own files suggest. They can be started straight away: starting saves them first. */
  async fillIn(taskId: string, repoId: string): Promise<void> {
    const key = taskId + '/' + repoId;
    if (this.looked.has(key) || this.saved(repoId).command) return;
    this.looked.add(key);
    const found = await this.requests.run('detectRun', { taskId, repoId });
    if (!found || this.saved(repoId).command || this.current(repoId).command) return;
    this.form(repoId)().value.update((now) => ({ ...now, command: found.command, url: found.url }));
    this.sources.update((all) => ({ ...all, [repoId]: found.source }));
  }

  /** Saves what was typed first. If that fails it rejects and nothing starts, as it would be the old commands. */
  async start(taskId: string, repoId: string, redoSetup = false): Promise<void> {
    await this.save(repoId);
    await this.requests.run('runRepo', { taskId, repoId, redoSetup });
  }

  /** The same from where the form is not on screen, so a failure is shown as a message. */
  startFromAfar(taskId: string, repoId: string): void {
    this.start(taskId, repoId).catch((error: unknown) => this.notifications.error((error as Error).message));
  }

  restart(taskId: string, repoId: string): void {
    this.requests.tell('restartRun', { taskId, repoId });
  }

  stop(taskId: string, repoId: string): void {
    this.requests.tell('stopRun', { taskId, repoId });
  }
}
