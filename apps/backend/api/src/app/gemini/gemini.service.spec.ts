import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import { WebSocketServer } from 'ws';
import { fakeConfig } from '../testing/fixtures';
import { GeminiService } from './gemini.service';

describe('GeminiService.connectLive', () => {
  // The Live endpoint exists only on v1beta (and v1alpha). The SDK's default, v1, answers the
  // WebSocket handshake with HTTP 404, which visitors saw as "Voice service problem".
  it('opens Live sessions on the v1beta endpoint', async () => {
    const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    // Records the path the SDK asked for, and completes setup the way Gemini does.
    const requestedPath = new Promise<string>((resolve) =>
      server.once('connection', (socket, req) => {
        resolve(req.url ?? '');
        socket.once('message', () => socket.send(JSON.stringify({ setupComplete: {} })));
      }),
    );
    process.env['GOOGLE_GEMINI_BASE_URL'] = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    try {
      const gemini = new GeminiService(fakeConfig({ geminiApiKey: 'test-key', requireGemini: () => 'test-key' }));
      const session = await gemini.connectLive('gemini-4-live', {}, {
        onMessage: () => undefined,
        onClose: () => undefined,
        onError: () => undefined,
      });
      session.close();

      expect(await requestedPath).toMatch(/^\/+ws\/google\.ai\.generativelanguage\.v1beta\.GenerativeService\.BidiGenerateContent\?/);
    } finally {
      delete process.env['GOOGLE_GEMINI_BASE_URL'];
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
