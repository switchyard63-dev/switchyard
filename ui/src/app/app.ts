import { Dashboard } from './dashboard';
import { ProjectStats } from './project-stats';
import { Reviews } from './reviews';
import { Component, DestroyRef, ElementRef, afterRenderEffect, inject, signal, viewChild } from '@angular/core';
import { RelativeTimePipe } from './shared/format/relative-time';
import { Store } from './store';
import { PaneNode } from './pane-tree';
import { Chat } from './chat';
import { Unreachable } from './unreachable';
import { InstructionsDialog } from './instructions-dialog';
import { NewTaskDialog } from './new-task-dialog';
import { RepoDialog } from './repo-dialog';
import { SettingsDialog } from './settings-dialog';
import { WorkspaceDialog } from './workspace-dialog';

@Component({
  selector: 'sy-root',
  imports: [
    Chat,
    Dashboard,
    ProjectStats,
    Reviews,
    PaneNode,
    NewTaskDialog,
    WorkspaceDialog,
    RepoDialog,
    SettingsDialog,
    InstructionsDialog,
    Unreachable,
    RelativeTimePipe,
  ],
  template: `
    @if (store.bridge.status() === 'unavailable') {
      <sy-unreachable />
    } @else {
      <div class="shell">
        <div class="app">
          <nav class="rail">
            <div class="mark"></div>
            <button [class.on]="store.view() === 'board'" title="Board" (click)="store.view.set('board')">
              <svg class="ic" viewBox="0 0 24 24">
                <rect x="3" y="4" width="5" height="16" rx="1" />
                <rect x="10" y="4" width="5" height="10" rx="1" />
                <rect x="17" y="4" width="4" height="13" rx="1" />
              </svg>
            </button>
            <button [class.on]="store.view() === 'stats'" title="Project stats" (click)="store.view.set('stats')">
              <svg class="ic" viewBox="0 0 24 24">
                <path d="M4 20V10" />
                <path d="M10 20V4" />
                <path d="M16 20v-8" />
                <path d="M22 20H2" />
              </svg>
            </button>
            <button
              [class.on]="store.view() === 'reviews'"
              title="Reviews: push tasks for merge requests"
              (click)="store.view.set('reviews')"
            >
              <svg class="ic" viewBox="0 0 24 24">
                <circle cx="6" cy="6" r="2.5" />
                <circle cx="6" cy="18" r="2.5" />
                <circle cx="18" cy="18" r="2.5" />
                <path d="M6 8.5v7" />
                <path d="M18 15.5V10a3 3 0 0 0-3-3h-3" />
                <path d="M14 4l-2 3 2 3" />
              </svg>
            </button>
            <button
              [class.on]="store.view() === 'dash'"
              title="Dashboard: all ongoing tasks"
              (click)="store.view.set('dash')"
            >
              <svg class="ic" viewBox="0 0 24 24">
                <rect x="3" y="3" width="8" height="8" rx="1.5" />
                <rect x="13" y="3" width="8" height="5" rx="1.5" />
                <rect x="13" y="10" width="8" height="11" rx="1.5" />
                <rect x="3" y="13" width="8" height="8" rx="1.5" />
              </svg>
            </button>
            <span class="sp"></span>
            <button title="Settings" (click)="store.dialog.set('settings')">
              <svg class="ic" viewBox="0 0 24 24">
                <circle cx="12" cy="12" r="3" />
                <path
                  d="M19 12a7 7 0 0 0-.1-1.2l2-1.5-2-3.4-2.3 1a7 7 0 0 0-2-1.2L14.3 3h-4l-.4 2.7a7 7 0 0 0-2 1.2l-2.3-1-2 3.4 2 1.5A7 7 0 0 0 5 12c0 .4 0 .8.1 1.2l-2 1.5 2 3.4 2.3-1a7 7 0 0 0 2 1.2l.4 2.7h4l.4-2.7a7 7 0 0 0 2-1.2l2.3 1 2-3.4-2-1.5c.1-.4.1-.8.1-1.2z"
                />
              </svg>
            </button>
          </nav>
          <aside class="sb">
            <div class="sbh">
              <div class="wsb">
                <div class="wsm">
                  <button
                    class="wsm-b"
                    aria-haspopup="listbox"
                    [attr.aria-expanded]="wsOpen()"
                    title="Switch Workspace"
                    (click)="wsOpen.set(!wsOpen())"
                  >
                    <span class="wsm-n">{{ store.workspace()?.name ?? 'No Workspace' }}</span>
                    <svg
                      class="wsm-c"
                      width="12"
                      height="12"
                      viewBox="0 0 16 16"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.6"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      aria-hidden="true"
                    >
                      <path d="m4 6 4 4 4-4" />
                    </svg>
                  </button>
                  @if (wsOpen()) {
                    <div class="wsm-x" (click)="wsOpen.set(false)"></div>
                    <div class="wsm-l" role="listbox">
                      @for (w of store.state()?.workspaces ?? []; track w.id) {
                        <button
                          class="wsm-i"
                          role="option"
                          [class.on]="w.id === store.workspace()?.id"
                          [attr.aria-selected]="w.id === store.workspace()?.id"
                          (click)="pick(w.id)"
                        >
                          <span class="wsm-t">{{ w.name }}</span>
                          @if (w.id === store.workspace()?.id) {
                            <svg
                              width="12"
                              height="12"
                              viewBox="0 0 16 16"
                              fill="none"
                              stroke="currentColor"
                              stroke-width="1.8"
                              stroke-linecap="round"
                              stroke-linejoin="round"
                              aria-hidden="true"
                            >
                              <path d="m3.5 8.5 3 3 6-7" />
                            </svg>
                          }
                        </button>
                      } @empty {
                        <div class="wsm-e mu">No Workspaces yet</div>
                      }
                    </div>
                  }
                </div>
                <button class="ghost" title="New Workspace" (click)="store.dialog.set('workspace')">+</button>
              </div>
              <label class="srch"
                ><svg class="ic" viewBox="0 0 24 24">
                  <circle cx="11" cy="11" r="7" />
                  <path d="m20 20-3.5-3.5" />
                </svg>
                <input #search placeholder="Search tasks" [value]="query()" (input)="query.set(search.value)"
              /></label>
              <div class="sbrow">
                <button class="pri" [disabled]="!store.workspace()" (click)="store.dialog.set('newTask')">
                  New task
                </button>
                <button
                  class="out"
                  [disabled]="!store.workspace()"
                  title="Add a repo to this Workspace"
                  (click)="store.dialog.set('repo')"
                >
                  Add repo
                </button>
              </div>
              <div class="ghostrow">
                <button
                  class="out"
                  title="A throwaway chat for quick general questions. No repos, no context, gone when the IDE closes."
                  (click)="store.newGhost()"
                >
                  👻 Ghost chat
                </button>
                <span class="seg"
                  ><button [class.on]="store.ghostAgent() === 'copilot'" (click)="store.ghostAgent.set('copilot')">
                    Copilot</button
                  ><button [class.on]="store.ghostAgent() === 'claude'" (click)="store.ghostAgent.set('claude')">
                    Claude
                  </button></span
                >
              </div>
              @for (g of store.ghosts(); track g.id) {
                <div
                  class="grow"
                  [class.on]="store.view() === 'ghost' && store.ghostId() === g.id"
                  (click)="store.openGhost(g.id)"
                >
                  <span class="gn" [title]="store.ghostTitle(g) + ' · ' + g.agentLabel"
                    >👻 {{ store.ghostTitle(g) }}</span
                  ><span class="mu gl">{{ g.agent === 'claude' ? 'Claude' : 'Copilot' }}</span
                  ><button
                    class="x"
                    title="Close and delete this ghost chat"
                    (click)="$event.stopPropagation(); store.closeGhost(g.id)"
                  >
                    ✕
                  </button>
                </div>
              }
              <button
                class="instr-link"
                [disabled]="!store.workspace()?.repos?.length"
                title="Standing instructions the agent gets for each repo"
                (click)="store.openInstructions()"
              >
                Repo instructions
              </button>
            </div>
            <div class="tree">
              @if (!store.workspace()) {
                <div class="empty">Create a Workspace to group your repos.</div>
              } @else if (!store.workspace()!.repos.length) {
                <div class="empty">Add the front end, APIs and databases this Workspace covers.</div>
              }
              @for (g of groups(); track g.name) {
                @if (g.items.length) {
                  <div class="sec">
                    {{ g.name }} <span class="n">{{ g.items.length }}</span>
                  </div>
                  @for (t of g.items; track t.id) {
                    <div
                      class="trow"
                      [class.on]="store.selectedTaskId() === t.id && store.view() === 'task'"
                      [class.unread]="t.status === 'WAITING'"
                      (pointerdown)="store.press($event, t.id)"
                      (click)="store.open(t)"
                    >
                      <span class="g"><span [class]="'dot ' + store.dot(t)"></span></span>
                      <span class="t">{{ t.ticket }} {{ t.title }}</span>
                      <span class="tm">{{ t.createdAt | relativeTime: now() : 'short' }}</span>
                      <span class="b"
                        ><span>{{ t.branch }}</span
                        ><span class="badge">{{ t.repos.length }} repos</span></span
                      >
                      <span class="kids">
                        @for (r of t.repos; track r.repoId) {
                          <span class="kid"
                            ><span class="k" [class.hot]="r.changed > 0"></span><span class="nm">{{ r.name }}</span>
                            <span class="ct">{{
                              r.merged
                                ? 'merged'
                                : r.changed
                                  ? r.changed + (r.changed === 1 ? ' file' : ' files')
                                  : 'clean'
                            }}</span></span
                          >
                        }
                      </span>
                    </div>
                  }
                }
              }
            </div>
          </aside>
          <main class="main">
            <div class="tabs">
              <button class="tab" [class.on]="store.view() === 'board'" (click)="store.view.set('board')">Board</button>
              @for (t of store.openTasks(); track t.id) {
                <div
                  class="tab"
                  role="tab"
                  [attr.data-tab]="t.id"
                  [class.on]="store.view() === 'task' && store.selectedTaskId() === t.id"
                  [class.over]="store.tabOver() === t.id && store.dragging() !== t.id"
                  (click)="store.open(t)"
                  (auxclick)="$event.button === 1 && store.closeTab(t.id)"
                  (pointerdown)="store.press($event, t.id)"
                >
                  <span [class]="'dot ' + store.dot(t)"></span><span class="tl">{{ t.ticket }}</span>
                  <span
                    class="x"
                    role="button"
                    title="Close tab (the task keeps running)"
                    (click)="$event.stopPropagation(); store.closeTab(t.id)"
                    >×</span
                  >
                </div>
              }
              <span class="sp"></span>
              @if (store.view() === 'task' && store.layout() === 1) {
                <button class="ghost" title="Toggle side panel" (click)="store.sidebar.set(!store.sidebar())">
                  Panel
                </button>
              }
            </div>
            <div class="body">
              @if (store.view() === 'task' && store.root(); as root) {
                <sy-node [node]="root" [multi]="store.layout() > 1" />
              } @else if (store.view() === 'ghost' && store.ghostCurrent(); as gt) {
                <div class="ghostview">
                  <div class="ghosthd">
                    <b>👻 {{ gt.title }}</b
                    ><span class="mu">Not tied to any repo or Task. Disappears when you close it or close the IDE.</span
                    ><span class="sp"></span
                    ><button class="out" (click)="store.closeGhost(gt.id)">Close ghost chat</button>
                  </div>
                  <sy-chat [task]="gt" />
                </div>
              } @else if (store.view() === 'dash') {
                <sy-dashboard />
              } @else if (store.view() === 'reviews') {
                <sy-reviews />
              } @else if (store.view() === 'stats') {
                <sy-project-stats />
              } @else {
                <div class="page">
                  <div class="pg wide">
                    <div class="pgh">
                      <h1>{{ store.workspace()?.name ?? 'Switchyard' }}</h1>
                      @for (r of store.workspace()?.repos ?? []; track r.id) {
                        <span class="chip">{{ r.name }} · {{ r.defaultBranch }}</span>
                      }
                    </div>
                    <div class="cols">
                      @for (g of groups(); track g.name) {
                        <div class="col">
                          <h3>{{ g.name }} · {{ g.items.length }}</h3>
                          @for (t of g.items; track t.id) {
                            <div class="kc" (click)="store.open(t)">
                              <div class="t">{{ t.ticket }} {{ t.title }}</div>
                              <div class="m">
                                <span class="chip">{{ t.branch }}</span>
                                @for (r of t.repos; track r.repoId) {
                                  <span class="chip">{{ r.name }}{{ r.changed ? ' +' + r.changed : '' }}</span>
                                }
                              </div>
                            </div>
                          }
                        </div>
                      }
                    </div>
                  </div>
                </div>
              }
              @if (store.dragging() && !store.dropHint()?.leaf) {
                <div class="snapprev" style="left:3px;top:3px;right:3px;bottom:3px"></div>
              }
            </div>
          </main>
          @if (store.dragging(); as d) {
            <div class="dragghost" [style.left.px]="store.cursor().x + 12" [style.top.px]="store.cursor().y + 12">
              {{ ghostLabel(d) }}
            </div>
          }
        </div>
        <footer class="status">
          <span>{{ store.state()?.ide }}</span>
          <span>{{ store.tasks().length }} tasks</span>
          <span
            >Status via
            {{
              store.selected()
                ? { CHAT: 'chat', HOOKS: 'hooks', POLLING: 'polling' }[store.selected()!.source]
                : store.state()?.hooks?.installed
                  ? 'hooks'
                  : 'polling'
            }}</span
          >
        </footer>
      </div>
      @switch (store.dialog()) {
        @case ('newTask') {
          <sy-new-task />
        }
        @case ('workspace') {
          <sy-workspace-dialog />
        }
        @case ('repo') {
          <sy-repo-dialog />
        }
        @case ('instructions') {
          <sy-instructions-dialog />
        }
        @case ('settings') {
          <sy-settings-dialog />
        }
      }
    }
    @if (store.toast()) {
      <div #toast class="toast" popover="manual">{{ store.toast() }}</div>
    }
  `,
})
export class App {
  readonly store = inject(Store);
  readonly query = signal('');
  readonly now = signal(Date.now());

