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

const TEST_FOLDER = /(?:^|\/)(?:tests?|__tests__|e2e|specs?)\//;
/** login.spec.ts, login_test.go */
const TEST_SUFFIX = /(?:^|[._-])(?:spec|test|tests)\.[a-z0-9]+$/;
/** OrderTests.cs. Judged with its capitals, so that latest.ts is not one. */
const TEST_CLASS = /[a-z0-9]Tests?\.[A-Za-z0-9]+$/;
const PYTHON_TEST = /^test_.*\.py$/;
const DOCUMENT_NAME = /\.(md|mdx|rst|txt|adoc)$/;
const DOCUMENT_FOLDER = /(?:^|\/)docs?\//;
const DOCUMENT_TITLE = /^(readme|changelog|license)/;
const CONFIG_EXTENSION = /\.(json|ya?ml|toml|ini|lock|csproj|sln|props|targets|config|editorconfig|gradle|properties)$/;
const DOT_FILE = /(^|\/)\.[a-z]/;
const LOCK_FILE = /lock\.(yaml|json)$/;
const DOCKER_FILE = /^dockerfile/;

/** A path with forward slashes, its file name, and the same two in lower case. */
interface PathParts {
  lowerPath: string;
  name: string;
  originalName: string;
}

const isTestFile = ({ lowerPath, name, originalName }: PathParts) =>
  TEST_FOLDER.test(lowerPath) || TEST_SUFFIX.test(name) || TEST_CLASS.test(originalName) || PYTHON_TEST.test(name);
const isDocumentation = ({ lowerPath, name }: PathParts) =>
  DOCUMENT_NAME.test(name) || DOCUMENT_FOLDER.test(lowerPath) || DOCUMENT_TITLE.test(name);
const isConfiguration = ({ lowerPath, name }: PathParts) =>
  CONFIG_EXTENSION.test(name) || DOT_FILE.test(lowerPath) || LOCK_FILE.test(name) || DOCKER_FILE.test(name);

/** Whether a file is production code, a test, documentation or configuration, judged from its path. */
export function kindOf(path: string): FileKind {
  const slashed = path.replace(/\\/g, '/');
  const lowerPath = slashed.toLowerCase();
  const parts: PathParts = { lowerPath, name: fileName(lowerPath), originalName: fileName(slashed) };
  if (isTestFile(parts)) return 'Tests';
  if (isDocumentation(parts)) return 'Documentation';
  return isConfiguration(parts) ? 'Config and dependencies' : 'Code';
}

const sortFiles = (a: ChangedFileDto, b: ChangedFileDto) => a.path.localeCompare(b.path);

type NewGroup = Omit<Group, 'totals'>;

const hasFiles = (group: NewGroup) => group.files.length > 0;

function byStatus(files: ChangedFileDto[]): NewGroup[] {
  const known = STATUS_ORDER.map((status) => ({
    key: status,
    label: statusName(status),
    kind: status,
    files: files.filter((file) => file.kind === status).sort(sortFiles),
  }));
  const other = files.filter((file) => !STATUS_ORDER.includes(file.kind)).sort(sortFiles);
  return [...known, { key: '?', label: 'Other', files: other }].filter(hasFiles);
}

function typeGroup(extension: string, files: ChangedFileDto[]): NewGroup {
  const none = extension === 'other';
  return {
    key: extension,
    label: EXTENSION_NAME[extension] ?? (none ? 'No extension' : extension.toUpperCase()),
    tag: none ? '' : '.' + extension,
    files: files.sort(sortFiles),
  };
}

/** The largest type first. */
function byType(files: ChangedFileDto[]): NewGroup[] {
  const byExtension = new Map<string, ChangedFileDto[]>();
  for (const file of files) {
    const extension = extensionOf(file.path) || 'other';
    byExtension.set(extension, [...(byExtension.get(extension) ?? []), file]);
  }
  return [...byExtension.entries()]
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
    .map(([extension, list]) => typeGroup(extension, list));
}

function byKind(files: ChangedFileDto[]): NewGroup[] {
  return KIND_ORDER.map((kind) => ({
    key: kind,
    label: kind,
    files: files.filter((file) => kindOf(file.path) === kind).sort(sortFiles),
  })).filter(hasFiles);
}

const GROUPERS = { status: byStatus, type: byType, kind: byKind };

/** Groups for the Change, Type and Kind views. Empty groups are left out. */
export function groupFiles(files: ChangedFileDto[], view: keyof typeof GROUPERS): Group[] {
  return GROUPERS[view](files).map((group) => ({ ...group, totals: totals(group.files) }));
}

/** The folders as the paths name them, before single ones are joined. */
interface RawFolder {
  folders: Map<string, RawFolder>;
  files: ChangedFileDto[];
}

function rawTree(files: ChangedFileDto[]): RawFolder {
  const root: RawFolder = { folders: new Map(), files: [] };
  for (const file of files) {
    let folder = root;
    for (const part of file.path.split('/').slice(0, -1)) {
      const known: RawFolder = folder.folders.get(part) ?? { folders: new Map(), files: [] };
      folder.folders.set(part, known);
      folder = known;
    }
    folder.files.push(file);
  }
  return root;
}

const filesInside = (folder: RawFolder): ChangedFileDto[] => [
  ...folder.files,
  ...[...folder.folders.values()].flatMap(filesInside),
];

/** Follows a folder down for as long as it holds one folder and nothing else. */
function joinSingleFolders(key: string, label: string, node: RawFolder) {
  const [only, more] = node.folders;
  if (!only || more || node.files.length) return { key, label, node };
  const [name, inner] = only;
  return joinSingleFolders(key + '/' + name, label + '/' + name, inner);
}

function folderNode(path: string, name: string, raw: RawFolder): FolderNode {
  const { key, label, node } = joinSingleFolders(path, name, raw);
  // Read before the folders inside sort their files.
  const inside = filesInside(node);
  return {
    key,
    label,
    folders: folderNodes(node, key + '/'),
    files: node.files.sort(sortFiles),
    all: inside,
    totals: totals(inside),
    counts: statusCounts(inside),
  };
}

function folderNodes(folder: RawFolder, prefix: string): FolderNode[] {
  return [...folder.folders.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([name, raw]) => folderNode(prefix + name, name, raw));
}

/**
 * The folder tree for the Folders view: only folders that hold a change. A folder whose only content is one subfolder is joined to it
 * ("src/app/orders"), so the tree is not a staircase of single-entry levels.
 */
export function buildTree(files: ChangedFileDto[]): Folder {
  const root = rawTree(files);
  return { folders: folderNodes(root, ''), files: root.files.sort(sortFiles) };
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
