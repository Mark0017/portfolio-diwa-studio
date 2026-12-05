import { ApiError, type ApiErrorBody, type StreamEvent } from './api.types';
import { readMessage } from './portfolio-api';

export interface StreamChatOptions {
  apiUrl: string;
  token: string;
  message: string;
  conversationId?: string | null;
  signal: AbortSignal;
  onEvent: (event: StreamEvent) => void;
}

/**
 * `POST /public/chat/stream`: Server-Sent Events over POST (contract section 3).
 * EventSource cannot POST, so the body is read with fetch + ReadableStream + TextDecoder.
 * Resolves when the stream ends. Throws an ApiError for non-200 / non-SSE responses and
 * network failures; an aborted request rejects with the browser's AbortError.
 */
export async function streamChat(options: StreamChatOptions): Promise<void> {
  let response: Response;
  try {
    response = await fetch(`${options.apiUrl}/public/chat/stream`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
        Authorization: `Bearer ${options.token}`,
      },
      body: JSON.stringify(
        options.conversationId
          ? { message: options.message, conversationId: options.conversationId }
          : { message: options.message },
      ),
      signal: options.signal,
    });
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw new ApiError(0, 'NETWORK', 'Could not reach the assistant.');
  }

  const type = response.headers.get('content-type') ?? '';
  if (response.status !== 200 || !type.includes('text/event-stream') || !response.body) {
    let body: ApiErrorBody = {};
    try {
      body = (await response.json()) as ApiErrorBody;
    } catch {
      // Not JSON: keep the generic message.
    }
    throw new ApiError(response.status, body.code, readMessage(body, response.status));
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer = (buffer + decoder.decode(value, { stream: true })).replace(/\r\n/g, '\n');
      let boundary = buffer.indexOf('\n\n');
      while (boundary !== -1) {
        dispatch(buffer.slice(0, boundary), options.onEvent);
        buffer = buffer.slice(boundary + 2);
        boundary = buffer.indexOf('\n\n');
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) dispatch(buffer, options.onEvent);
  } finally {
    reader.releaseLock();
  }
}

/** Parses one `event:` / `data:` block and forwards known events. */
function dispatch(block: string, onEvent: (event: StreamEvent) => void): void {
  let name = 'message';
  const data: string[] = [];
  for (const line of block.split('\n')) {
    if (!line || line.startsWith(':')) continue;
    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'event') name = value;
    else if (field === 'data') data.push(value);
  }
  if (name !== 'start' && name !== 'delta' && name !== 'done' && name !== 'error') return; // ping, unknown
  let payload: Record<string, unknown>;
  try {
    payload = data.length ? (JSON.parse(data.join('\n')) as Record<string, unknown>) : {};
  } catch {
    return;
  }
  onEvent({ ...payload, type: name } as StreamEvent);
}

export function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === 'AbortError') ||
    (typeof error === 'object' && error !== null && (error as { name?: string }).name === 'AbortError')
  );
}
