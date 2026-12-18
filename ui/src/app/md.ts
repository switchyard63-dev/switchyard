/** A tiny, safe Markdown reader for agent replies: paragraphs, headings, lists, code fences, `code` and **bold**. No HTML is ever produced. */
export type Inline = { k: 'text' | 'code' | 'b'; v: string };
export type Block = { k: 'p' | 'h' | 'ul' | 'code'; v?: string; lang?: string; inl?: Inline[]; items?: Inline[][] };

const LIST = /^\s*([-*]|\d+\.)\s+/;
const cache = new Map<string, Block[]>();

export function inline(s: string): Inline[] {
  const out: Inline[] = [];
  for (const part of s.split(/(`[^`]+`|\*\*[^*]+\*\*)/)) {
    if (!part) continue;
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) out.push({ k: 'code', v: part.slice(1, -1) });
    else if (part.startsWith('**') && part.endsWith('**') && part.length > 4) out.push({ k: 'b', v: part.slice(2, -2) });
    else out.push({ k: 'text', v: part });
  }
  return out;
}

export function parseMd(text: string): Block[] {
  const hit = cache.get(text);
  if (hit) return hit;
  const out: Block[] = [];
  const lines = text.split('\n');
  let para: string[] = [];
  let i = 0;
  const flush = () => {
    if (para.length) out.push({ k: 'p', inl: inline(para.join(' ')) });
    para = [];
  };
  while (i < lines.length) {
    const l = lines[i];
    if (l.startsWith('```')) {
      flush();
      const lang = l.slice(3).trim();
      const buf: string[] = [];
      i++;
      while (i < lines.length && !lines[i].startsWith('```')) buf.push(lines[i++]);
      i++;
      out.push({ k: 'code', v: buf.join('\n'), lang });
    } else if (/^#{1,6}\s/.test(l)) {
      flush();
      out.push({ k: 'h', inl: inline(l.replace(/^#+\s*/, '')) });
      i++;
    } else if (LIST.test(l)) {
      flush();
      const items: Inline[][] = [];
      while (i < lines.length && LIST.test(lines[i])) items.push(inline(lines[i++].replace(LIST, '')));
      out.push({ k: 'ul', items });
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
  cache.set(text, out);
  return out;
}
