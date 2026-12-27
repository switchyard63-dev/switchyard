import { Component, computed, effect, inject, signal } from '@angular/core';
import { Changes } from '../changes/changes';
import { STATUS_NAME, statusCounts, totals } from '../changes/change-groups';
import { Notifications } from '../../core/state/notifications';
import { ReplyOrder } from '../../core/backend/reply-order';
import { LayoutStore } from '../../core/state/layout-store';
import { AppStore } from '../../core/state/app-store';
import { Requests } from '../../core/state/requests';
import { RepoChangesDto } from '../../core/models/changes';
import { TaskDto, TaskRepoDto } from '../../core/models/task';

/**
 * Reviews: every Task that is not finished, with what each repo would send for review. Push sends the Task's branch (named after its title)
 * to origin and GitLab opens the merge request; Switchyard never merges into the base branch itself.
 */
@Component({
  selector: 'sy-reviews',
  imports: [Changes],
  template: ` <div class="page">
    <div class="pg wide">
      <div class="pgh">
        <h1>Reviews · {{ app.workspace()?.name ?? 'Project' }}</h1>
        <span class="chip">{{ tasks().length }} open</span>
      </div>
      <div class="mu" style="margin-bottom:12px">
        Push sends each repo's branch to origin and GitLab creates the merge request. You confirm and merge it in
        GitLab; this page never merges into develop.
      </div>
      @if (!tasks().length) {
        <div class="empty">No open tasks to review.</div>
      }
      @for (t of tasks(); track t.id) {
        <div class="rvw" [class.on]="t.id === layout.focused()">
          <div class="rvw-h">
            <div>
              <b>{{ t.ticket }} {{ t.title }}</b>
              <div class="mu mono">{{ t.branch }}</div>
              @if (total(t.id); as x) {
                <div class="rvw-tot">
                  <b>{{ x.n }}</b> {{ x.n === 1 ? 'file' : 'files' }} changed in {{ x.repos }}
                  {{ x.repos === 1 ? 'repo' : 'repos' }} <span class="pl">+{{ x.added }}</span
                  ><span class="mi">-{{ x.removed }}</span>
                  @for (s of x.by; track s.k) {
                    <span [class]="'L ' + s.k">{{ s.n }} {{ STATUS[s.k]?.toLowerCase() ?? s.k }}</span>
                  }
                </div>
              }
            </div>
            <span class="pill" [class.g]="stateOf(t) === 'Merged'" [class.w]="stateOf(t) === 'In review'">{{
              stateOf(t)
            }}</span>
          </div>
          @for (r of t.repos; track r.repoId) {
            <div class="rvw-r">
              <div class="rvw-rh">
                <b>{{ r.name }}</b>
                <span class="mu mono">{{ t.branch }} → {{ r.baseBranch }}</span>
                <span class="mu">{{ summary(t.id, r) }}</span>
                <span class="sp"></span>
                <span class="pill" [class.g]="repoState(r) === 'Merged'" [class.w]="repoState(r) === 'Pushed'">{{
                  repoState(r)
                }}</span>
              </div>
              @if (files(t.id, r.repoId).length) {
                <div class="rvw-ch">
                  <sy-changes
                    [bare]="true"
                    [changes]="repoChanges()[t.id + '|' + r.repoId]"
                    [repoName]="repoName"
                    (open)="openDiff(t.id, $event.repoId, $event.path)"
                  />
                </div>
              }
              @if (r.pushed && !r.merged) {
                <div class="bar" style="margin-top:6px">
                  @if (r.mrUrl) {
                    <button
                      class="ghost"
                      (click)="requests.run('openMergeRequest', { taskId: t.id, repoId: r.repoId })"
                    >
                      Open merge request ↗
                    </button>
                  } @else {
                    <span class="mu">Pushed. GitLab printed no merge request link; open the repo in GitLab.</span>
                  }
                  <span class="sp"></span>
                  <button
                    class="ghost"
                    title="Merge the latest {{ r.baseBranch }} into this branch"
                    (click)="update(t, r)"
                  >
                    Update from {{ r.baseBranch }}
                  </button>
                  <button class="ghost" [title]="'Mark merged when the check cannot see it'" (click)="markMerged(t, r)">
                    {{ sure() === t.id + r.repoId ? 'Sure?' : 'Mark merged' }}
                  </button>
                </div>
              } @else if (!r.merged) {
                <div class="bar" style="margin-top:6px">
                  <span class="sp"></span
                  ><button
                    class="ghost"
                    title="Merge the latest {{ r.baseBranch }} into this branch"
                    (click)="update(t, r)"
                  >
                    Update from {{ r.baseBranch }}
                  </button>
                </div>
              }
              @if (note(t.id, r.repoId); as n) {
                <div class="rvw-n" [class.err]="isBad(t.id, r.repoId)">{{ n }}</div>
              }
            </div>
          }
          <div class="rvw-f2">
            <label class="k">Commit message and merge request title</label>
            <input #msg class="w" [value]="message(t)" (input)="setMessage(t.id, msg.value)" />
            <div class="bar" style="margin-top:8px">
              <label class="mu"
                ><input
                  #squashBox
                  type="checkbox"
                  [checked]="squash()[t.id]"
                  (change)="setSquash(t.id, squashBox.checked)"
                />
                Squash into one commit (before the first push only)</label
              >
              <span class="sp"></span>
              <button class="out" [disabled]="busy()[t.id] || !anyPushed(t)" (click)="check(t)">
                Check merge status
              </button>
              <button class="pri" [disabled]="busy()[t.id] || allMerged(t)" (click)="push(t)">
                {{ busy()[t.id] ? 'Working…' : anyPushed(t) ? 'Push again' : 'Push for review' }}
              </button>
            </div>
          </div>
        </div>
      }
    </div>
  </div>`,
})
export class Reviews {
  protected readonly app = inject(AppStore);
  protected readonly requests = inject(Requests);
  protected readonly layout = inject(LayoutStore);
  private readonly notifications = inject(Notifications);
  readonly tasks = computed(() =>
    this.app
      .tasks()
      .filter((t) => t.repos.length && t.status !== 'DONE')
      .sort((a, b) => Number(b.id === this.layout.focused()) - Number(a.id === this.layout.focused())),
  );
  readonly changes = signal<Record<string, RepoChangesDto[]>>({});
  /** One single-repo list per task and repo, so each repo block can show its files in the chosen layout. Kept stable between refreshes. */
  readonly repoChanges = computed(() => {
    const out: Record<string, RepoChangesDto[]> = {};
    for (const [taskId, list] of Object.entries(this.changes()))
      for (const c of list) out[taskId + '|' + c.repoId] = [c];
    return out;
  });
  readonly repoName = (id: string) => this.app.workspace()?.repos.find((r) => r.id === id)?.name ?? id;
  readonly msgs = signal<Record<string, string>>({});
  readonly squash = signal<Record<string, boolean>>({});
  readonly notes = signal<Record<string, { text: string; bad: boolean }>>({});
  /** Tasks with a push or a check under way. Several can run at once, and each ends on its own. */
  readonly busy = signal<Record<string, boolean>>({});
  private setBusy(id: string, v: boolean) {
    this.busy.update((m) => ({ ...m, [id]: v }));
  }
  readonly sure = signal('');
  /** What each task's repos looked like, so a state push that moved nothing here can be told from one that did. */
  private readonly countKeys = computed(
    () =>
      new Map(
        this.tasks().map((t) => [
          t.id,
          t.repos.map((r) => `${r.repoId}:${r.changed}/${r.ahead}/${!!r.pushed}/${r.merged}`).join(),
        ]),
      ),
  );
  private readonly loadedKeys = new Map<string, string>();

