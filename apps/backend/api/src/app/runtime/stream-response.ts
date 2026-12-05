import type { Request, Response } from 'express';
import { SseWriter } from '../common/utils/http';
import type { RuntimeEvent } from './agent-runtime.service';

/**
 * Pipes runtime events to the client as Server-Sent Events.
 * The first event is awaited before any headers are sent, so validation errors
 * (limits, empty message, unavailable agent) still become normal JSON HTTP errors.
 */
export async function streamRuntime(
  req: Request,
  res: Response,
  createStream: (signal: AbortSignal) => AsyncGenerator<RuntimeEvent>,
): Promise<void> {
  const controller = new AbortController();
  const stream = createStream(controller.signal);
  const first = await stream.next();

  const sse = new SseWriter(res);
  req.on('close', () => {
    if (!res.writableEnded) controller.abort();
  });
  const heartbeat = setInterval(() => sse.send('ping', {}), 15_000);

  try {
    if (!first.done) sse.send(first.value.type, first.value);
    for await (const event of stream) {
      if (sse.isClosed) break;
      sse.send(event.type, event);
    }
  } catch (error) {
    const err = error as { code?: string; message?: string };
    sse.send('error', { type: 'error', code: err.code ?? 'INTERNAL', message: err.message ?? 'Something went wrong.' });
  } finally {
    clearInterval(heartbeat);
    sse.end();
  }
}
