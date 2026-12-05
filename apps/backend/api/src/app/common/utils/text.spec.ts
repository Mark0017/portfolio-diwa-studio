import { describe, expect, it } from 'vitest';
import { chunkText, cleanText, htmlToText, slugify, truncate } from './text';

describe('slugify', () => {
  it('creates URL-safe slugs', () => {
    expect(slugify('Customer Support Bot!')).toBe('customer-support-bot');
    expect(slugify('Café Agent')).toBe('cafe-agent');
    expect(slugify('***')).toBe('agent');
  });
});

describe('cleanText', () => {
  it('normalises whitespace and strips control characters', () => {
    expect(cleanText('a\r\nb\u0000c   d\n\n\n\ne')).toBe('a\nbc d\n\ne');
  });
});

describe('chunkText', () => {
  it('returns one chunk for short text and none for empty text', () => {
    expect(chunkText('Hello world.')).toEqual(['Hello world.']);
    expect(chunkText('   ')).toEqual([]);
  });

  it('splits long text into chunks within the size limit with overlap', () => {
    const paragraph = (n: number) => `Paragraph ${n}. ` + 'This sentence adds some length to the paragraph. '.repeat(8);
    const text = Array.from({ length: 12 }, (_, i) => paragraph(i)).join('\n\n');
    const chunks = chunkText(text, 1200, 200);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) expect(chunk.length).toBeLessThanOrEqual(1200 + 200);
    // Every paragraph marker survives chunking.
    for (let i = 0; i < 12; i++) expect(chunks.some((c) => c.includes(`Paragraph ${i}.`))).toBe(true);
  });

  it('hard-splits a single very long word sequence', () => {
    const chunks = chunkText('x'.repeat(5000), 1000, 100);
    expect(chunks.length).toBeGreaterThanOrEqual(5);
  });
});

describe('htmlToText', () => {
  it('extracts the title and readable text, dropping scripts and styles', () => {
    const { title, text } = htmlToText(
      '<html><head><title>My &amp; Page</title><style>p{}</style></head><body><script>alert(1)</script><p>Hello</p><ul><li>One</li></ul></body></html>',
    );
    expect(title).toBe('My & Page');
    expect(text).toContain('Hello');
    expect(text).toContain('- One');
    expect(text).not.toContain('alert');
  });
});

describe('truncate', () => {
  it('adds an ellipsis only when needed', () => {
    expect(truncate('short', 10)).toBe('short');
    expect(truncate('a long sentence', 6)).toBe('a lon…');
  });
});
