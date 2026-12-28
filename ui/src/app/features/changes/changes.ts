import { Component, computed, inject, input, output, signal } from '@angular/core';
import { VIEWS } from '../../core/models/change-view';
import { RepoChangesDto } from '../../core/models/changes';
import { Preferences } from '../../core/state/preferences';
import { Segmented } from '../../shared/ui/form/segmented';
import { ChangeCounts } from './change-counts';
import { ChangeFolder, folderKey } from './change-folder';
import { Folder, Group, buildTree, filterFiles, groupFiles, groupKeys, statusCounts, totals } from './change-groups';
import { ChangedFiles } from './changed-files';
import { ClosedGroups } from './closed-groups';
import { GroupButton } from './group-button';
import { Empty } from '../../shared/ui/empty';

const NO_GROUPS: Group[] = [];
const NO_FOLDERS: Folder = { folders: [], files: [] };

/**
 * The files a task has changed, laid out one of five ways. Whatever the layout, every file stays under its own repo.
 * The layout is remembered in this browser, and is the same for every list of changes.
 */
@Component({
  selector: 'sy-changes',
  imports: [ChangeCounts, ChangedFiles, ChangeFolder, Empty, GroupButton, Segmented],
  providers: [ClosedGroups],
  templateUrl: './changes.html',
  styleUrl: './changes.css',
})
export class Changes {
  readonly changes = input.required<RepoChangesDto[]>();
  readonly repoName = input.required<(id: string) => string>();
  /** Inside a repo block that already has its own header (the Reviews page): leave out this component's repo header. */
  readonly bare = input(false);
  readonly open = output<{ repoId: string; path: string }>();

  protected readonly preferences = inject(Preferences);
  protected readonly closed = inject(ClosedGroups);
  protected readonly views = VIEWS;
  protected readonly view = this.preferences.changesView;
  protected readonly query = signal('');

  /** Per repo: its files after the filter, and the layout for the current view. Repos with nothing left are dropped. */
  protected readonly repos = computed(() => {
    const view = this.view();
    return this.changes()
      .map((change) => {
        const files = filterFiles(change.files, this.query());
        return {
          repoId: change.repoId,
          files,
          totals: totals(files),
          groups: view === 'list' || view === 'tree' ? NO_GROUPS : groupFiles(files, view),
          tree: view === 'tree' ? buildTree(files) : NO_FOLDERS,
        };
      })
      .filter((repo) => repo.files.length);
  });
  private readonly shown = computed(() => this.repos().flatMap((repo) => repo.files));
  protected readonly all = computed(() => totals(this.shown()));
  protected readonly counts = computed(() => statusCounts(this.shown()));

  /** Reviews has one filter for each repo, so there each has to say which one it is for. */
  protected readonly filterLabel = computed(() => {
    const [repo] = this.changes();
    return this.bare() && repo ? `Filter changed files in ${this.repoName()(repo.repoId)}` : 'Filter changed files';
  });

  protected collapseAll(): void {
    const view = this.view();
    this.closed.closeOnly(
      this.repos().flatMap(({ repoId, files }) =>
        groupKeys(files, view).map((key) => (view === 'tree' ? folderKey(repoId, key) : `${repoId}|${key}`)),
      ),
    );
  }

  protected opened(repoId: string, path: string): void {
    this.open.emit({ repoId, path });
  }
}
