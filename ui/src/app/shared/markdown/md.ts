/** A small, safe Markdown reader for agent replies. It never produces HTML: it returns plain data the UI renders with Angular templates. */
export type Inline = {
  kind: 'text' | 'code' | 'b' | 'i' | 's' | 'a';
  text: string;
  href?: string;
};
export type Item = {
  content: Inline[];
  depth: number;
  mark: string;
  checked: boolean | null;
};
export type Block =
  | { kind: 'p'; content: Inline[] }
  | { kind: 'h'; level: number; content: Inline[] }
  | { kind: 'list'; items: Item[] }
  | { kind: 'code'; text: string; lang: string }
  | { kind: 'table'; head: Inline[][]; rows: Inline[][][]; align: string[] }
  | { kind: 'quote'; content: Inline[] }
  | { kind: 'hr' };

const LIST = /^(?<indent>\s*)(?<marker>[-*+]|\d+[.)])\s+(?<rest>.*)$/;
const CHECKBOX = /^\[(?<tick>[ xX])\]\s+(?<task>.*)$/;
const HEADING = /^(?<hashes>#{1,6})\s+(?<title>.*)$/;
const HORIZONTAL_RULE = /^\s*(?<bullet>[-*_])(?:\s*\k<bullet>){2,}\s*$/;
const NAMED_LINK = /^\[(?<name>[^\]]+)\]\((?<address>https?:\/\/[^\s)]+)\)$/;
const BARE_LINK = /^https?:\/\/\S+$/;
const SEPARATOR_ROW = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;
/** A table that starts and goes on to its dashes on one line. */
const FLAT_TABLE = /^\s*\|.*\|\s*\|\s*\|?-{2}/;
const FLAT_SEPARATOR = /\|\s*\|\s*:?-{3}/;
const TOKENS =
  /(`[^`]+`|\*\*[^*]+\*\*|__[^_]+__|~~[^~]+~~|\[[^\]]+\]\(https?:\/\/[^\s)]+\)|https?:\/\/[^\s<>)\]]+|(?<![\w*])\*[^*\s][^*]*\*(?![\w*])|(?<![\w_])_[^_\s][^_]*_(?![\w_]))/;
const cache = new Map<string, Block[]>();

/** Whether there is something between the mark at the start and the same one at the end. */
const isWrapped = (part: string, mark: string) =>
  part.length > 2 * mark.length && part.startsWith(mark) && part.endsWith(mark);

/** A link written as its address. Punctuation after it belongs to the sentence. */
function bareLink(part: string): Inline[] {
  const url = part.replace(/[.,;:!?]+$/, '');
  const link: Inline = { kind: 'a', text: url, href: url };
  return url.length < part.length ? [link, { kind: 'text', text: part.slice(url.length) }] : [link];
}

/** One stretch between the places where TOKENS splits the text. */
function readToken(part: string): Inline[] {
  if (isWrapped(part, '`')) return [{ kind: 'code', text: part.slice(1, -1) }];
  if (isWrapped(part, '**') || isWrapped(part, '__')) return [{ kind: 'b', text: part.slice(2, -2) }];
  if (isWrapped(part, '~~')) return [{ kind: 's', text: part.slice(2, -2) }];
  const { name = '', address } = NAMED_LINK.exec(part)?.groups ?? {};
  if (address) return [{ kind: 'a', text: name, href: address }];
  if (BARE_LINK.test(part)) return bareLink(part);
  if (isWrapped(part, '*') || isWrapped(part, '_')) return [{ kind: 'i', text: part.slice(1, -1) }];
  return [{ kind: 'text', text: part }];
}

export const inline = (text: string): Inline[] => text.split(TOKENS).filter(Boolean).flatMap(readToken);

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
/** One dash in a cell is enough, but it is also how people write "none", so then the row must have pipes and match the heading cell for cell. */
const isSeparatorRow = (line: string, head: string) =>
  SEPARATOR_ROW.test(line) &&
  (cells(line).every((cell) => cell.includes('--')) ||
    (line.includes('|') && cells(line).length === cells(head).length));

/** Models sometimes put a whole table on one line; split it back into rows so it still renders as a table. */
function unflatten(text: string): string {
  return text
    .split('\n')
    .map((line) => {
      if (!FLAT_TABLE.test(line) && !FLAT_SEPARATOR.test(line)) return line;
      return line.replace(/\|\s*\|(?=\s*[^\s|])/g, '|\n|');
    })
    .join('\n');
}

