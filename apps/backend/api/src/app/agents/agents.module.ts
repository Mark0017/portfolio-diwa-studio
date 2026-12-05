import { Global, Module } from '@nestjs/common';
import { AgentLoaderService } from './agent-loader.service';
import { AgentsController } from './agents.controller';
import { AgentsService } from './agents.service';

@Global()
@Module({
  controllers: [AgentsController],
  providers: [AgentsService, AgentLoaderService],
  exports: [AgentsService, AgentLoaderService],
})
export class AgentsModule {}
