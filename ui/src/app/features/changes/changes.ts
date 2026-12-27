import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { Preferences } from '../../core/state/preferences';
import { Segmented } from '../../shared/ui/segmented';
import {
  Group,
  STATUS_NAME,
  FolderNode,
  baseName,
  buildTree,
  dirName,
  filterFiles,
  groupFiles,
  groupKeys,
  statusCounts,
  totals,
} from './change-groups';
import { ChangeView, VIEWS } from '../../core/models/change-view';
import { ChangedFileDto, RepoChangesDto } from '../../core/models/changes';

/**
 * The Changes tab: the files a task has changed, laid out one of five ways. Whatever the layout, every file stays under its own repo.
 * The layout is remembered in this browser.
 */
@Component({
  selector: 'sy-changes',
  imports: [NgTemplateOutlet, Segmented],
  template: `
    <div class="chv-tools">
      <sy-segmented
        class="ps-seg"
        label="Changes layout"
        [options]="views"
        [value]="view()"
        (valueChange)="setView($event)"
      />
      <input
        #filter
        class="chv-q"
        placeholder="Filter files…"
        aria-label="Filter changed files"
        [value]="query()"
        (input)="query.set(filter.value)"
      />
    </div>
    @if (all().n) {
      <div class="chv-top">
        <div class="chv-sum">
          <span class="chv-tot"
            ><b>{{ all().n }}</b> {{ all().n === 1 ? 'file' : 'files' }} changed
            <span class="pl">+{{ all().added }}</span
            ><span class="mi">-{{ all().removed }}</span></span
          >
          <span class="chv-st">
            @for (s of counts(); track s.k) {
              <span [class]="'L ' + s.k">{{ s.n }} {{ name(s.k).toLowerCase() }}</span>
            }
          </span>
        </div>
        @if (view() !== 'list') {
          <span class="chv-act">
            <button class="ghost chv-b" title="Open every group" (click)="expandAll()">
              <svg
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
                <path d="m4 3.5 4 3.5 4-3.5M4 9l4 3.5L12 9" /></svg
              >Expand all
            </button>
            <button class="ghost chv-b" title="Close every group" (click)="collapseAll()">
              <svg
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
                <path d="m4 7 4-3.5L12 7M4 12.5 8 9l4 3.5" /></svg
              >Collapse all
            </button>
          </span>
        }
      </div>
    }
    @for (r of repos(); track r.repoId) {
      <div class="rg chv-repo" [class.bare]="bare()" [class.shut]="!bare() && isShut('repo|' + r.repoId)">
        @if (!bare()) {
          <button
            class="rh chv-rh"
            (click)="toggle('repo|' + r.repoId)"
            [attr.aria-expanded]="!isShut('repo|' + r.repoId)"
          >
            <span class="chev">›</span><b>{{ repoName()(r.repoId) }}</b
            ><span class="mu">{{ r.files.length }} {{ r.files.length === 1 ? 'file' : 'files' }}</span
            ><span class="sp"></span> <span class="pl">+{{ r.t.added }}</span
            ><span class="mi">-{{ r.t.removed }}</span>
          </button>
        }
        @if (bare() || !isShut('repo|' + r.repoId)) {
          @switch (view()) {
            @case ('list') {
              @for (f of r.files; track f.path) {
                <ng-container
                  [ngTemplateOutlet]="fileTpl"
                  [ngTemplateOutletContext]="{ f: f, repo: r.repoId, dir: 'full' }"
                />
              }
            }
            @case ('tree') {
              @let t = r.tree;
              <div class="chv-tree">
                @for (n of t.dirs; track n.key) {
                  <ng-container [ngTemplateOutlet]="nodeTpl" [ngTemplateOutletContext]="{ n: n, repo: r.repoId }" />
                }
                @for (f of t.files; track f.path) {
                  <ng-container
                    [ngTemplateOutlet]="fileTpl"
                    [ngTemplateOutletContext]="{ f: f, repo: r.repoId, dir: 'none' }"
                  />
                }
              </div>
            }
            @default {
              @for (g of r.groups; track g.key) {
                <div class="chv-g" [class.shut]="isShut(r.repoId + '|' + g.key)">
                  <button
                    class="chv-gh"
                    (click)="toggle(r.repoId + '|' + g.key)"
                    [attr.aria-expanded]="!isShut(r.repoId + '|' + g.key)"
                  >
                    <span class="chev">›</span>
                    @if (g.cls) {
                      <span [class]="'L ' + g.cls">●</span>
                    }
                    <b>{{ g.label }}</b>
                    @if (g.tag) {
                      <span class="chv-tag">{{ g.tag }}</span>
                    }
                    <span class="mu">{{ g.files.length }}</span><span class="sp"></span>
                    <span class="pl">+{{ gt(g).added }}</span
                    ><span class="mi">-{{ gt(g).removed }}</span>
                  </button>
                  @if (!isShut(r.repoId + '|' + g.key)) {
                    @for (f of g.files; track f.path) {
                      <ng-container
                        [ngTemplateOutlet]="fileTpl"
                        [ngTemplateOutletContext]="{ f: f, repo: r.repoId, dir: 'dim' }"
                      />
                    }
                  }
                </div>
              }
            }
          }
        }
      </div>
    }
    @if (!all().n) {
      <div class="empty">{{ query().trim() ? 'No changed files match.' : 'No changes yet.' }}</div>
    }

    <ng-template #fileTpl let-f="f" let-repo="repo" let-dir="dir">
      <div
        class="fr"
        [class.gone]="f.kind === 'D'"
        (click)="open.emit({ repoId: repo, path: f.path })"
        [title]="f.oldPath ? f.oldPath + ' → ' + f.path : f.path"
      >
        <span [class]="'L ' + f.kind">{{ f.kind }}</span>
        @if (dir === 'full') {
          <span class="nm">{{ f.path }}</span>
        } @else {
          <span class="nm"
            ><span class="fn">{{ base(f.path) }}</span>
            @if (dir === 'dim' && dirOf(f.path)) {
              <span class="fd">{{ dirOf(f.path) }}</span>
            }
          </span>
        }
        <span class="pl">+{{ f.added }}</span
        ><span class="mi">-{{ f.removed }}</span>
      </div>
    </ng-template>
    <ng-template #nodeTpl let-n="n" let-repo="repo">
      <div class="chv-node" [class.shut]="isShut(repo + '|t|' + n.key)">
        <button
          class="chv-gh"
          (click)="toggle(repo + '|t|' + n.key)"
          [attr.aria-expanded]="!isShut(repo + '|t|' + n.key)"
        >
          <span class="chev">›</span><b>{{ n.label }}/</b>
          @for (s of nodeCounts(n); track s.k) {
            <span [class]="'L ' + s.k + ' chv-c'">{{ s.k }}{{ s.n }}</span>
          }
          <span class="sp"></span><span class="pl">+{{ nt(n).added }}</span
          ><span class="mi">-{{ nt(n).removed }}</span>
        </button>
        @if (!isShut(repo + '|t|' + n.key)) {
          <div class="chv-kids">
            @for (c of n.dirs; track c.key) {
              <ng-container [ngTemplateOutlet]="nodeTpl" [ngTemplateOutletContext]="{ n: c, repo: repo }" />
            }
            @for (f of n.files; track f.path) {
              <ng-container
                [ngTemplateOutlet]="fileTpl"
                [ngTemplateOutletContext]="{ f: f, repo: repo, dir: 'none' }"
              />
            }
          </div>
        }
      </div>
    </ng-template>
  `,
})
export class Changes {
  readonly changes = input.required<RepoChangesDto[]>();
  readonly repoName = input.required<(id: string) => string>();
  /** Inside a repo block that already has its own header (the Reviews page): leave out this component's repo header. */
  readonly bare = input(false);
  readonly open = output<{ repoId: string; path: string }>();

