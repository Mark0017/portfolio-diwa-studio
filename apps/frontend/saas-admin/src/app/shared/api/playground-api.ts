import { Injectable, inject } from '@angular/core';
import { environment } from '../../../environments/environment';
import { AuthService } from '../../core/auth/auth.service';
import type { StreamEvent } from '../models';

export class PlaygroundError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string | null,
  ) {
    super(message);
  }
}

/**
 * Streams a playground reply (SSE over POST). EventSource cannot POST, so this reads
 * the fetch body with a TextDecoder and parses `event:` / `data:` blocks.
 */
@Injectable({ providedIn: 'root' })
export class PlaygroundApi {
  private readonly auth = inject(AuthService);

  async streamChat(
    agentId: string,
    body: { message: string; conversationId?: string },
    signal: AbortSignal,
    onEvent: (event: StreamEvent) => void,
  ): Promise<void> {
    const token = await this.auth.accessToken();
    const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'text/event-stream' };
    if (token) headers['Authorization'] = `Bearer ${token}`;

    let res: Response;
    try {
      res = await fetch(`${environment.apiUrl}/admin/agents/${agentId}/playground/chat`, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal,
      });
    } catch (err) {
      if (signal.aborted) throw err;
      throw new PlaygroundError(`Can't reach the API at ${environment.apiUrl}. Check that the backend is running.`, 0, null);
    }

    const contentType = res.headers.get('content-type') ?? '';
    if (!res.ok || !contentType.includes('text/event-stream') || !res.body) {
      const { message, code } = await readJsonError(res);
      if (res.status === 401 || res.status === 403) this.auth.handleAuthFailure(res.status);
      throw new PlaygroundError(message, res.status, code);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n?/g, '\n');
      let boundary = buffer.indexOf('\n\n');
      while (boundary !== -1) {
        const event = parseSseBlock(buffer.slice(0, boundary));
        buffer = buffer.slice(boundary + 2);
        if (event) onEvent(event);
        boundary = buffer.indexOf('\n\n');
      }
    }
    buffer += decoder.decode();
    const tail = parseSseBlock(buffer);
    if (tail) onEvent(tail);
  }
}

async function readJsonError(res: Response): Promise<{ message: string; code: string | null }> {
  const fallback = `The playground request failed (HTTP ${res.status}).`;
  try {
    const data = (await res.json()) as { message?: unknown; code?: unknown };
    const message = Array.isArray(data.message)
      ? data.message.join(' ')
      : typeof data.message === 'string' && data.message
        ? data.message
        : fallback;
    return { message, code: typeof data.code === 'string' ? data.code : null };
  } catch {
    return { message: fallback, code: null };
  }
}

function parseSseBlock(raw: string): StreamEvent | null {
  if (!raw.trim()) return null;
  let name = 'message';
  const data: string[] = [];
  for (const line of raw.split('\n')) {
    if (!line || line.startsWith(':')) continue;
    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'event') name = value;
    else if (field === 'data') data.push(value);
  }
  if (name === 'ping' || !data.length) return null;
  try {
    const payload = JSON.parse(data.join('\n')) as Record<string, unknown>;
    return { ...payload, type: (payload['type'] as string) ?? name } as StreamEvent;
  } catch {
    return null;
  }
}
