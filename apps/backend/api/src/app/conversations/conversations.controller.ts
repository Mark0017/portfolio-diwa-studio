import { Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Query, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';
import { OwnerGuard } from '../auth/owner.guard';
import { ConversationsService } from './conversations.service';

class ListConversationsQuery {
  @IsOptional() @IsUUID() agentId?: string;
  @IsOptional() @IsIn(['PORTFOLIO', 'EMBED', 'EMBED_ORB', 'PLAYGROUND']) source?: 'PORTFOLIO' | 'EMBED' | 'EMBED_ORB' | 'PLAYGROUND';
  @IsOptional() @IsIn(['TEXT', 'VOICE']) channel?: 'TEXT' | 'VOICE';
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize?: number;
}

@Controller('admin/conversations')
@UseGuards(OwnerGuard)
export class ConversationsController {
  constructor(private readonly conversations: ConversationsService) {}

  @Get()
  list(@Query() query: ListConversationsQuery) {
    return this.conversations.list(query);
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.conversations.get(id);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.conversations.remove(id);
  }
}
