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

const LIST = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const TOKENS =
  /(`[^`]+`|\*\*[^*]+\*\*|__[^_]+__|~~[^~]+~~|\[[^\]]+\]\(https?:\/\/[^\s)]+\)|https?:\/\/[^\s<>)\]]+|(?<![\w*])\*[^*\s][^*]*\*(?![\w*])|(?<![\w_])_[^_\s][^_]*_(?![\w_]))/;
const cache = new Map<string, Block[]>();

export function inline(text: string): Inline[] {
  const out: Inline[] = [];
  for (const part of text.split(TOKENS)) {
    if (!part) continue;
    const [link, name = '', address] = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(part) ?? [];
    if (part.length > 2 && part.startsWith('`') && part.endsWith('`'))
      out.push({ kind: 'code', text: part.slice(1, -1) });
    else if (
      part.length > 4 &&
      ((part.startsWith('**') && part.endsWith('**')) || (part.startsWith('__') && part.endsWith('__')))
    )
      out.push({ kind: 'b', text: part.slice(2, -2) });
    else if (part.length > 4 && part.startsWith('~~') && part.endsWith('~~'))
      out.push({ kind: 's', text: part.slice(2, -2) });
    else if (link) out.push({ kind: 'a', text: name, href: address });
    else if (/^https?:\/\/\S+$/.test(part)) {
      const url = part.replace(/[.,;:!?]+$/, '');
      out.push({ kind: 'a', text: url, href: url });
      if (url.length < part.length) out.push({ kind: 'text', text: part.slice(url.length) });
    } else if (
      part.length > 2 &&
      ((part.startsWith('*') && part.endsWith('*')) || (part.startsWith('_') && part.endsWith('_')))
    )
      out.push({ kind: 'i', text: part.slice(1, -1) });
    else out.push({ kind: 'text', text: part });
  }
  return out;
}

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
/** One dash in a cell is enough, but it is also how people write "none", so then the row must have pipes and match the heading cell for cell. */
const isSeparatorRow = (line: string, head: string) =>
  /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(line) &&
  (cells(line).every((cell) => cell.includes('--')) ||
    (line.includes('|') && cells(line).length === cells(head).length));

/** Models sometimes put a whole table on one line; split it back into rows so it still renders as a table. */
function unflatten(text: string): string {
  return text
    .split('\n')
    .map((line) => {
      if (!/^\s*\|.*\|\s*\|\s*\|?-{2}/.test(line) && !/\|\s*\|\s*:?-{3}/.test(line)) return line;
      return line.replace(/\|\s*\|(?=\s*[^\s|])/g, '|\n|');
    })
    .join('\n');
}

/** One line of a list, or null when it is something else. */
function listItem(line: string): Item | null {
  const [found, indent = '', marker = '', rest = ''] = LIST.exec(line) ?? [];
  if (found === undefined) return null;
  const [box, tick, task = ''] = /^\[([ xX])\]\s+(.*)$/.exec(rest) ?? [];
  return {
    content: inline(box ? task : rest),
    depth: Math.min(4, Math.floor(indent.replace(/\t/g, '  ').length / 2)),
    mark: /\d/.test(marker) ? marker : '•',
    checked: box ? tick !== ' ' : null,
  };
}

const alignOf = (cell: string) =>
  cell.startsWith(':') && cell.endsWith(':') ? 'center' : cell.endsWith(':') ? 'right' : 'left';

const isFence = (line: string) => line.trimStart().startsWith('```');
const isRow = (line: string) => line.trimStart().startsWith('|');

export function parseMd(raw: string): Block[] {
  const hit = cache.get(raw);
  if (hit) return hit;
  const out: Block[] = [];
  const lines = unflatten(raw).split('\n');
  let paragraph: string[] = [];
  let at = 0;
  const flush = () => {
    if (paragraph.length) out.push({ kind: 'p', content: inline(paragraph.join(' ')) });
    paragraph = [];
  };
  const add = (block: Block) => {
    flush();
    out.push(block);
  };
  /** The lines from here on, for as long as they fit. */
  const take = (fits: (line: string) => boolean): string[] => {
    const taken: string[] = [];
    for (let line = lines[at]; line !== undefined && fits(line); line = lines[++at]) taken.push(line);
    return taken;
  };
  for (let line = lines[at]; line !== undefined; line = lines[at]) {
    const next = lines[at + 1];
    const [heading, hashes = '', title = ''] = /^(#{1,6})\s+(.*)$/.exec(line) ?? [];
    if (isFence(line)) {
      at++;
      const code = take((following) => !isFence(following));
      at++;
      add({ kind: 'code', text: code.join('\n'), lang: line.trim().slice(3).trim() });
    } else if (heading) {
      at++;
      add({ kind: 'h', level: hashes.length, content: inline(title.replace(/\s+#+\s*$/, '')) });
    } else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      at++;
      add({ kind: 'hr' });
    } else if (isRow(line) && next !== undefined && isSeparatorRow(next, line)) {
      at += 2;
      const rows = take(isRow).map((row) => cells(row).map(inline));
      add({ kind: 'table', head: cells(line).map(inline), rows, align: cells(next).map(alignOf) });
    } else if (line.startsWith('>')) {
      const quoted = take((following) => following.startsWith('>')).map((quote) => quote.replace(/^>\s?/, ''));
      add({ kind: 'quote', content: inline(quoted.join(' ')) });
    } else if (LIST.test(line)) {
      const items = take((following) => LIST.test(following)).flatMap((entry) => listItem(entry) ?? []);
      add({ kind: 'list', items });
    } else {
      at++;
      if (line.trim() === '') flush();
      else paragraph.push(line);
    }
  }
  flush();
  if (cache.size > 500) cache.clear();
  cache.set(raw, out);
  return out;
}
