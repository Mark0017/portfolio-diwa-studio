import { HttpException, Injectable, Logger, OnApplicationShutdown } from '@nestjs/common';
import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type RawData, type WebSocket } from 'ws';
import { AgentLoaderService } from '../agents/agent-loader.service';
import { UsageService } from '../analytics/usage.service';
import { ModelKeysService } from '../agents/model-keys.service';
import { SupabaseJwtService } from '../auth/supabase-jwt.service';
import { isOriginAllowed } from '../common/utils/domains';
import { clientIp, requestOrigin } from '../common/utils/http';
import { AppConfigService } from '../config/app-config.service';
import { ConversationsService } from '../conversations/conversations.service';
import { DeploymentAccessService } from '../deployments/deployment-access.service';
import { TARGET_TO_SOURCE } from '../deployments/deployment.types';
import { SessionTokenService } from '../deployments/session-token.service';
import { GeminiService } from '../gemini/gemini.service';
import { IntegrationsService } from '../integrations/integrations.service';
import { RetrievalService } from '../knowledge/retrieval.service';
import { VoiceSession, type VoiceSessionParams } from './voice-session';

export const VOICE_PATH = '/api/voice';

interface StartMessage {
  type: 'start';
  /** Public visitor session token (orb, chat widget or portfolio deployment). */
  token?: string;
  /** The chat widget's current conversation: voice continues it instead of starting another. */
  conversationId?: unknown;
  /** Owner playground: Supabase access token + agent id. */
  adminToken?: string;
  agentId?: string;
}

/**
 * WebSocket endpoint for voice conversations (ws[s]://API_HOST/api/voice).
 * Implemented on the `ws` package directly so binary audio frames are not parsed as JSON.
 */
@Injectable()
export class VoiceGateway implements OnApplicationShutdown {
  private readonly logger = new Logger(VoiceGateway.name);
  private wss?: WebSocketServer;
  private readonly sessions = new Set<VoiceSession>();
  private readonly perIp = new Map<string, number>();

  constructor(
    private readonly config: AppConfigService,
    private readonly tokens: SessionTokenService,
    private readonly access: DeploymentAccessService,
    private readonly loader: AgentLoaderService,
    private readonly jwt: SupabaseJwtService,
    private readonly gemini: GeminiService,
    private readonly retrieval: RetrievalService,
    private readonly conversations: ConversationsService,
    private readonly usage: UsageService,
    private readonly integrations: IntegrationsService,
    private readonly modelKeys: ModelKeysService,
  ) {}