  private readonly toastBox = viewChild<ElementRef<HTMLElement>>('toast');

  constructor() {
    const t = setInterval(() => this.now.set(Date.now()), 10_000);
    inject(DestroyRef).onDestroy(() => clearInterval(t));
    // As a popover it shows above an open dialog. Showing it again for each message puts it above a dialog opened since the last one.
    afterRenderEffect(() => {
      const box = this.toastBox()?.nativeElement;
      if (!box || !this.store.toast()) return;
      box.hidePopover();
      box.showPopover();
    });
  }

  ghostLabel(id: string) {
    return this.store.tasks().find((t) => t.id === id)?.ticket ?? '';
  }
  private match(t: { ticket: string; title: string; branch: string }) {
    const q = this.query().trim().toLowerCase();
    return !q || `${t.ticket} ${t.title} ${t.branch}`.toLowerCase().includes(q);
  }
  groups() {
    return [
      { name: 'Needs you', items: this.store.needsYou().filter((t) => this.match(t)) },
      { name: 'Ready for you', items: this.store.ready().filter((t) => this.match(t)) },
      { name: 'In progress', items: this.store.inProgress().filter((t) => this.match(t)) },
      { name: 'Done', items: this.store.done().filter((t) => this.match(t)) },
    ];
  }
  readonly wsOpen = signal(false);
  pick(id: string) {
    this.wsOpen.set(false);
    if (id !== this.store.workspace()?.id) this.store.run('setActiveWorkspace', { id });
  }
}