  constructor() {
    // Files change as the agent works, and state is pushed several times a second; ask again only for a task that is new or whose counts moved.
    effect(() => {
      for (const [id, key] of this.countKeys())
        if (this.loadedKeys.get(id) !== key) {
          this.loadedKeys.set(id, key);
          void this.load(id); // shows its own error
        }
    });
  }

  private readonly order = new ReplyOrder();
  async load(id: string) {
    const isNewest = this.order.ask(id);
    const c = await this.requests.run('getChanges', { taskId: id });
    if (c && isNewest()) this.changes.update((m) => ({ ...m, [id]: c }));
  }
  readonly STATUS = STATUS_NAME;
  /** Everything the task has changed, across all of its repos. Null while nothing has changed. */
  total(taskId: string) {
    const list = this.changes()[taskId] ?? [],
      all = list.flatMap((c) => c.files),
      t = totals(all);
    return t.n ? { ...t, repos: list.filter((c) => c.files.length).length, by: statusCounts(all) } : null;
  }
  files(taskId: string, repoId: string) {
    return this.changes()[taskId]?.find((c) => c.repoId === repoId)?.files ?? [];
  }
  summary(taskId: string, r: TaskRepoDto) {
    const f = this.files(taskId, r.repoId);
    const a = f.reduce((n, x) => n + x.added, 0),
      d = f.reduce((n, x) => n + x.removed, 0);
    return f.length
      ? f.length + (f.length === 1 ? ' file' : ' files') + ' · +' + a + ' −' + d
      : r.merged
        ? ''
        : 'no file changes';
  }
  repoState(r: TaskRepoDto) {
    return r.merged
      ? r.pushed
        ? 'Merged'
        : 'No changes'
      : r.pushed
        ? 'Pushed'
        : r.changed > 0 || r.ahead > 0 || r.uncommitted
          ? 'Not pushed'
          : 'No changes';
  }
  stateOf(t: TaskDto) {
    return t.repos.every((r) => r.merged) ? 'Merged' : t.repos.some((r) => r.pushed) ? 'In review' : 'Not pushed';
  }
  anyPushed(t: TaskDto) {
    return t.repos.some((r) => r.pushed && !r.merged);
  }
  allMerged(t: TaskDto) {
    return t.repos.every((r) => r.merged);
  }
  message(t: TaskDto) {
    return this.msgs()[t.id] ?? `${t.ticket} ${t.title}`.trim();
  }
  setMessage(id: string, v: string) {
    this.msgs.update((m) => ({ ...m, [id]: v }));
  }
  setSquash(id: string, v: boolean) {
    this.squash.update((m) => ({ ...m, [id]: v }));
  }
  note(taskId: string, repoId: string) {
    return this.notes()[taskId + repoId]?.text ?? '';
  }
  isBad(taskId: string, repoId: string) {
    return !!this.notes()[taskId + repoId]?.bad;
  }
  private setNote(taskId: string, repoId: string, text: string, bad = false) {
    this.notes.update((m) => ({ ...m, [taskId + repoId]: { text, bad } }));
  }
  openDiff(taskId: string, repoId: string, path: string) {
    this.requests.tell('openDiff', { taskId, repoId, path });
  }

