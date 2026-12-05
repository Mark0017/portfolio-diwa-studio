import { BadRequestException, Injectable } from '@nestjs/common';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { htmlToText } from '../common/utils/text';

const MAX_BYTES = 3 * 1024 * 1024;
const TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 4;

/**
 * Fetches a public web page for knowledge ingestion with SSRF protection:
 * only http(s), no credentials in URLs, and no private, loopback or link-local targets
 * (checked on every redirect hop).
 */
@Injectable()
export class UrlFetcherService {
  async fetchPage(rawUrl: string): Promise<{ title?: string; text: string; finalUrl: string }> {
    let url = this.parse(rawUrl);
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      await this.assertPublicHost(url.hostname);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
      let response: Response;
      try {
        response = await fetch(url, {
          redirect: 'manual',
          signal: controller.signal,
          headers: { 'User-Agent': 'KnowledgeIngestBot/1.0', Accept: 'text/html,text/plain;q=0.9,*/*;q=0.5' },
        });
      } catch (error) {
        clearTimeout(timer);
        throw new BadRequestException(`Could not fetch the page: ${(error as Error).message}`);
      }

      if (response.status >= 300 && response.status < 400) {
        clearTimeout(timer);
        const location = response.headers.get('location');
        if (!location) throw new BadRequestException('Redirect without a location.');
        url = this.parse(new URL(location, url).toString());
        continue;
      }
      if (!response.ok) {
        clearTimeout(timer);
        throw new BadRequestException(`The page returned HTTP ${response.status}.`);
      }

      const type = response.headers.get('content-type') ?? '';
      if (!/text\/html|text\/plain|application\/xhtml/i.test(type)) {
        clearTimeout(timer);
        throw new BadRequestException(`Unsupported content type "${type || 'unknown'}". Only HTML and plain-text pages can be ingested.`);
      }
      const body = await this.readLimited(response).finally(() => clearTimeout(timer));
      if (/text\/plain/i.test(type)) return { text: body, finalUrl: url.toString() };
      const { title, text } = htmlToText(body);
      return { title, text, finalUrl: url.toString() };
    }
    throw new BadRequestException('Too many redirects.');
  }

  private parse(raw: string): URL {
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      throw new BadRequestException('Invalid URL.');
    }
    if (!['http:', 'https:'].includes(url.protocol)) throw new BadRequestException('Only http and https URLs are supported.');
    if (url.username || url.password) throw new BadRequestException('URLs with credentials are not allowed.');
    return url;
  }

  private async assertPublicHost(hostname: string): Promise<void> {
    const host = hostname.replace(/^\[|\]$/g, '');
    if (/^(localhost|.*\.local|.*\.internal)$/i.test(host)) throw new BadRequestException('Private hosts are not allowed.');
    const addresses = isIP(host) ? [host] : (await lookup(host, { all: true }).catch(() => [])).map((a) => a.address);
    if (!addresses.length) throw new BadRequestException('The host could not be resolved.');
    if (addresses.some(isPrivateAddress)) throw new BadRequestException('Private or internal addresses are not allowed.');
  }

  private async readLimited(response: Response): Promise<string> {
    const reader = response.body?.getReader();
    if (!reader) return '';
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BYTES) {
        await reader.cancel();
        throw new BadRequestException('The page is larger than 3 MB.');
      }
      chunks.push(value);
    }
    return Buffer.concat(chunks).toString('utf8');
  }
}

export function isPrivateAddress(address: string): boolean {
  if (address.includes(':')) {
    const a = address.toLowerCase();
    if (a === '::1' || a === '::') return true;
    if (a.startsWith('fc') || a.startsWith('fd') || a.startsWith('fe80')) return true;
    const mapped = a.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateAddress(mapped[1]);
    // IPv4-mapped addresses in hex form, e.g. ::ffff:7f00:1 (127.0.0.1).
    const hexMapped = a.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hexMapped) {
      const hi = Number.parseInt(hexMapped[1], 16);
      const lo = Number.parseInt(hexMapped[2], 16);
      return isPrivateAddress(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
    }
    return false;
  }
  const parts = address.split('.').map(Number);
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) return true;
  const [a, b] = parts;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}
