import { ChangedFileDto, RepoChangesDto } from '../../models/changes';
import { RepoDto } from '../../models/workspace';

const changedFile = (path: string, kind: string, added: number, removed: number): ChangedFileDto => ({
  path,
  kind,
  added,
  removed,
  untracked: false,
  oldPath: null,
});

/** More changed files for the browser preview, so the Changes tab layouts have something to group. */
const MORE_CHANGES = {
  web: [
    changedFile('src/app/orders/export.component.ts', 'A', 64, 0),
    changedFile('src/app/orders/export.component.html', 'A', 18, 0),
    changedFile('src/app/orders/export.component.spec.ts', 'A', 71, 0),
    changedFile('src/app/orders/orders.page.ts', 'M', 14, 3),
    changedFile('src/app/shared/csv.ts', 'M', 41, 12),
    changedFile('src/app/shared/legacy-export.ts', 'D', 0, 96),
    changedFile('src/styles.scss', 'M', 9, 2),
    changedFile('package.json', 'M', 2, 1),
    changedFile('docs/exporting.md', 'A', 38, 0),
    changedFile('docs/orders.md', 'M', 24, 2),
  ],
  api: [
    changedFile('src/Orders.Api/Controllers/ExportController.cs', 'A', 88, 0),
    changedFile('src/Orders.Api/Services/CsvWriter.cs', 'A', 64, 0),
    changedFile('tests/Orders.Api.Tests/CsvWriterTests.cs', 'A', 77, 0),
    changedFile('src/Orders.Api/Services/OldReportBuilder.cs', 'D', 0, 143),
    changedFile('README.md', 'M', 7, 2),
  ],
};

/** The first repo and the second have changes; the rest have none. */
export function sampleChanges(repos: RepoDto[]): RepoChangesDto[] {
  return repos.map((repo, index) => ({ repoId: repo.id, merged: false, files: changedFiles(index) }));
}

function changedFiles(index: number): ChangedFileDto[] {
  if (index === 1) return MORE_CHANGES.api;
  if (index !== 0) return [];
  return [
    { path: 'src/login.ts', kind: 'A', added: 40, removed: 0, untracked: false, oldPath: null },
    { path: 'src/app.ts', kind: 'M', added: 3, removed: 1, untracked: false, oldPath: null },
    ...MORE_CHANGES.web,
  ];
}