  async push(t: TaskDto) {
    this.setBusy(t.id, true);
    const r = await this.requests.run('reviewPush', {
      taskId: t.id,
      message: this.message(t),
      squash: !!this.squash()[t.id],
    });
    this.setBusy(t.id, false);
    for (const x of r?.results ?? []) {
      const bad = x.outcome === 'FAILED' || x.outcome === 'NO_REMOTE';
      this.setNote(
        t.id,
        x.repoId,
        x.outcome === 'PUSHED'
          ? x.url
            ? 'Pushed. Merge request created.'
            : x.message
          : x.outcome === 'NOTHING_TO_PUSH'
            ? 'No changes in this repo, nothing to push.'
            : x.message,
        bad,
      );
    }
    await this.load(t.id);
  }
  async check(t: TaskDto) {
    this.setBusy(t.id, true);
    const r = await this.requests.run('reviewCheck', { taskId: t.id });
    this.setBusy(t.id, false);
    // A failed check says so itself; "Not merged yet" would replace that with a guess.
    if (r) this.notifications.info(r.done ? 'Everything has merged. Task done.' : 'Not merged yet.');
  }
  async update(t: TaskDto, r: TaskRepoDto) {
    const x = await this.requests.run('reviewUpdate', {
      taskId: t.id,
      repoId: r.repoId,
    });
    if (x)
      this.setNote(
        t.id,
        r.repoId,
        x.message + (x.conflictFiles?.length ? ' ' + x.conflictFiles.join(', ') : ''),
        x.outcome === 'CONFLICT' || x.outcome === 'FAILED',
      );
    await this.load(t.id);
  }
  async markMerged(t: TaskDto, r: TaskRepoDto) {
    const key = t.id + r.repoId;
    if (this.sure() !== key) {
      this.sure.set(key);
      return;
    }
    this.sure.set('');
    await this.requests.run('reviewMarkMerged', { taskId: t.id, repoId: r.repoId });
  }
}
