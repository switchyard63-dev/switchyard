import { ChangeView } from '../../core/models/change-view';
import { ChangedFileDto } from '../../core/models/changes';

export interface Group {
  key: string;
  label: string;
  tag?: string;
  /** The change all its files share, when that is what they are grouped by. */
  kind?: string;
  files: ChangedFileDto[];
  totals: Totals;
}
export interface FolderNode {
  key: string;
  label: string;
  folders: FolderNode[];
  files: ChangedFileDto[];
  /** Its own files and those of every folder in it. */
  all: ChangedFileDto[];
  totals: Totals;
  counts: StatusCount[];
}
export interface Folder {
  folders: FolderNode[];
  files: ChangedFileDto[];
}
export interface Totals {
  count: number;
  added: number;
  removed: number;
}
/** How many files had one kind of change. */
export interface StatusCount {
  status: string;
  count: number;
}

const STATUS_NAME: Partial<Record<string, string>> = { A: 'Added', M: 'Modified', D: 'Deleted', R: 'Renamed' };
export const statusName = (kind: string): string => STATUS_NAME[kind] ?? kind;
const STATUS_ORDER = ['A', 'M', 'D', 'R'];
const EXTENSION_NAME: Record<string, string> = {
  ts: 'TypeScript',
  tsx: 'TypeScript (JSX)',
  js: 'JavaScript',
  mjs: 'JavaScript',
  jsx: 'JavaScript (JSX)',
  html: 'HTML',
  scss: 'Styles (SCSS)',
  css: 'Styles (CSS)',
  less: 'Styles (Less)',
  cs: 'C#',
  csproj: 'C# project',
  sln: 'Solution',
  kt: 'Kotlin',
  java: 'Java',
  py: 'Python',
  go: 'Go',
  rs: 'Rust',
  rb: 'Ruby',
  php: 'PHP',
  sql: 'SQL',
  json: 'JSON',
  md: 'Markdown',
  yaml: 'YAML',
  yml: 'YAML',
  xml: 'XML',
  sh: 'Shell',
  ps1: 'PowerShell',
  svg: 'SVG',
  png: 'Images',
  jpg: 'Images',
  gif: 'Images',
};

export const fileName = (path: string) => path.split('/').pop() ?? path;
export const folderPath = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/') + 1) : '');
export function extensionOf(path: string): string {
  return /\.([A-Za-z0-9]+)$/.exec(fileName(path))?.[1]?.toLowerCase() ?? '';
}

export function totals(files: ChangedFileDto[]): Totals {
  return {
    count: files.length,
    added: files.reduce((sum, file) => sum + file.added, 0),
    removed: files.reduce((sum, file) => sum + file.removed, 0),
  };
}

export type FileKind = 'Code' | 'Tests' | 'Documentation' | 'Config and dependencies';
const KIND_ORDER: FileKind[] = ['Code', 'Tests', 'Documentation', 'Config and dependencies'];

