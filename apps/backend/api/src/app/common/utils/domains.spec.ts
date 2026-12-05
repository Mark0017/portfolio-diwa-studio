import { describe, expect, it } from 'vitest';
import { isOriginAllowed, normalizeDomainEntry, toOrigin } from './domains';

describe('normalizeDomainEntry', () => {
  it('keeps hostnames, wildcards and ports in lowercase', () => {
    expect(normalizeDomainEntry('  Example.COM ')).toBe('example.com');
    expect(normalizeDomainEntry('*.Example.com')).toBe('*.example.com');
    expect(normalizeDomainEntry('localhost:8080')).toBe('localhost:8080');
  });

  it('reduces full URLs to their origin and strips paths', () => {
    expect(normalizeDomainEntry('https://Shop.example.com/some/page?x=1')).toBe('https://shop.example.com');
    expect(normalizeDomainEntry('example.com/pricing')).toBe('example.com');
  });

  it('rejects invalid input', () => {
    expect(normalizeDomainEntry('')).toBeNull();
    expect(normalizeDomainEntry('not a domain')).toBeNull();
    expect(normalizeDomainEntry('*.')).toBeNull();
    expect(normalizeDomainEntry('exa_mple.com')).toBeNull();
    expect(normalizeDomainEntry('javascript:alert(1)')).toBeNull();
  });
});

describe('isOriginAllowed', () => {
  it('matches exact hosts on any scheme and port-less origins', () => {
    expect(isOriginAllowed('https://example.com', ['example.com'])).toBe(true);
    expect(isOriginAllowed('http://example.com', ['example.com'])).toBe(true);
    expect(isOriginAllowed('https://www.example.com', ['example.com'])).toBe(false);
  });

  it('does not match look-alike domains', () => {
    expect(isOriginAllowed('https://example.com.evil.net', ['example.com'])).toBe(false);
    expect(isOriginAllowed('https://evilexample.com', ['*.example.com'])).toBe(false);
    expect(isOriginAllowed('https://evil.net', ['*.example.com'])).toBe(false);
  });

  it('matches wildcard subdomains but not the apex', () => {
    expect(isOriginAllowed('https://shop.example.com', ['*.example.com'])).toBe(true);
    expect(isOriginAllowed('https://a.b.example.com', ['*.example.com'])).toBe(true);
    expect(isOriginAllowed('https://example.com', ['*.example.com'])).toBe(false);
  });

  it('respects ports and full-origin entries', () => {
    expect(isOriginAllowed('http://localhost:4200', ['localhost:4200'])).toBe(true);
    expect(isOriginAllowed('http://localhost:4300', ['localhost:4200'])).toBe(false);
    expect(isOriginAllowed('https://example.com', ['https://example.com'])).toBe(true);
    expect(isOriginAllowed('http://example.com', ['https://example.com'])).toBe(false);
  });

  it('rejects missing, opaque and malformed origins', () => {
    expect(isOriginAllowed(undefined, ['example.com'])).toBe(false);
    expect(isOriginAllowed('null', ['example.com'])).toBe(false);
    expect(isOriginAllowed('not a url', ['example.com'])).toBe(false);
    expect(isOriginAllowed('https://example.com', [])).toBe(false);
  });
});

describe('toOrigin', () => {
  it('extracts the origin of a URL', () => {
    expect(toOrigin('https://example.com/a/b?c=d')).toBe('https://example.com');
    expect(toOrigin('garbage')).toBeUndefined();
    expect(toOrigin(undefined)).toBeUndefined();
  });
});
