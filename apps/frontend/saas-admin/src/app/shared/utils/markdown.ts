/**
 * Tiny, safe markdown subset for assistant replies: paragraphs, headings, bullet and
 * numbered lists, fenced code, bold, italic, inline code and http(s)/mailto links.
 * Produces plain data rendered by <app-rich-text> with text bindings only (no innerHTML),
 * so model output can never inject markup.
 */
export interface Inline {
  kind: 'text' | 'strong' | 'em' | 'code' | 'link';
  text: string;
  href?: string;
}

export interface Block {
  kind: 'p' | 'h' | 'code' | 'ul' | 'ol';
  inlines?: Inline[];
  items?: Inline[][];
  text?: string;
  level?: number;
  start?: number;
}

const INLINE_RE =
  /`([^`\n]+)`|\*\*([^*\n]+?)\*\*|__([^_\n]+?)__|\[([^\]\n]+)\]\(((?:https?:\/\/|mailto:)[^\s)]+)\)|(https?:\/\/[^\s<>()]*[^\s<>().,;:!?'"])|\*([^*\s][^*\n]*?)\*|(?<![\w])_([^_\s][^_\n]*?)_(?![\w])/g;

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  INLINE_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = INLINE_RE.exec(text))) {
    if (match.index > last) out.push({ kind: 'text', text: text.slice(last, match.index) });
    if (match[1] !== undefined) out.push({ kind: 'code', text: match[1] });
    else if (match[2] !== undefined || match[3] !== undefined) out.push({ kind: 'strong', text: match[2] ?? match[3] });
    else if (match[4] !== undefined) out.push({ kind: 'link', text: match[4], href: match[5] });
    else if (match[6] !== undefined) out.push({ kind: 'link', text: match[6], href: match[6] });
    else out.push({ kind: 'em', text: match[7] ?? match[8] ?? '' });
    last = INLINE_RE.lastIndex;
  }
  if (last < text.length) out.push({ kind: 'text', text: text.slice(last) });
  return out;
}

const BULLET = /^\s*[-*•]\s+/;
const NUMBERED = /^\s*(\d+)[.)]\s+/;

export function parseMarkdown(source: string): Block[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  const flush = () => {
    if (paragraph.length) blocks.push({ kind: 'p', inlines: parseInline(paragraph.join('\n')) });
    paragraph = [];
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.trim().startsWith('```')) {
      flush();
      const code: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) code.push(lines[i++]);
      i++;
      blocks.push({ kind: 'code', text: code.join('\n') });
      continue;
    }
    if (!line.trim()) {
      flush();
      i++;
      continue;
    }
    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    if (heading) {
      flush();
      blocks.push({ kind: 'h', level: heading[1].length, inlines: parseInline(heading[2]) });
      i++;
      continue;
    }
    if (BULLET.test(line)) {
      flush();
      const items: Inline[][] = [];
      while (i < lines.length && BULLET.test(lines[i])) items.push(parseInline(lines[i++].replace(BULLET, '')));
      blocks.push({ kind: 'ul', items });
      continue;
    }
    const numbered = NUMBERED.exec(line);
    if (numbered) {
      flush();
      const items: Inline[][] = [];
      while (i < lines.length && NUMBERED.test(lines[i])) items.push(parseInline(lines[i++].replace(NUMBERED, '')));
      blocks.push({ kind: 'ol', items, start: Number(numbered[1]) });
      continue;
    }
    paragraph.push(line);
    i++;
  }
  flush();
  return blocks;
}