/** Whether a file is production code, a test, documentation or configuration, judged from its path. */
export function kindOf(path: string): FileKind {
  const lowerPath = path.replace(/\\/g, '/').toLowerCase(),
    name = fileName(lowerPath),
    originalName = fileName(path.replace(/\\/g, '/'));
  if (/(^|\/)(tests?|__tests__|e2e|specs?)\//.test(lowerPath)) return 'Tests';
  if (
    /(^|[._-])(spec|test|tests)\.[a-z0-9]+$/.test(name) ||
    /[a-z0-9]Tests?\.[A-Za-z0-9]+$/.test(originalName) ||
    /^test_.*\.py$/.test(name)
  )
    return 'Tests';
  if (
    /\.(md|mdx|rst|txt|adoc)$/.test(name) ||
    /(^|\/)docs?\//.test(lowerPath) ||
    /^(readme|changelog|license)/.test(name)
  )
    return 'Documentation';
  if (
    /\.(json|ya?ml|toml|ini|lock|csproj|sln|props|targets|config|editorconfig|gradle|properties)$/.test(name) ||
    /(^|\/)\.[a-z]/.test(lowerPath) ||
    /lock\.(yaml|json)$/.test(name) ||
    /^dockerfile/.test(name)
  )
    return 'Config and dependencies';
  return 'Code';
}

const sortFiles = (a: ChangedFileDto, b: ChangedFileDto) => a.path.localeCompare(b.path);

/** Groups for the Change, Type and Kind views. Empty groups are left out. */
export function groupFiles(files: ChangedFileDto[], view: 'status' | 'type' | 'kind'): Group[] {
  const out: Group[] = [];
  const add = (group: Omit<Group, 'totals'>) => out.push({ ...group, totals: totals(group.files) });
  if (view === 'status') {
    for (const status of STATUS_ORDER) {
      const list = files.filter((file) => file.kind === status).sort(sortFiles);
      if (list.length) add({ key: status, label: statusName(status), kind: status, files: list });
    }
    const other = files.filter((file) => !STATUS_ORDER.includes(file.kind)).sort(sortFiles);
    if (other.length) add({ key: '?', label: 'Other', files: other });
  } else if (view === 'type') {
    const byExtension = new Map<string, ChangedFileDto[]>();
    for (const file of files) {
      const extension = extensionOf(file.path) || 'other';
      byExtension.set(extension, [...(byExtension.get(extension) ?? []), file]);
    }
    [...byExtension.entries()]
      .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
      .forEach(([extension, list]) =>
        add({
          key: extension,
          label: EXTENSION_NAME[extension] ?? (extension === 'other' ? 'No extension' : extension.toUpperCase()),
          tag: extension === 'other' ? '' : '.' + extension,
          files: list.sort(sortFiles),
        }),
      );
  } else {
    for (const kind of KIND_ORDER) {
      const list = files.filter((file) => kindOf(file.path) === kind).sort(sortFiles);
      if (list.length) add({ key: kind, label: kind, files: list });
    }
  }
  return out;
}

/**
 * The folder tree for the Folders view: only folders that hold a change. A folder whose only content is one subfolder is joined to it
 * ("src/app/orders"), so the tree is not a staircase of single-entry levels.
 */
export function buildTree(files: ChangedFileDto[]): Folder {
  interface RawFolder {
    folders: Map<string, RawFolder>;
    files: ChangedFileDto[];
  }
  const root: RawFolder = { folders: new Map(), files: [] };
  for (const file of files) {
    const parts = file.path.split('/');
    parts.pop();
    let folder = root;
    for (const part of parts) {
      const known: RawFolder = folder.folders.get(part) ?? { folders: new Map(), files: [] };
      folder.folders.set(part, known);
      folder = known;
    }
    folder.files.push(file);
  }
  const all = (folder: RawFolder): ChangedFileDto[] => [...folder.files, ...[...folder.folders.values()].flatMap(all)];
  const toFolderNodes = (folder: RawFolder, prefix: string): FolderNode[] =>
    [...folder.folders.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([name, raw]) => {
        let label = name,
          node = raw,
          key = prefix + name;
        for (let [only, more] = node.folders; only && !more && !node.files.length; [only, more] = node.folders) {
          const [folder, inner] = only;
          label += '/' + folder;
          key += '/' + folder;
          node = inner;
        }
        const inside = all(node);
        return {
          key,
          label,
          folders: toFolderNodes(node, key + '/'),
          files: node.files.sort(sortFiles),
          all: inside,
          totals: totals(inside),
          counts: statusCounts(inside),
        };
      });
  return { folders: toFolderNodes(root, ''), files: root.files.sort(sortFiles) };
}

/** Every group or folder key for a repo in a view, so "Collapse all" knows what to close. */
export function groupKeys(files: ChangedFileDto[], view: ChangeView): string[] {
  if (view === 'list') return [];
  if (view === 'tree') {
    const keys: string[] = [];
    const walk = (nodes: FolderNode[]) =>
      nodes.forEach((node) => {
        keys.push(node.key);
        walk(node.folders);
      });
    walk(buildTree(files).folders);
    return keys;
  }
  return groupFiles(files, view).map((group) => group.key);
}

/** Case-insensitive path filter. */
export const filterFiles = (files: ChangedFileDto[], query: string) => {
  const wanted = query.trim().toLowerCase();
  return wanted ? files.filter((file) => file.path.toLowerCase().includes(wanted)) : files;
};

export function statusCounts(files: ChangedFileDto[]): StatusCount[] {
  return STATUS_ORDER.map((status) => ({ status, count: files.filter((file) => file.kind === status).length })).filter(
    (entry) => entry.count,
  );
}
