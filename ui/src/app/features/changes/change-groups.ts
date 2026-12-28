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
  dirs: FolderNode[];
  files: ChangedFileDto[];
  /** Its own files and those of every folder in it. */
  all: ChangedFileDto[];
  totals: Totals;
  counts: StatusCount[];
}
export interface Folder {
  dirs: FolderNode[];
  files: ChangedFileDto[];
}
export interface Totals {
  n: number;
  added: number;
  removed: number;
}
/** How many files had one kind of change. */
export interface StatusCount {
  k: string;
  n: number;
}

const STATUS_NAME: Partial<Record<string, string>> = { A: 'Added', M: 'Modified', D: 'Deleted', R: 'Renamed' };
export const statusName = (kind: string): string => STATUS_NAME[kind] ?? kind;
const STATUS_ORDER = ['A', 'M', 'D', 'R'];
const EXT_NAME: Record<string, string> = {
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

export const baseName = (p: string) => p.split('/').pop() ?? p;
export const dirName = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/') + 1) : '');
export function extOf(path: string): string {
  return /\.([A-Za-z0-9]+)$/.exec(baseName(path))?.[1]?.toLowerCase() ?? '';
}

export function totals(files: ChangedFileDto[]): Totals {
  return {
    n: files.length,
    added: files.reduce((a, f) => a + f.added, 0),
    removed: files.reduce((a, f) => a + f.removed, 0),
  };
}

export type FileKind = 'Code' | 'Tests' | 'Documentation' | 'Config and dependencies';
const KIND_ORDER: FileKind[] = ['Code', 'Tests', 'Documentation', 'Config and dependencies'];

/** Whether a file is production code, a test, documentation or configuration, judged from its path. */
export function kindOf(path: string): FileKind {
  const p = path.replace(/\\/g, '/').toLowerCase(),
    b = baseName(p),
    b0 = baseName(path.replace(/\\/g, '/'));
  if (/(^|\/)(tests?|__tests__|e2e|specs?)\//.test(p)) return 'Tests';
  if (
    /(^|[._-])(spec|test|tests)\.[a-z0-9]+$/.test(b) ||
    /[a-z0-9]Tests?\.[A-Za-z0-9]+$/.test(b0) ||
    /^test_.*\.py$/.test(b)
  )
    return 'Tests';
  if (/\.(md|mdx|rst|txt|adoc)$/.test(b) || /(^|\/)docs?\//.test(p) || /^(readme|changelog|license)/.test(b))
    return 'Documentation';
  if (
    /\.(json|ya?ml|toml|ini|lock|csproj|sln|props|targets|config|editorconfig|gradle|properties)$/.test(b) ||
    /(^|\/)\.[a-z]/.test(p) ||
    /lock\.(yaml|json)$/.test(b) ||
    /^dockerfile/.test(b)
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
    for (const s of STATUS_ORDER) {
      const list = files.filter((f) => f.kind === s).sort(sortFiles);
      if (list.length) add({ key: s, label: statusName(s), kind: s, files: list });
    }
    const other = files.filter((f) => !STATUS_ORDER.includes(f.kind)).sort(sortFiles);
    if (other.length) add({ key: '?', label: 'Other', files: other });
  } else if (view === 'type') {
    const by = new Map<string, ChangedFileDto[]>();
    for (const f of files) {
      const e = extOf(f.path) || 'other';
      by.set(e, [...(by.get(e) ?? []), f]);
    }
    [...by.entries()]
      .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
      .forEach(([e, list]) =>
        add({
          key: e,
          label: EXT_NAME[e] ?? (e === 'other' ? 'No extension' : e.toUpperCase()),
          tag: e === 'other' ? '' : '.' + e,
          files: list.sort(sortFiles),
        }),
      );
  } else {
    for (const k of KIND_ORDER) {
      const list = files.filter((f) => kindOf(f.path) === k).sort(sortFiles);
      if (list.length) add({ key: k, label: k, files: list });
    }
  }
  return out;
}

/**
 * The folder tree for the Folders view: only folders that hold a change. A folder whose only content is one subfolder is joined to it
 * ("src/app/orders"), so the tree is not a staircase of single-entry levels.
 */
export function buildTree(files: ChangedFileDto[]): Folder {
  interface Raw {
    dirs: Map<string, Raw>;
    files: ChangedFileDto[];
  }
  const root: Raw = { dirs: new Map(), files: [] };
  for (const f of files) {
    const parts = f.path.split('/');
    parts.pop();
    let n = root;
    for (const p of parts) {
      const known: Raw = n.dirs.get(p) ?? { dirs: new Map(), files: [] };
      n.dirs.set(p, known);
      n = known;
    }
    n.files.push(f);
  }
  const all = (r: Raw): ChangedFileDto[] => [...r.files, ...[...r.dirs.values()].flatMap(all)];
  const conv = (r: Raw, prefix: string): FolderNode[] =>
    [...r.dirs.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([name, raw]) => {
        let label = name,
          node = raw,
          key = prefix + name;
        for (let [only, more] = node.dirs; only && !more && !node.files.length; [only, more] = node.dirs) {
          const [folder, inner] = only;
          label += '/' + folder;
          key += '/' + folder;
          node = inner;
        }
        const inside = all(node);
        return {
          key,
          label,
          dirs: conv(node, key + '/'),
          files: node.files.sort(sortFiles),
          all: inside,
          totals: totals(inside),
          counts: statusCounts(inside),
        };
      });
  return { dirs: conv(root, ''), files: root.files.sort(sortFiles) };
}

/** Every group or folder key for a repo in a view, so "Collapse all" knows what to close. */
export function groupKeys(files: ChangedFileDto[], view: ChangeView): string[] {
  if (view === 'list') return [];
  if (view === 'tree') {
    const keys: string[] = [];
    const walk = (ns: FolderNode[]) =>
      ns.forEach((n) => {
        keys.push(n.key);
        walk(n.dirs);
      });
    walk(buildTree(files).dirs);
    return keys;
  }
  return groupFiles(files, view).map((g) => g.key);
}

/** Case-insensitive path filter. */
export const filterFiles = (files: ChangedFileDto[], q: string) => {
  const s = q.trim().toLowerCase();
  return s ? files.filter((f) => f.path.toLowerCase().includes(s)) : files;
};

export function statusCounts(files: ChangedFileDto[]): StatusCount[] {
  return STATUS_ORDER.map((k) => ({ k, n: files.filter((f) => f.kind === k).length })).filter((x) => x.n);
}
