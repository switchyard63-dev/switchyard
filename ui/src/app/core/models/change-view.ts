/** How the Changes tab lays out a repo's files. Whatever the view, files always stay under their own repo. */
export type ChangeView = 'list' | 'status' | 'type' | 'kind' | 'tree';
export const VIEWS: { id: ChangeView; label: string; tip: string }[] = [
  { id: 'list', label: 'List', tip: 'One flat list of every changed file' },
  { id: 'status', label: 'Change', tip: 'Group by added, modified, deleted and renamed' },
  { id: 'type', label: 'Type', tip: 'Group by file type: TypeScript, HTML, C# and so on' },
  { id: 'kind', label: 'Kind', tip: 'Group by code, tests, documentation and config' },
  { id: 'tree', label: 'Folders', tip: "The project's folders, showing only those with a change" },
];

export const isChangeView = (value: unknown): value is ChangeView => VIEWS.some((view) => view.id === value);
