import { Component, DestroyRef, computed, inject, input, model, signal } from '@angular/core';
import { Tab, TabContent, TabList, TabPanel, Tabs } from '@angular/aria/tabs';
import { CommentDto, RepoChangesDto } from '../../../core/models/changes';
import { FileProgressDto, TaskDto } from '../../../core/models/task';
import { ChatStore } from '../../../core/state/chat/chat-store';
import { Clock } from '../../../core/state/clock';
import { Notifications } from '../../../core/state/notifications';
import { Preferences } from '../../../core/state/preferences';
import { Requests } from '../../../core/state/requests';
import { TaskNews } from '../../../core/state/tasks/task-news';
import { taskResource } from '../../../core/state/tasks/task-resource';
import { Changes } from '../../changes/changes';
import { Documents } from './documents';
import { Models } from '../models/models';
import { PanelGrip } from './panel-grip';
import { ProgressPanel } from './progress-panel';
import { ReposPanel } from './repos-panel';
import { ReviewPanel } from './review-panel';
import { RunPanel } from './run-panel';
import { Stats } from '../figures/stats';
import { Subagents } from './subagents';
import { fileProgress, isBeingTimed, planOf, planProgress } from './task-progress';
import { NotLoaded } from '../../../shared/ui/not-loaded';
import { Badge } from '../../../shared/ui/status/badge';

const SIDE_TABS = ['progress', 'changes', 'review', 'repos', 'docs', 'run', 'models', 'agents', 'stats'] as const;
export type SidePanelTab = (typeof SIDE_TABS)[number];

/** The panel beside a Task's chat. It reads what its tabs share, and what the numbers on them count, also while it is closed. */
@Component({
  selector: 'sy-side-panel',
  imports: [
    Badge,
    Changes,
    Documents,
    Models,
    NotLoaded,
    PanelGrip,
    ProgressPanel,
    ReposPanel,
    ReviewPanel,
    RunPanel,
    Stats,
    Subagents,
    Tab,
    TabContent,
    TabList,
    TabPanel,
    Tabs,
  ],
  templateUrl: './side-panel.html',
  styleUrl: './side-panel.css',
})
export class SidePanel {
  readonly task = input.required<TaskDto>();
  readonly open = input.required<boolean>();
  readonly tab = model.required<SidePanelTab>();

  private readonly requests = inject(Requests);
  private readonly notifications = inject(Notifications);
  private readonly chats = inject(ChatStore);

  protected readonly width = signal(inject(Preferences).panelWidth());

  private readonly taskId = computed(() => this.task().id);
  private readonly chat = computed(() => this.chats.of(this.taskId()));
  private readonly plan = computed(() => planOf(this.chat()));
  private readonly now = inject(Clock).everySecond(() => isBeingTimed(this.plan()));

  /** For what is read again as the agent works. */
  private readonly refreshes = this.requests.repeating();
  protected readonly changes = taskResource<RepoChangesDto[]>({
    id: this.taskId,
    empty: [],
    load: (taskId) => this.refreshes.run('getChanges', { taskId }),
  });
  protected readonly comments = taskResource<CommentDto[]>({
    id: this.taskId,
    empty: [],
    load: (taskId) => this.refreshes.run('getComments', { taskId }),
  });
  /** Read from ticket files or a spec in the worktree, but not when the agent has a plan of its own, and not before that is known. */
  protected readonly inFiles = taskResource<FileProgressDto | null>({
    id: () => (this.chat() && !this.plan().length ? this.taskId() : undefined),
    empty: null,
    load: (taskId) => this.refreshes.run('fileProgress', { taskId }),
  });

  protected readonly progress = computed(() => {
    const plan = this.plan();
    if (plan.length) return planProgress(plan, this.now(), this.chat()?.state === 'WAITING');
    const files = this.inFiles.value();
    return files?.steps.length ? fileProgress(files) : null;
  });

  protected readonly unsent = computed(() => this.comments.value().filter((comment) => !comment.sent).length);
  protected readonly reposRunning = computed(() => this.task().repos.filter((repo) => repo.running).length);
  protected readonly agentsRunning = computed(
    () =>
      (this.chat()?.items ?? []).filter(
        (item) => item.kind === 'tool' && item.subagent && item.status !== 'completed' && item.status !== 'failed',
      ).length,
  );

  constructor() {
    const news = inject(TaskNews);
    const forThisTask = (refresh: () => void) => (taskId: string) => {
      if (taskId === this.taskId()) refresh();
    };
    const stop = [
      news.on(
        'files',
        forThisTask(() => {
          this.changes.refresh();
          this.inFiles.refresh();
        }),
      ),
      news.on(
        'comments',
        forThisTask(() => this.comments.refresh()),
      ),
    ];
    inject(DestroyRef).onDestroy(() => stop.forEach((off) => off()));
  }

  protected show(tab: string | undefined): void {
    const known = SIDE_TABS.find((candidate) => candidate === tab);
    if (!known || known === this.tab()) return;
    this.tab.set(known);
    // The person may have ticked something off in the files, which nothing tells of.
    if (known === 'progress') this.inFiles.refresh();
  }

  /** For what was changed by hand in the IDE, which nothing tells of. */
  protected refresh(): void {
    this.changes.refresh();
    this.comments.refresh();
    this.inFiles.refresh();
  }

  protected readonly repoName = (id: string): string =>
    this.task().repos.find((repo) => repo.repoId === id)?.name ?? id;

  protected openDiff(repoId: string, path: string): void {
    this.requests.tell('openDiff', { taskId: this.taskId(), repoId, path });
  }

  protected async removeComment(id: string): Promise<void> {
    await this.requests.run('removeComment', { id });
    this.comments.refresh();
  }

  protected async sendReview(): Promise<void> {
    const sent = await this.requests.run('sendReview', { taskId: this.taskId() });
    if (sent)
      this.notifications.info(
        sent.via === 'chat'
          ? 'Sent to the agent in the chat.'
          : 'Typed into the agent terminal. Press Enter there to send.',
      );
    this.comments.refresh();
  }
}