  attach(server: Server): void {
    this.wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });
    server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
      const path = new URL(req.url ?? '/', 'http://localhost').pathname;
      if (path !== VOICE_PATH) {
        socket.destroy();
        return;
      }
      const origin = requestOrigin(req);
      if (!origin || !isOriginAllowed(origin, this.config.platformOrigins)) {
        return reject(socket, 403, 'Forbidden');
      }
      const ip = clientIp(req);
      if (this.sessions.size >= this.config.voiceMaxConcurrentSessions) return reject(socket, 503, 'Busy');
      if ((this.perIp.get(ip) ?? 0) >= this.config.voiceMaxSessionsPerIp) return reject(socket, 429, 'Too Many Requests');
      this.wss!.handleUpgrade(req, socket, head, (ws) => this.onConnection(ws, req, ip));
    });
    this.logger.log(`Voice WebSocket listening on ${VOICE_PATH}`);
  }

  private onConnection(ws: WebSocket, req: IncomingMessage, ip: string): void {
    this.perIp.set(ip, (this.perIp.get(ip) ?? 0) + 1);
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      const count = (this.perIp.get(ip) ?? 1) - 1;
      if (count <= 0) this.perIp.delete(ip);
      else this.perIp.set(ip, count);
    };

    let session: VoiceSession | undefined;
    let starting = false;
    const startTimeout = setTimeout(() => {
      if (!session) {
        send(ws, { type: 'error', code: 'START_TIMEOUT', message: 'No start message received.' });
        ws.close(4400);
      }
    }, 10_000);

    ws.on('message', (data: RawData, isBinary: boolean) => {
      if (isBinary) {
        session?.handleAudio(toBuffer(data));
        return;
      }
      let message: { type?: string } & Partial<StartMessage>;
      try {
        message = JSON.parse(toBuffer(data).toString('utf8'));
      } catch {
        return;
      }
      if (message.type === 'start' && !session && !starting) {
        starting = true;
        this.startSession(ws, req, message as StartMessage, () => {
          if (session) this.sessions.delete(session);
          release();
        })
          .then((created) => {
            clearTimeout(startTimeout);
            session = created;
            if (created) this.sessions.add(created);
            else release();
          })
          .catch(() => release());
        return;
      }
      session?.handleControl(message);
    });

    ws.on('close', () => {
      clearTimeout(startTimeout);
      if (session) void session.close();
      release();
    });
    ws.on('error', (error) => this.logger.debug(`Voice socket error: ${error.message}`));
  }

  private async startSession(
    ws: WebSocket,
    req: IncomingMessage,
    message: StartMessage,
    onEnd: () => void,
  ): Promise<VoiceSession | undefined> {
    let session: VoiceSession | undefined;
    try {
      const params = await this.authorize(message, req);
      const key = params.agent.modelKeys.find((k) => k.channel === 'VOICE');
      const apiKey = key ? await this.modelKeys.read(params.agent.id, key) : undefined;
      session = new VoiceSession(
        ws,
        params,
        {
          gemini: this.gemini,
          apiKey,
          retrieval: this.retrieval,
          conversations: this.conversations,
          usage: this.usage,
          integrations: this.integrations,
        },
        onEnd,
      );
      await session.start();
      return session;
    } catch (error) {
      const status = error instanceof HttpException ? error.getStatus() : 500;
      const body = error instanceof HttpException ? (error.getResponse() as { message?: string; code?: string }) : undefined;
      const msg = status >= 500 ? 'Could not start the voice session. Check the voice provider settings.' : body?.message ?? 'Voice access denied.';
      send(ws, { type: 'error', code: body?.code ?? (status === 500 ? 'START_FAILED' : String(status)), message: msg });
      if (session) await session.close(4500);
      else ws.close(status === 401 || status === 403 ? 4403 : 4500);
      return undefined;
    }
  }

  private async authorize(message: StartMessage, req: IncomingMessage): Promise<VoiceSessionParams> {
    const userAgent = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined;
    const maxFor = (minutes: number) => Math.min(minutes * 60, this.config.voiceMaxSessionSeconds);

    if (message.adminToken) {
      const ownerId = this.config.ownerUserId;
      const user = await this.jwt.verify(message.adminToken);
      if (!ownerId || user.id !== ownerId) {
        throw new HttpException({ message: 'Not authorized.', code: 'FORBIDDEN' }, 403);
      }
      const agent = message.agentId ? await this.loader.load(message.agentId) : null;
      if (!agent) throw new HttpException({ message: 'Agent not found.', code: 'NOT_FOUND' }, 404);
      return {
        agent,
        source: 'PLAYGROUND',
        sessionId: `owner-${user.id}`,
        userAgent,
        maxSeconds: maxFor(agent.config.voice.maxSessionMinutes),
      };
    }

    const claims = await this.tokens.verify(message.token);
    const agent = await this.access.assertPublicAccess(claims.agentId, claims.target, claims.origin);
    if (!agent.config.voice.enabled) {
      throw new HttpException({ message: 'Voice is not enabled for this assistant.', code: 'VOICE_DISABLED' }, 403);
    }
    return {
      agent,
      source: TARGET_TO_SOURCE[claims.target],
      sessionId: claims.sessionId,
      origin: claims.origin,
      userAgent,
      maxSeconds: maxFor(agent.config.voice.maxSessionMinutes),
      // Only resumed if it belongs to this agent and visitor session (ConversationsService).
      conversationId: typeof message.conversationId === 'string' ? message.conversationId : undefined,
    };
  }

  async onApplicationShutdown(): Promise<void> {
    await Promise.all(Array.from(this.sessions).map((s) => s.close(1001)));
    this.wss?.close();
  }
}

function send(ws: WebSocket, payload: Record<string, unknown>): void {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(payload));
}

function toBuffer(data: RawData): Buffer {
  if (Buffer.isBuffer(data)) return data;
  if (Array.isArray(data)) return Buffer.concat(data);
  return Buffer.from(data as ArrayBuffer);
}

function reject(socket: Duplex, status: number, text: string): void {
  socket.write(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  socket.destroy();
}
