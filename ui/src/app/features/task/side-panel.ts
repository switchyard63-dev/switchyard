import { Component, DestroyRef, computed, effect, inject, input, linkedSignal, model, signal } from '@angular/core';
import { Tab, TabContent, TabList, TabPanel, Tabs } from '@angular/aria/tabs';
import { ReplyOrder } from '../../core/backend/reply-order';
import { CommentDto, RepoChangesDto } from '../../core/models/changes';
import { FileProgressDto, TaskDto } from '../../core/models/task';
import { ChatStore } from '../../core/state/chat-store';
import { Clock } from '../../core/state/clock';
import { Notifications } from '../../core/state/notifications';
import { Preferences } from '../../core/state/preferences';
import { Requests } from '../../core/state/requests';
import { Changes } from '../changes/changes';
import { Documents } from './documents';
import { Models } from './models';
import { PanelGrip } from './panel-grip';
import { ProgressPanel } from './progress-panel';
import { ReposPanel } from './repos-panel';
import { ReviewPanel } from './review-panel';
import { RunPanel } from './run-panel';
import { Stats } from './stats';
import { Subagents } from './subagents';
import { fileProgress, isBeingTimed, planOf, planProgress } from './task-progress';
import { Badge } from '../../shared/ui/badge';

const SIDE_TABS = ['progress', 'changes', 'review', 'repos', 'docs', 'run', 'models', 'agents', 'stats'] as const;
export type SidePanelTab = (typeof SIDE_TABS)[number];

/** How long the chat has to be quiet before the files are searched for progress again. */
const FILES_AFTER = 350;

/** The panel beside a Task's chat. It reads what its tabs share, and what the numbers on them count, also while it is closed. */
@Component({
  selector: 'sy-side-panel',
  imports: [
    Badge,
    Changes,
    Documents,
    Models,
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
  /** For what is read again on every push. */
  private readonly refreshes = this.requests.repeating();
  private readonly chats = inject(ChatStore);
  private readonly order = new ReplyOrder();

  protected readonly width = signal(inject(Preferences).panelWidth());

  private readonly taskId = computed(() => this.task().id);
  // Emptied when the Task changes, so one Task's data never stands in for another's while that loads.
  protected readonly changes = linkedSignal<string, RepoChangesDto[]>({ source: this.taskId, computation: () => [] });
  protected readonly comments = linkedSignal<string, CommentDto[]>({ source: this.taskId, computation: () => [] });
  /** Read from ticket files or a spec in the worktree. Only used while the agent has sent no plan. */
  private readonly inFiles = linkedSignal<string, FileProgressDto | null>({
    source: this.taskId,
    computation: () => null,
  });

  private readonly chat = computed(() => this.chats.of(this.taskId()));
  private readonly plan = computed(() => planOf(this.chat()));
  private readonly now = inject(Clock).everySecond(computed(() => isBeingTimed(this.plan())));
  protected readonly progress = computed(() => {
    const plan = this.plan();
    if (plan.length) return planProgress(plan, this.now(), this.chat()?.state === 'WAITING');
    const files = this.inFiles();
    return files?.steps.length ? fileProgress(files) : null;
  });

  protected readonly unsent = computed(() => this.comments().filter((c) => !c.sent).length);
  protected readonly reposRunning = computed(() => this.task().repos.filter((r) => r.running).length);
  protected readonly agentsRunning = computed(
    () =>
      (this.chat()?.items ?? []).filter(
        (i) => i.kind === 'tool' && i.subagent && i.status !== 'completed' && i.status !== 'failed',
      ).length,
  );

  /** Changes when the agent may have changed the files that progress is read from. */
  private readonly work = computed(() => {
    const chat = this.chat();
    return [this.taskId(), chat?.state, chat?.items.length, this.plan().length > 0].join(':');
  });

  constructor() {
    let waiting: ReturnType<typeof setTimeout> | undefined;
    inject(DestroyRef).onDestroy(() => clearTimeout(waiting));
    effect(() => {
      this.work();
      this.tab();
      clearTimeout(waiting);
      waiting = setTimeout(() => void this.readFiles(), FILES_AFTER); // shows its own error
    });
    effect(() => {
      this.task(); // reload whenever the live state changes
      void this.load(); // shows its own errors
    });
  }

  protected show(tab: string | undefined): void {
    const known = SIDE_TABS.find((t) => t === tab);
    if (known) this.tab.set(known);
  }

  protected readonly repoName = (id: string): string => this.task().repos.find((r) => r.repoId === id)?.name ?? id;

  protected openDiff(repoId: string, path: string): void {
    this.requests.tell('openDiff', { taskId: this.taskId(), repoId, path });
  }

  protected async removeComment(id: string): Promise<void> {
    await this.requests.run('removeComment', { id });
    await this.load();
  }

  protected async sendReview(): Promise<void> {
    const sent = await this.requests.run('sendReview', { taskId: this.taskId() });
    if (sent)
      this.notifications.info(
        sent.via === 'chat'
          ? 'Sent to the agent in the chat.'
          : 'Typed into the agent terminal. Press Enter there to send.',
      );
    await this.load();
  }

  protected async load(): Promise<void> {
    const taskId = this.taskId();
    const newestChanges = this.order.ask('changes ' + taskId);
    const changes = await this.refreshes.run('getChanges', { taskId });
    if (this.taskId() !== taskId) return;
    if (newestChanges()) this.changes.set(changes ?? []);
    const newestComments = this.order.ask('comments ' + taskId);
    const comments = await this.refreshes.run('getComments', { taskId });
    if (this.taskId() === taskId && newestComments()) this.comments.set(comments ?? []);
  }

  private async readFiles(): Promise<void> {
    if (this.plan().length) return this.inFiles.set(null);
    const taskId = this.taskId();
    const isNewest = this.order.ask('progress ' + taskId);
    const found = await this.refreshes.run('fileProgress', { taskId });
    if (this.taskId() === taskId && isNewest()) this.inFiles.set(found ?? null);
  }
}
