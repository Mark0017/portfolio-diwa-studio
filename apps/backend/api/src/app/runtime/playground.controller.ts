import { Body, Controller, Param, ParseUUIDPipe, Post, Req, Res, UseFilters, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AgentsService } from '../agents/agents.service';
import { CurrentOwner, OwnerGuard } from '../auth/owner.guard';
import type { SupabaseUser } from '../auth/supabase-jwt.service';
import { ChatDto } from '../public/dto/public.dto';
import { AgentRuntimeService } from './agent-runtime.service';
import { RuntimeErrorFilter } from './runtime-error.filter';
import { streamRuntime } from './stream-response';

/**
 * Owner-only testing against the real runtime and Gemini. Works for inactive and
 * undeployed agents; conversations are recorded with source PLAYGROUND.
 */
@Controller('admin/agents/:agentId/playground')
@UseGuards(OwnerGuard)
@UseFilters(RuntimeErrorFilter)
export class PlaygroundController {
  constructor(
    private readonly agents: AgentsService,
    private readonly runtime: AgentRuntimeService,
  ) {}

  @Post('chat')
  async chat(
    @Param('agentId', ParseUUIDPipe) agentId: string,
    @Body() dto: ChatDto,
    @CurrentOwner() owner: SupabaseUser,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const agent = await this.agents.require(agentId);
    await streamRuntime(req, res, (signal) =>
      this.runtime.chat({
        agent,
        source: 'PLAYGROUND',
        sessionId: `owner-${owner.id}`,
        message: dto.message,
        conversationId: dto.conversationId,
        userAgent: req.headers['user-agent'],
        enforceLimits: false,
        signal,
      }),
    );
  }
}
