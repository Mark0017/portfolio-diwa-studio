import { createServer, request as httpRequest, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { exchange, OutboundHttp, publicOnly } from './outbound-http';

describe('OutboundHttp', () => {
  const http = new OutboundHttp();

  it.each([
    ['http://example.com/hook', 'https'],
    ['https://localhost/hook', 'public'],
    ['https://127.0.0.1/hook', 'public'],
    ['https://[::1]/hook', 'public'],
    ['https://169.254.169.254/latest/meta-data', 'public'],
    ['https://10.0.0.5/hook', 'public'],
    ['https://db.internal/hook', 'public'],
    ['https://user:password@example.com/hook', 'password'],
    ['not a url', 'valid'],
  ])('refuses to call %s', async (url, reason) => {
    await expect(http.request({ method: 'POST', url })).rejects.toThrow(reason);
  });
});

describe('publicOnly', () => {
  // A public-looking name can point at a private address, and can change between a check and the
  // call. This runs inside the connection itself, so the address it approves is the one used.
  const resolve = (addresses: string[]) =>
    new Promise((done) =>
      publicOnly((_host, _options, callback) => callback(null, addresses.map((address) => ({ address, family: address.includes(':') ? 6 : 4 }))))(
        'example.com',
        { all: true },
        (error, result) => done(error ? error.message : result),
      ),
    );

  it('passes on public addresses', async () => {
    expect(await resolve(['93.184.216.34'])).toEqual([{ address: '93.184.216.34', family: 4 }]);
  });

  it('refuses a name that leads to a private address', async () => {
    expect(await resolve(['93.184.216.34', '192.168.1.4'])).toContain('public');
  });
});

describe('exchange', () => {
  let server: Server | undefined;

  async function serve(listener: RequestListener): Promise<URL> {
    server = createServer(listener);
    await new Promise<void>((done) => server?.listen(0, '127.0.0.1', done));
    return new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}/hook`);
  }

  afterEach(async () => {
    vi.useRealTimers();
    server?.closeAllConnections();
    await new Promise<void>((done) => (server ? server.close(() => done()) : done()));
    server = undefined;
  });

  it('sends JSON and reads the reply', async () => {
    let received = '';
    const url = await serve((req, res) => {
      req.on('data', (chunk) => (received += chunk));
      req.on('end', () => res.writeHead(201, { 'content-type': 'application/json' }).end('{"id":7}'));
    });
    const response = await exchange(httpRequest, url, { method: 'POST', headers: { 'x-key': 'k' }, json: { text: 'Héllo' } });
    expect(JSON.parse(received)).toEqual({ text: 'Héllo' });
    expect(response).toMatchObject({ status: 201, ok: true, text: '{"id":7}', json: { id: 7 } });
  });

  it('sends a form when the service expects one', async () => {
    let received = '';
    let type: string | undefined;
    const url = await serve((req, res) => {
      type = req.headers['content-type'];
      req.on('data', (chunk) => (received += chunk));
      req.on('end', () => res.end('{}'));
    });
    await exchange(httpRequest, url, { method: 'POST', form: { code: 'a+b/c=', grant_type: 'authorization_code' } });
    expect(type).toBe('application/x-www-form-urlencoded');
    expect(received).toBe('code=a%2Bb%2Fc%3D&grant_type=authorization_code');
  });

  it('does not follow redirects, which could lead to a private address', async () => {
    const url = await serve((_req, res) => res.writeHead(302, { location: 'http://127.0.0.1/secret' }).end());
    expect(await exchange(httpRequest, url, { method: 'GET' })).toMatchObject({ status: 302, ok: false });
  });

  it('gives up on a service that does not answer', async () => {
    const url = await serve(() => undefined);
    await expect(exchange(httpRequest, url, { method: 'GET', timeoutMs: 50 })).rejects.toThrow('did not answer');
  });

  it('gives up on a service that answers a little at a time without finishing', async () => {
    const url = await serve((_req, res) => {
      const timer = setInterval(() => res.write('.'), 10);
      res.on('close', () => clearInterval(timer));
    });
    await expect(exchange(httpRequest, url, { method: 'GET', timeoutMs: 100 })).rejects.toThrow('did not answer');
  });

  it('stops reading a reply that is far too long', async () => {
    const url = await serve((_req, res) => res.end('x'.repeat(2 * 1024 * 1024)));
    await expect(exchange(httpRequest, url, { method: 'GET' })).rejects.toThrow('too large');
    expect((await exchange(httpRequest, url, { method: 'GET', maxReplyBytes: 3 * 1024 * 1024 })).ok).toBe(true);
  });
});
