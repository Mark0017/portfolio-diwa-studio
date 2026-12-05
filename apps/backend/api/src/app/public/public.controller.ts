import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
  UseFilters,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import { AGENT_FULL_INCLUDE, AgentLoaderService } from '../agents/agent-loader.service';
import { isOriginAllowed, toOrigin } from '../common/utils/domains';
import { bearerToken, requestOrigin } from '../common/utils/http';
import { AppConfigService } from '../config/app-config.service';
import { DeploymentAccessService } from '../deployments/deployment-access.service';
import { TARGET_TO_SOURCE, type SessionClaims } from '../deployments/deployment.types';
import { SessionTokenService } from '../deployments/session-token.service';
import { PrismaService } from '../prisma/prisma.service';
import { AgentRuntimeService } from '../runtime/agent-runtime.service';
import { RuntimeErrorFilter } from '../runtime/runtime-error.filter';
import { streamRuntime } from '../runtime/stream-response';
import { ChatDto, CreateSessionDto } from './dto/public.dto';
import { toPortfolioAgent, toPublicAgent } from './public-agent.view';

/**
 * Public, unauthenticated API used by the portfolio, the chat widget and the voice orb.
 * Visitors first obtain a session token (deployment + site origin validated), then chat with it.
 */
@Controller('public')
@UseFilters(RuntimeErrorFilter)
export class PublicController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly loader: AgentLoaderService,
    private readonly access: DeploymentAccessService,
    private readonly tokens: SessionTokenService,
    private readonly runtime: AgentRuntimeService,
    private readonly config: AppConfigService,
  ) {}

  /** Agents enabled for the portfolio (AI Solutions section + hero assistant). */
  @Get('portfolio/agents')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  async portfolioAgents() {
    const rows = await this.prisma.agent.findMany({
      where: { status: 'ACTIVE', deployment: { isPublic: true, portfolioEnabled: true } },
      include: AGENT_FULL_INCLUDE,
      orderBy: [{ updatedAt: 'desc' }],
      take: 50,
    });
    return rows
      .filter((r) => r.configuration && r.deployment)
      .map((r) => {
        const agent = this.loader.toRuntime(r);
        return toPortfolioAgent(agent, (t) => this.access.statusFor(agent, t));
      })
      .sort((a, b) => Number(b.featured) - Number(a.featured));
  }

  /**
   * Starts a visitor session. Must be called from the website that hosts the agent: the
   * browser-supplied Origin header is checked against the agent's deployment settings.
   */
  @Post('agents/:agentId/session')
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async createSession(
    @Param('agentId', ParseUUIDPipe) agentId: string,
    @Body() dto: CreateSessionDto,
    @Req() req: Request,
  ) {
    const origin = requestOrigin(req);
    const agent = await this.access.assertPublicAccess(agentId, dto.deployment, origin);
    const sessionId = dto.sessionId ?? randomUUID().replace(/-/g, '');
    const { token, expiresAt } = await this.tokens.sign({
      agentId: agent.id,
      target: dto.deployment,
      origin: toOrigin(origin) ?? '',
      sessionId,
    });
    return {
      token,
      expiresAt,
      sessionId,
      agent: toPublicAgent(agent, dto.deployment, this.runtime.limitsFor(agent)),
    };
  }

  /** Latest public configuration for the session's agent (picks up admin changes). */
  @Get('session/agent')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  async sessionAgent(@Req() req: Request) {
    const claims = await this.authorize(req);
    const agent = await this.access.assertPublicAccess(claims.agentId, claims.target, claims.origin);
    return toPublicAgent(agent, claims.target, this.runtime.limitsFor(agent));
  }

  /** Streams a reply as Server-Sent Events: start, delta…, done | error. */
  @Post('chat/stream')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async chatStream(@Body() dto: ChatDto, @Req() req: Request, @Res() res: Response): Promise<void> {
    const claims = await this.authorize(req);
    const agent = await this.access.assertPublicAccess(claims.agentId, claims.target, claims.origin);
    await streamRuntime(req, res, (signal) =>
      this.runtime.chat({
        agent,
        source: TARGET_TO_SOURCE[claims.target],
        sessionId: claims.sessionId,
        message: dto.message,
        conversationId: dto.conversationId,
        origin: claims.origin,
        userAgent: req.headers['user-agent'],
        enforceLimits: true,
        signal,
      }),
    );
  }

  /** Non-streaming variant for clients that cannot read event streams. */
  @Post('chat')
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async chat(@Body() dto: ChatDto, @Req() req: Request) {
    const claims = await this.authorize(req);
    const agent = await this.access.assertPublicAccess(claims.agentId, claims.target, claims.origin);
    const done = await this.runtime.chatOnce({
      agent,
      source: TARGET_TO_SOURCE[claims.target],
      sessionId: claims.sessionId,
      message: dto.message,
      conversationId: dto.conversationId,
      origin: claims.origin,
      userAgent: req.headers['user-agent'],
      enforceLimits: true,
    });
    return { conversationId: done.conversationId, messageId: done.messageId, text: done.text, fallback: done.fallback };
  }

  /**
   * Verifies the session token and that the request comes from one of the platform's apps
   * (the widget/orb iframes or the portfolio) or from the site the session was issued to.
   */
  private async authorize(req: Request): Promise<SessionClaims> {
    const claims = await this.tokens.verify(bearerToken(req));
    const origin = requestOrigin(req);
    const allowed = [...this.config.platformOrigins, claims.origin].filter(Boolean);
    if (!origin || !isOriginAllowed(origin, allowed)) {
      throw new ForbiddenException({ message: 'This session cannot be used from this website.', code: 'ORIGIN_MISMATCH' });
    }
    return claims;
  }
}
