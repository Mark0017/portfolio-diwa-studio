import { Global, Module } from '@nestjs/common';
import { UsageService } from '../analytics/usage.service';
import { ConversationsService } from '../conversations/conversations.service';
import { AgentRuntimeService } from './agent-runtime.service';

@Global()
@Module({
  providers: [AgentRuntimeService, ConversationsService, UsageService],
  exports: [AgentRuntimeService, ConversationsService, UsageService],
})
export class RuntimeModule {}