  readonly views = VIEWS;
  /** Shared with every other list of changes, so the layout is the same everywhere. */
  private readonly preferences = inject(Preferences);
  readonly view = this.preferences.changesView;
  readonly query = signal('');
  /** Groups, folders and repos the person has closed. Everything starts open. */
  private readonly shut = signal<Set<string>>(new Set());

  /** Per repo: its files after the filter, and the layout for the current view. Repos with nothing left are dropped. */
  readonly repos = computed(() => {
    const view = this.view(),
      q = this.query();
    return this.changes()
      .map((c) => {
        const files = filterFiles(c.files, q);
        return {
          repoId: c.repoId,
          files,
          t: totals(files),
          groups: view === 'status' || view === 'type' || view === 'kind' ? groupFiles(files, view) : ([] as Group[]),
          tree: view === 'tree' ? buildTree(files) : { dirs: [] as FolderNode[], files: [] as ChangedFileDto[] },
        };
      })
      .filter((r) => r.files.length);
  });
  readonly all = computed(() => totals(this.repos().flatMap((r) => r.files)));
  readonly counts = computed(() => statusCounts(this.repos().flatMap((r) => r.files)));

  name(k: string) {
    return STATUS_NAME[k] ?? k;
  }
  base = baseName;
  dirOf = dirName;
  gt(g: Group) {
    return totals(g.files);
  }
  nt(n: FolderNode) {
    return totals(n.all);
  }
  nodeCounts(n: FolderNode) {
    return statusCounts(n.all);
  }

  isShut(k: string) {
    return this.shut().has(k);
  }
  toggle(k: string) {
    this.shut.update((s) => {
      const n = new Set(s);
      if (!n.delete(k)) n.add(k);
      return n;
    });
  }
  expandAll() {
    this.shut.set(new Set());
  }
  collapseAll() {
    const view = this.view(),
      s = new Set<string>();
    for (const r of this.repos())
      for (const k of groupKeys(r.files, view)) s.add(view === 'tree' ? r.repoId + '|t|' + k : r.repoId + '|' + k);
    this.shut.set(s);
  }

  setView(v: ChangeView) {
    this.preferences.setChangesView(v);
  }
}
