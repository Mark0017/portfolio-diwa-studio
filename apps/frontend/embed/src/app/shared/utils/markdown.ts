/**
 * Minimal, safe Markdown for assistant replies.
 *
 * Every character of the source is HTML-escaped; the only markup in the output is the fixed
 * set of tags generated here (p, br, strong, em, code, pre, ul, ol, li, a, hr). Link targets
 * must be absolute http(s) URLs. Unclosed fences render as code so streaming looks right.
 */

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ESCAPES[c]);
}

/** Placeholder delimiter: NUL is stripped from the input, so slots cannot be forged. */
const SLOT = String.fromCharCode(0);
const SLOT_RE = new RegExp(`${SLOT}(\\d+)${SLOT}`, 'g');
const NUL_RE = new RegExp(SLOT, 'g');

// `code` | [label](url) | bare url
const INLINE_TOKEN =
  /`([^`\n]+)`|\[([^\]\n]{1,300})\]\((https?:\/\/[^\s()<>]+(?:\([^\s()<>]*\)[^\s()<>]*)*)\)|(https?:\/\/[^\s<>"'`]+)/g;

function safeHref(raw: string): string | null {
  try {
    const url = new URL(raw);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

function anchor(href: string, label: string): string {
  return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`;
}

/** Splits trailing punctuation off a bare URL ("see https://x.com." → "https://x.com" + "."). */
function trimUrl(url: string): [string, string] {
  let end = url.length;
  while (end > 0 && /[.,;:!?'")\]]/.test(url[end - 1])) {
    if (url[end - 1] === ')') {
      const head = url.slice(0, end);
      if (head.split('(').length >= head.split(')').length) break;
    }
    end--;
  }
  return [url.slice(0, end), url.slice(end)];
}

function inline(source: string): string {
  const slots: string[] = [];
  const keep = (html: string) => `${SLOT}${slots.push(html) - 1}${SLOT}`;

  const tokenized = source.replace(
    INLINE_TOKEN,
    (match: string, code?: string, label?: string, linkUrl?: string, bare?: string) => {
      if (code !== undefined) return keep(`<code>${escapeHtml(code)}</code>`);
      if (label !== undefined && linkUrl !== undefined) {
        const href = safeHref(linkUrl);
        return href ? keep(anchor(href, label)) : match;
      }
      if (bare !== undefined) {
        const [url, rest] = trimUrl(bare);
        const href = safeHref(url);
        return href ? keep(anchor(href, url)) + rest : match;
      }
      return match;
    },
  );

  return escapeHtml(tokenized)
    .replace(/\*\*(?=\S)([^\n]*?\S)\*\*/g, '<strong>$1</strong>')
    .replace(/__(?=\S)([^\n]*?\S)__/g, '<strong>$1</strong>')
    .replace(/(^|[^*\w])\*(?=[^\s*])([^*\n]*?[^\s*])\*(?![*\w])/g, '$1<em>$2</em>')
    .replace(/(^|[^_\w])_(?=[^\s_])([^_\n]*?[^\s_])_(?![_\w])/g, '$1<em>$2</em>')
    .replace(SLOT_RE, (_: string, index: string) => slots[Number(index)] ?? '');
}

interface ListBlock {
  tag: 'ul' | 'ol';
  start: number;
  items: string[];
}

/** Collects block-level output line by line. */
class BlockWriter {
  private readonly out: string[] = [];
  private paragraph: string[] = [];
  private list: ListBlock | null = null;

  get inList(): boolean {
    return this.list !== null;
  }

  raw(html: string): void {
    this.flush();
    this.out.push(html);
  }

  line(text: string): void {
    this.flushList();
    this.paragraph.push(text);
  }

  item(tag: 'ul' | 'ol', text: string, start: number): void {
    this.flushParagraph();
    if (!this.list || this.list.tag !== tag) {
      this.flushList();
      this.list = { tag, start, items: [] };
    }
    this.list.items.push(text);
  }

  /** Indented line continuing the previous list item. */
  continueItem(text: string): void {
    const items = this.list?.items;
    if (items?.length) items[items.length - 1] += ' ' + text;
  }

  flush(): void {
    this.flushParagraph();
    this.flushList();
  }

  html(): string {
    this.flush();
    return this.out.join('');
  }

  private flushParagraph(): void {
    if (this.paragraph.length) this.out.push(`<p>${this.paragraph.map(inline).join('<br>')}</p>`);
    this.paragraph = [];
  }

  private flushList(): void {
    const list = this.list;
    if (list) {
      const start = list.tag === 'ol' && list.start !== 1 ? ` start="${list.start}"` : '';
      const items = list.items.map((item) => `<li>${inline(item)}</li>`).join('');
      this.out.push(`<${list.tag}${start}>${items}</${list.tag}>`);
    }
    this.list = null;
  }
}

const FENCE = /^\s*```/;
const FENCE_END = /^\s*```\s*$/;
const BULLET = /^\s*[-*+•]\s+(.*)$/;
const ORDERED = /^\s*(\d{1,9})[.)]\s+(.*)$/;
const HEADING = /^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/;
const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/;
const CONTINUATION = /^\s{2,}\S/;

export function renderMarkdown(source: string): string {
  const lines = source.replace(NUL_RE, '').replace(/\r\n?/g, '\n').split('\n');
  const writer = new BlockWriter();

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (FENCE.test(line)) {
      const code: string[] = [];
      while (i + 1 < lines.length && !FENCE_END.test(lines[i + 1])) code.push(lines[++i]);
      i++; // closing fence (or end of input while streaming)
      writer.raw(`<pre><code>${escapeHtml(code.join('\n'))}</code></pre>`);
      continue;
    }

    const bullet = BULLET.exec(line);
    const ordered = ORDERED.exec(line);
    const heading = HEADING.exec(line);

    if (!line.trim()) {
      writer.flush();
    } else if (RULE.test(line)) {
      writer.raw('<hr>');
    } else if (bullet) {
      writer.item('ul', bullet[1], 1);
    } else if (ordered) {
      writer.item('ol', ordered[2], Number(ordered[1]));
    } else if (heading) {
      writer.raw(`<p><strong>${inline(heading[1])}</strong></p>`);
    } else if (writer.inList && CONTINUATION.test(line)) {
      writer.continueItem(line.trim());
    } else {
      writer.line(line);
    }
  }
  return writer.html();
}

/** Plain text for screen-reader announcements and the copy button. */
export function toPlainText(source: string): string {
  return source
    .replace(/```[^\n]*\n?/g, '')
    .replace(/\*\*|__|`/g, '')
    .replace(/\[([^\]\n]+)\]\((https?:[^)\s]+)\)/g, '$1 ($2)')
    .trim();
}
