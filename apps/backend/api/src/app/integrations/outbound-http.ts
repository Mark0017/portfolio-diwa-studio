import { Injectable } from '@nestjs/common';
import { lookup, type LookupAddress } from 'node:dns';
import type { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { isIP, type LookupFunction } from 'node:net';
import { isPrivateAddress } from '../knowledge/url-fetcher.service';

const TIMEOUT_MS = 10_000;
const MAX_REPLY_BYTES = 1024 * 1024;

export interface OutboundRequest {
  method: 'GET' | 'POST';
  url: string;
  headers?: Record<string, string>;
  /** Sent as the JSON body. */
  json?: unknown;
  /** Sent as a form instead, which is what sign-in services expect. */
  form?: Record<string, string>;
  /** Accepts a longer reply than the usual 1 MB. */
  maxReplyBytes?: number;
}

export interface OutboundResponse {
  status: number;
  /** A 2xx status. Redirects are not followed, so they are not ok. */
  ok: boolean;
  text: string;
  /** The reply when it is JSON, otherwise null. */
  json: unknown;
}

/** A problem with an integration, worded for the owner. Never contains keys. */
export class IntegrationError extends Error {}

/**
 * Calls to the owner's apps. Only public HTTPS addresses can be reached, so an integration
 * cannot be pointed at this server's own network.
 */
@Injectable()
export class OutboundHttp {
  async request({ url, ...options }: OutboundRequest): Promise<OutboundResponse> {
    return exchange(httpsRequest, publicHttpsUrl(url), { ...options, lookup: publicOnly(lookup as Resolver) });
  }
}

/** Checks an address before it is saved or called. */
export function publicHttpsUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new IntegrationError('Enter a valid web address that starts with https://.');
  }
  if (url.protocol !== 'https:') throw new IntegrationError('The address must start with https://.');
  if (url.username || url.password) throw new IntegrationError('The address cannot contain a user name or password.');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (/^localhost$|\.(localhost|local|internal)$/i.test(host) || (isIP(host) && isPrivateAddress(host))) throw notPublic();
  return url;
}

const notPublic = () => new IntegrationError('The address must be reachable on the public internet.');

type Resolver = (
  hostname: string,
  options: { all: true },
  callback: (error: NodeJS.ErrnoException | null, addresses: LookupAddress[]) => void,
) => void;

/** A DNS lookup for the connection itself that fails when the name leads to a private address. */
export function publicOnly(resolve: Resolver): LookupFunction {
  return (hostname, options, callback) =>
    resolve(hostname, { ...options, all: true }, (error, addresses) => {
      if (error) return callback(error, []);
      if (!addresses.length || addresses.some(({ address }) => isPrivateAddress(address))) return callback(notPublic(), []);
      if (options.all) return callback(null, addresses);
      callback(null, addresses[0].address, addresses[0].family);
    });
}

/** One request and its whole reply, within a time and size limit. */
export function exchange(
  request: typeof httpRequest,
  url: URL,
  options: Omit<OutboundRequest, 'url'> & { lookup?: LookupFunction; timeoutMs?: number },
): Promise<OutboundResponse> {
  const body = options.form
    ? new URLSearchParams(options.form).toString()
    : options.json === undefined ? undefined : JSON.stringify(options.json);
  const type = options.form ? 'application/x-www-form-urlencoded' : 'application/json';
  const maxBytes = options.maxReplyBytes ?? MAX_REPLY_BYTES;
  return new Promise((resolve, reject) => {
    const fail = (error: Error) => {
      clearTimeout(timer);
      reject(error instanceof IntegrationError ? error : new IntegrationError(`${url.hostname} could not be reached.`));
      req.destroy();
    };
    const req = request(url, {
      method: options.method,
      lookup: options.lookup,
      headers: {
        Accept: 'application/json, text/plain;q=0.9',
        'User-Agent': 'AgentIntegrations/1.0',
        ...(body === undefined ? {} : { 'Content-Type': type, 'Content-Length': Buffer.byteLength(body) }),
        ...options.headers,
      },
    });
    const timer = setTimeout(
      () => fail(new IntegrationError(`${url.hostname} did not answer in time.`)),
      options.timeoutMs ?? TIMEOUT_MS,
    );
    req.on('error', fail);
    req.on('response', (res) => {
      const chunks: Buffer[] = [];
      let size = 0;
      res.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > maxBytes) fail(new IntegrationError(`The reply from ${url.hostname} was too large.`));
        else chunks.push(chunk);
      });
      res.on('error', fail);
      res.on('end', () => {
        clearTimeout(timer);
        const status = res.statusCode ?? 0;
        const text = Buffer.concat(chunks).toString('utf8');
        resolve({ status, ok: status >= 200 && status < 300, text, json: parseJson(text) });
      });
    });
    req.end(body);
  });
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