/** One line of a list, or null when it is something else. */
function listItem(line: string): Item | null {
  const found = LIST.exec(line)?.groups;
  if (!found) return null;
  const { indent = '', marker = '', rest = '' } = found;
  const { tick, task = '' } = CHECKBOX.exec(rest)?.groups ?? {};
  return {
    content: inline(tick ? task : rest),
    depth: Math.min(4, Math.floor(indent.replace(/\t/g, '  ').length / 2)),
    mark: /\d/.test(marker) ? marker : '•',
    checked: tick ? tick !== ' ' : null,
  };
}

function alignOf(cell: string): 'left' | 'center' | 'right' {
  if (!cell.endsWith(':')) return 'left';
  return cell.startsWith(':') ? 'center' : 'right';
}

const isFence = (line: string) => line.trimStart().startsWith('```');
const isRow = (line: string) => line.trimStart().startsWith('|');

/** A block, and the number of the first line after it. */
interface Read {
  block: Block;
  end: number;
}
/** Reads the block that starts at line `at`, or gives null when another kind starts there. */
type BlockReader = (lines: readonly string[], at: number) => Read | null;

/** The lines from `start` on, for as long as they fit. */
function linesWhile(lines: readonly string[], start: number, fits: (line: string) => boolean): string[] {
  let end = start;
  while (end < lines.length && fits(lines[end]!)) end++;
  return lines.slice(start, end);
}

const readFence: BlockReader = (lines, at) => {
  const line = lines[at]!;
  if (!isFence(line)) return null;
  const code = linesWhile(lines, at + 1, (following) => !isFence(following));
  const block: Block = { kind: 'code', text: code.join('\n'), lang: line.trim().slice(3).trim() };
  return { block, end: at + code.length + 2 };
};

const readHeading: BlockReader = (lines, at) => {
  const found = HEADING.exec(lines[at]!)?.groups;
  if (!found) return null;
  const { hashes = '', title = '' } = found;
  return { block: { kind: 'h', level: hashes.length, content: inline(title.replace(/\s+#+\s*$/, '')) }, end: at + 1 };
};

const readRule: BlockReader = (lines, at) =>
  HORIZONTAL_RULE.test(lines[at]!) ? { block: { kind: 'hr' }, end: at + 1 } : null;

const readTable: BlockReader = (lines, at) => {
  const head = lines[at]!;
  const separator = lines[at + 1];
  if (!isRow(head) || separator === undefined || !isSeparatorRow(separator, head)) return null;
  const rows = linesWhile(lines, at + 2, isRow);
  const block: Block = {
    kind: 'table',
    head: cells(head).map(inline),
    rows: rows.map((row) => cells(row).map(inline)),
    align: cells(separator).map(alignOf),
  };
  return { block, end: at + 2 + rows.length };
};

const readQuote: BlockReader = (lines, at) => {
  const quoted = linesWhile(lines, at, (line) => line.startsWith('>'));
  if (!quoted.length) return null;
  const text = quoted.map((quote) => quote.replace(/^>\s?/, '')).join(' ');
  return { block: { kind: 'quote', content: inline(text) }, end: at + quoted.length };
};

const readList: BlockReader = (lines, at) => {
  const listed = linesWhile(lines, at, (line) => LIST.test(line));
  if (!listed.length) return null;
  return { block: { kind: 'list', items: listed.flatMap((line) => listItem(line) ?? []) }, end: at + listed.length };
};

/** Tried in this order: a line of dashes is a rule before it is a list. */
const BLOCK_READERS = [readFence, readHeading, readRule, readTable, readQuote, readList];

function readBlock(lines: readonly string[], at: number): Read | null {
  for (const reader of BLOCK_READERS) {
    const read = reader(lines, at);
    if (read) return read;
  }
  return null;
}

/** Lines that start no other block are joined into paragraphs, which a blank line ends. */
function readBlocks(lines: readonly string[]): Block[] {
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  const endParagraph = () => {
    if (paragraph.length) blocks.push({ kind: 'p', content: inline(paragraph.join(' ')) });
    paragraph = [];
  };
  let at = 0;
  while (at < lines.length) {
    const read = readBlock(lines, at);
    if (read) {
      endParagraph();
      blocks.push(read.block);
      at = read.end;
      continue;
    }
    const line = lines[at]!;
    if (line.trim() === '') endParagraph();
    else paragraph.push(line);
    at++;
  }
  endParagraph();
  return blocks;
}

export function parseMd(raw: string): Block[] {
  const hit = cache.get(raw);
  if (hit) return hit;
  const blocks = readBlocks(unflatten(raw).split('\n'));
  if (cache.size > 500) cache.clear();
  cache.set(raw, blocks);
  return blocks;
}
