import type { IncomingMessage } from 'node:http';
import type { Request, Response } from 'express';

/** Client IP, honouring Express `trust proxy` (req.ip) when available. */
export function clientIp(req: Request | IncomingMessage): string {
  const expressIp = (req as Request).ip;
  if (expressIp) return expressIp;
  return req.socket?.remoteAddress ?? 'unknown';
}

/** Reads the Origin header, falling back to the Referer's origin. */
export function requestOrigin(req: Request | IncomingMessage): string | undefined {
  const origin = req.headers['origin'];
  if (typeof origin === 'string' && origin !== 'null') return origin;
  const referer = req.headers['referer'];
  if (typeof referer === 'string') {
    try {
      return new URL(referer).origin;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

export function bearerToken(req: Request): string | undefined {
  const header = req.headers['authorization'];
  if (typeof header !== 'string') return undefined;
  const [scheme, token] = header.split(' ');
  return scheme?.toLowerCase() === 'bearer' && token ? token.trim() : undefined;
}

/** Server-Sent Events writer over a raw Express response (used for POST streaming). */
export class SseWriter {
  private closed = false;

  constructor(private readonly res: Response) {
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    res.on('close', () => (this.closed = true));
  }

  get isClosed(): boolean {
    return this.closed;
  }

  send(event: string, data: unknown): void {
    if (this.closed) return;
    this.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  }

  end(): void {
    if (this.closed) return;
    this.closed = true;
    this.res.end();
  }
}
