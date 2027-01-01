// Test-only (imported by *.spec.ts files, never by application code).
import type { OutboundRequest, OutboundResponse } from '../integrations/outbound-http';
import type { ActionContext } from '../integrations/provider-kit';
import type { GoogleAccess } from '../integrations/google/google-access';

type Reply = { status?: number; json?: unknown };

/** A connected Google account that answers with `reply`, and the context an action runs in. */
export function fakeGoogle(reply: (request: OutboundRequest) => Reply | Promise<Reply>, timeZone = 'Asia/Manila') {
  const sent: Array<OutboundRequest & { access: GoogleAccess }> = [];
  const context: ActionContext = {
    http: { request: () => Promise.reject(new Error('Google must be called through the owner’s account.')) },
    google: {
      request: async (request, access): Promise<OutboundResponse> => {
        sent.push({ ...request, access });
        const { status = 200, json = {} } = await reply(request);
        return { status, ok: status >= 200 && status < 300, text: JSON.stringify(json), json };
      },
      require: async () => undefined,
    },
    agent: { id: 'a1', name: 'Angela' },
    conversationId: 'c1',
    timeZone,
  };
  return { sent, context };
}
