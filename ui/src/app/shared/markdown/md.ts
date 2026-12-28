/** A small, safe Markdown reader for agent replies. It never produces HTML: it returns plain data the UI renders with Angular templates. */
export type Inline = {
  k: 'text' | 'code' | 'b' | 'i' | 's' | 'a';
  v: string;
  href?: string;
};
export type Item = {
  inl: Inline[];
  d: number;
  mark: string;
  checked: boolean | null;
};
export type Block =
  | { k: 'p'; inl: Inline[] }
  | { k: 'h'; level: number; inl: Inline[] }
  | { k: 'list'; items: Item[] }
  | { k: 'code'; v: string; lang: string }
  | { k: 'table'; head: Inline[][]; rows: Inline[][][]; align: string[] }
  | { k: 'quote'; inl: Inline[] }
  | { k: 'hr' };

const LIST = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const TOKENS =
  /(`[^`]+`|\*\*[^*]+\*\*|__[^_]+__|~~[^~]+~~|\[[^\]]+\]\(https?:\/\/[^\s)]+\)|https?:\/\/[^\s<>)\]]+|(?<![\w*])\*[^*\s][^*]*\*(?![\w*])|(?<![\w_])_[^_\s][^_]*_(?![\w_]))/;
const cache = new Map<string, Block[]>();

export function inline(s: string): Inline[] {
  const out: Inline[] = [];
  for (const part of s.split(TOKENS)) {
    if (!part) continue;
    const [link, name = '', address] = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(part) ?? [];
    if (part.length > 2 && part.startsWith('`') && part.endsWith('`')) out.push({ k: 'code', v: part.slice(1, -1) });
    else if (
      part.length > 4 &&
      ((part.startsWith('**') && part.endsWith('**')) || (part.startsWith('__') && part.endsWith('__')))
    )
      out.push({ k: 'b', v: part.slice(2, -2) });
    else if (part.length > 4 && part.startsWith('~~') && part.endsWith('~~'))
      out.push({ k: 's', v: part.slice(2, -2) });
    else if (link) out.push({ k: 'a', v: name, href: address });
    else if (/^https?:\/\/\S+$/.test(part)) {
      const u = part.replace(/[.,;:!?]+$/, '');
      out.push({ k: 'a', v: u, href: u });
      if (u.length < part.length) out.push({ k: 'text', v: part.slice(u.length) });
    } else if (
      part.length > 2 &&
      ((part.startsWith('*') && part.endsWith('*')) || (part.startsWith('_') && part.endsWith('_')))
    )
      out.push({ k: 'i', v: part.slice(1, -1) });
    else out.push({ k: 'text', v: part });
  }
  return out;
}

const cells = (l: string) =>
  l
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());
/** One dash in a cell is enough, but it is also how people write "none", so then the row must have pipes and match the heading cell for cell. */
const isSep = (l: string, head: string) =>
  /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(l) &&
  (cells(l).every((c) => c.includes('--')) || (l.includes('|') && cells(l).length === cells(head).length));

/** Models sometimes put a whole table on one line; split it back into rows so it still renders as a table. */
function unflatten(text: string): string {
  return text
    .split('\n')
    .map((l) => {
      if (!/^\s*\|.*\|\s*\|\s*\|?-{2}/.test(l) && !/\|\s*\|\s*:?-{3}/.test(l)) return l;
      return l.replace(/\|\s*\|(?=\s*[^\s|])/g, '|\n|');
    })
    .join('\n');
}

/** One line of a list, or null when it is something else. */
function listItem(line: string): Item | null {
  const [found, indent = '', marker = '', rest = ''] = LIST.exec(line) ?? [];
  if (found === undefined) return null;
  const [box, tick, task = ''] = /^\[([ xX])\]\s+(.*)$/.exec(rest) ?? [];
  return {
    inl: inline(box ? task : rest),
    d: Math.min(4, Math.floor(indent.replace(/\t/g, '  ').length / 2)),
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
  let para: string[] = [];
  let at = 0;
  const flush = () => {
    if (para.length) out.push({ k: 'p', inl: inline(para.join(' ')) });
    para = [];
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
      const code = take((l) => !isFence(l));
      at++;
      add({ k: 'code', v: code.join('\n'), lang: line.trim().slice(3).trim() });
    } else if (heading) {
      at++;
      add({ k: 'h', level: hashes.length, inl: inline(title.replace(/\s+#+\s*$/, '')) });
    } else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      at++;
      add({ k: 'hr' });
    } else if (isRow(line) && next !== undefined && isSep(next, line)) {
      at += 2;
      const rows = take(isRow).map((row) => cells(row).map(inline));
      add({ k: 'table', head: cells(line).map(inline), rows, align: cells(next).map(alignOf) });
    } else if (line.startsWith('>')) {
      const quoted = take((l) => l.startsWith('>')).map((l) => l.replace(/^>\s?/, ''));
      add({ k: 'quote', inl: inline(quoted.join(' ')) });
    } else if (LIST.test(line)) {
      const items = take((l) => LIST.test(l)).flatMap((l) => listItem(l) ?? []);
      add({ k: 'list', items });
    } else {
      at++;
      if (line.trim() === '') flush();
      else para.push(line);
    }
  }
  flush();
  if (cache.size > 500) cache.clear();
  cache.set(raw, out);
  return out;
}
