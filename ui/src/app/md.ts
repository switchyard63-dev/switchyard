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
    let m: RegExpMatchArray | null;
    if (part.length > 2 && part.startsWith('`') && part.endsWith('`')) out.push({ k: 'code', v: part.slice(1, -1) });
    else if (
      part.length > 4 &&
      ((part.startsWith('**') && part.endsWith('**')) || (part.startsWith('__') && part.endsWith('__')))
    )
      out.push({ k: 'b', v: part.slice(2, -2) });
    else if (part.length > 4 && part.startsWith('~~') && part.endsWith('~~'))
      out.push({ k: 's', v: part.slice(2, -2) });
    else if ((m = part.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/))) out.push({ k: 'a', v: m[1], href: m[2] });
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

export function parseMd(raw: string): Block[] {
  const hit = cache.get(raw);
  if (hit) return hit;
  const out: Block[] = [];
  const lines = unflatten(raw).split('\n');
  let para: string[] = [];
  let i = 0;
  const flush = () => {
    if (para.length) out.push({ k: 'p', inl: inline(para.join(' ')) });
    para = [];
  };
  while (i < lines.length) {
    const l = lines[i];
    let m: RegExpMatchArray | null;
    if (l.trimStart().startsWith('```')) {
      flush();
      const lang = l.trim().slice(3).trim(),
        buf: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trimStart().startsWith('```')) buf.push(lines[i++]);
      i++;
      out.push({ k: 'code', v: buf.join('\n'), lang });
    } else if ((m = l.match(/^(#{1,6})\s+(.*)$/))) {
      flush();
      out.push({ k: 'h', level: m[1].length, inl: inline(m[2].replace(/\s+#+\s*$/, '')) });
      i++;
    } else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) {
      flush();
      out.push({ k: 'hr' });
      i++;
    } else if (l.trimStart().startsWith('|') && i + 1 < lines.length && isSep(lines[i + 1], l)) {
      flush();
      const head = cells(l).map(inline),
        align = cells(lines[i + 1]).map((c) =>
          c.startsWith(':') && c.endsWith(':') ? 'center' : c.endsWith(':') ? 'right' : 'left',
        );
      i += 2;
      const rows: Inline[][][] = [];
      while (i < lines.length && lines[i].trimStart().startsWith('|')) rows.push(cells(lines[i++]).map(inline));
      out.push({ k: 'table', head, rows, align });
    } else if (l.startsWith('>')) {
      flush();
      const buf: string[] = [];
      while (i < lines.length && lines[i].startsWith('>')) buf.push(lines[i++].replace(/^>\s?/, ''));
      out.push({ k: 'quote', inl: inline(buf.join(' ')) });
    } else if ((m = l.match(LIST))) {
      flush();
      const items: Item[] = [];
      while (i < lines.length && (m = lines[i].match(LIST))) {
        let body = m[3],
          checked: boolean | null = null;
        const t = body.match(/^\[([ xX])\]\s+(.*)$/);
        if (t) {
          checked = t[1] !== ' ';
          body = t[2];
        }
        const ordered = /\d/.test(m[2]);
        items.push({
          inl: inline(body),
          d: Math.min(4, Math.floor(m[1].replace(/\t/g, '  ').length / 2)),
          mark: ordered ? m[2] : '•',
          checked,
        });
        i++;
      }
      out.push({ k: 'list', items });
    } else if (l.trim() === '') {
      flush();
      i++;
    } else {
      para.push(l);
      i++;
    }
  }
  flush();
  if (cache.size > 500) cache.clear();
  cache.set(raw, out);
  return out;
}
